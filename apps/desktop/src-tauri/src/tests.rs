use crate::{money::*, store::Database};
use serde_json::{json, Value};
use std::path::Path;

fn setup() -> Database {
    let mut db = Database::open(Path::new(":memory:")).unwrap();
    db.save(
        serde_json::from_value(json!({"name":"Synthetic","currency":"PKR","revision":0})).unwrap(),
    )
    .unwrap();
    db
}
fn post(db: &mut Database, action: &str, data: Value) -> Result<String> {
    let v = db.ledger()?["version"].clone();
    db.post(json!({"action":action,"operation":uuid::Uuid::new_v4(),"version":v,"data":data}))
}
fn customer(name: &str) -> Value {
    json!({"id":"","archived":false,"name":name,"details":{"email":"","phone":"","billing":"Original","shipping":"","taxId":"","notes":""}})
}
fn line() -> Value {
    json!({"item":"","name":"Design","qty":"2","unit":"hours","price":"1000","tax":"0","discount":"0","percent":false})
}
fn pricing() -> Value {
    json!({"lines":[line()],"discount":"0","percent":false,"charges":"0"})
}
fn draft(c: &str) -> Value {
    json!({"id":"","kind":"Invoice","customer":c,"issued":"2020-01-01","due":"2099-02-01","pricing":pricing(),"terms":"Original","notes":""})
}
fn decimal(n: &Value, p: u32) -> String {
    let x = n.as_i64().unwrap();
    let base = 10i64.pow(p);
    format!("{}.{:0width$}", x / base, x % base, width = p as usize)
}
#[test]
fn imports_are_atomic() {
    let mut db = setup();
    let batch =
        |name: &str| json!({"kind":"Customer","records":[customer("Studio"),customer(name)]});
    assert!(post(&mut db, "Import", batch("STUDIO")).is_err());
    assert_eq!(db.ledger().unwrap()["customers"], json!([]));
    post(&mut db, "Import", batch("Client")).unwrap();
    assert!(post(&mut db, "Import", batch("Another")).is_err());
    let item = json!({"name":"Design","sku":"D","id":"","archived":false,"details":{"price":"15.25","kind":"Service","tax":"5","unit":"hour","category":"","description":""}});
    assert!(post(
        &mut db,
        "Import",
        json!({"kind":"Item","records":[item,item]})
    )
    .is_err());
    assert_eq!(db.ledger().unwrap()["items"], json!([]));
    post(&mut db, "Import", json!({"kind":"Item","records":[item]})).unwrap();
}
#[test]
fn shared_amounts() {
    let cases: Vec<Value> =
        serde_json::from_str(include_str!("../../../../packages/contracts/totals.json")).unwrap();
    for v in cases {
        let mut p = pricing();
        let l = &mut p["lines"][0];
        l["qty"] = decimal(&v["quantityThousandths"], 3).into();
        l["price"] = decimal(&v["unitMinor"], 2).into();
        l["discount"] = decimal(&v["discountBps"], 2).into();
        l["percent"] = true.into();
        l["tax"] = decimal(&v["taxBps"], 2).into();
        let a = calculate(&serde_json::from_value(p).unwrap()).unwrap();
        assert_eq!(v["grossMinor"], a.subtotal);
        assert_eq!(v["netMinor"], a.subtotal - a.discount);
        assert_eq!(v["taxMinor"], a.tax);
        assert_eq!(v["totalMinor"], a.total);
    }
}
#[test]
fn rounding_and_bounds() {
    let mut p: Pricing = serde_json::from_value(pricing()).unwrap();
    p.lines[0].qty = "1".into();
    p.lines[0].price = "1".into();
    p.lines.push(p.lines[0].clone());
    p.lines[0].tax = "10".into();
    p.discount = "0.01".into();
    let a = calculate(&p).unwrap();
    assert_eq!((a.lines[0].share, a.tax, a.total), (1, 10, 209));
    p.lines.pop();
    p.lines[0].tax = "0".into();
    p.lines[0].discount = "0.10".into();
    p.discount = "10".into();
    p.percent = true;
    p.charges = "0.05".into();
    assert_eq!(calculate(&p).unwrap().total, 86);
    for bad in ["-1", "0", "1.2345", "1000000000000000000", "NaN"] {
        p.lines[0].qty = bad.into();
        assert!(calculate(&p).is_err());
    }
    p.lines[0].qty = "1".into();
    p.lines[0].discount = "2".into();
    assert!(calculate(&p).is_err());
}
#[test]
fn conversion_and_collection() {
    let mut db = setup();
    let c = post(&mut db, "Customer", customer("Client")).unwrap();
    let mut d = draft(&c);
    d["kind"] = "Quotation".into();
    let q = post(&mut db, "Draft", d).unwrap();
    let source = json!({"id":q});
    assert!(post(&mut db, "Convert", source.clone()).is_err());
    post(&mut db, "Send", source.clone()).unwrap();
    post(&mut db, "Accept", source.clone()).unwrap();
    let invoice = post(&mut db, "Convert", source.clone()).unwrap();
    assert!(post(&mut db, "Convert", source).is_err());
    post(&mut db, "Issue", json!({"id":invoice})).unwrap();
    let mut edit = customer("Changed");
    edit["id"] = c.clone().into();
    post(&mut db, "Customer", edit).unwrap();
    let mut change = draft(&c);
    change["id"] = invoice.clone().into();
    assert!(post(&mut db, "Draft", change).is_err());
    let mut data = json!({"id":invoice,"amount":"750","paid":"2020-01-01","method":"Cash","reference":"","notes":""});
    assert!(post(&mut db, "Payment", data.clone()).is_err());
    data["paid"] = db.ledger().unwrap()["today"].clone();
    let request = json!({"operation":uuid::Uuid::new_v4(),"version":db.ledger().unwrap()["version"],"action":"Payment","data":data});
    let receipt = db.post(request.clone()).unwrap();
    assert_eq!(db.post(request).unwrap(), receipt);
    let state = db.ledger().unwrap();
    let inv = &state["documents"][0];
    assert_eq!(inv["number"], "INV-00001");
    assert_eq!(inv["header"]["name"], "Client");
    assert_eq!(inv["totals"]["total"], 200000);
    assert_eq!(inv["collected"], 75000);
    let void = json!({"id":invoice,"reason":"Correction"});
    assert!(post(&mut db, "Void", void.clone()).is_err());
    let mut over = data;
    over["amount"] = "1250.01".into();
    assert!(post(&mut db, "Payment", over.clone()).is_err());
    over["amount"] = "1250".into();
    let last = post(&mut db, "Payment", over).unwrap();
    assert_eq!(db.ledger().unwrap()["documents"][0]["collected"], 200000);
    for key in [receipt, last] {
        let rev = json!({"id":key,"reason":"Refund"});
        post(&mut db, "Reverse", rev.clone()).unwrap();
        assert!(post(&mut db, "Reverse", rev).is_err());
    }
    post(&mut db, "Void", void).unwrap();
    let second = post(&mut db, "Draft", draft(&c)).unwrap();
    post(&mut db, "Issue", json!({"id":second})).unwrap();
    assert_eq!(db.ledger().unwrap()["documents"][0]["number"], "INV-00002");
    assert!(db
        .0
        .execute(
            "UPDATE document SET number='INV-00001' WHERE id=?1",
            [second]
        )
        .is_err());
}
#[test]
fn migrate_existing_workspace() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("workspace.sqlite3");
    let conn = rusqlite::Connection::open(&file).unwrap();
    conn.execute_batch(include_str!("../migrations/001_workspace.sql"))
        .unwrap();
    conn.execute("INSERT INTO business(singleton,id,name,currency,revision) VALUES(1,'old','Sample','USD',4)",[]).unwrap();
    drop(conn);
    let mut db = Database::open(&file).unwrap();
    assert_eq!(db.ledger().unwrap()["profile"], 4);
    let backup = std::fs::read_dir(dir.path())
        .unwrap()
        .flatten()
        .find(|f| f.file_name().to_string_lossy().starts_with("before-v2"))
        .unwrap();
    let copy = rusqlite::Connection::open(backup.path()).unwrap();
    assert_eq!(
        copy.query_row("SELECT name FROM business", [], |r| r.get::<_, String>(0))
            .unwrap(),
        "Sample"
    );
}
#[test]
fn protected_restore() {
    use crate::recovery::run;
    let dir = tempfile::tempdir().unwrap();
    let mut db = crate::open_at(dir.path()).unwrap();
    db.save(
        serde_json::from_value(json!({"name":"Synthetic","currency":"PKR","revision":0})).unwrap(),
    )
    .unwrap();
    let client = post(&mut db, "Customer", customer("Sample")).unwrap();
    let first = post(&mut db, "Draft", draft(&client)).unwrap();
    post(&mut db, "Issue", json!({"id":first})).unwrap();
    let phrase = uuid::Uuid::new_v4().to_string();
    assert!(run(&mut db, json!({"action":"protect","phrase":"tiny"})).is_err());
    let result = run(&mut db, json!({"action":"protect","phrase":phrase})).unwrap();
    let path = Path::new(result.as_str().unwrap());
    let file = path.file_name().unwrap().to_str().unwrap();
    let mut bytes = std::fs::read(path).unwrap();
    assert!(!bytes.windows(9).any(|s| s == b"Synthetic"));
    assert!(run(
        &mut db,
        json!({"action":"inspect","file":file,"phrase":"wrong passphrase"})
    )
    .is_err());
    let inspect = json!({"action":"inspect","file":file,"phrase":phrase});
    let preview = run(&mut db, inspect.clone()).unwrap();
    assert_eq!(preview["source"]["documents"], 1);
    let mut fresh = crate::open_at(&dir.path().join("new")).unwrap();
    let dest = dir.path().join("new/backups");
    std::fs::create_dir(&dest).unwrap();
    std::fs::copy(path, dest.join(file)).unwrap();
    let preview = run(&mut fresh, inspect.clone()).unwrap();
    run(&mut fresh,json!({"action":"restore","file":file,"preview":preview,"phrase":phrase,"confirmation":"RESTORE"})).unwrap();
    assert_eq!(
        fresh.ledger().unwrap()["documents"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    bytes[40] ^= 1;
    std::fs::write(path, &bytes).unwrap();
    assert!(run(&mut db, inspect).is_err());
}
#[test]
fn scheduled_backup_and_restore() {
    use crate::recovery::{run, tick};
    let dir = tempfile::tempdir().unwrap();
    let mut db = crate::open_at(dir.path()).unwrap();
    db.save(
        serde_json::from_value(json!({"name":"Synthetic","currency":"PKR","revision":0})).unwrap(),
    )
    .unwrap();
    let client = post(&mut db, "Customer", customer("Sample")).unwrap();
    let first = post(&mut db, "Draft", draft(&client)).unwrap();
    post(&mut db, "Issue", json!({"id":first})).unwrap();
    let plan = run(
        &mut db,
        json!({"action":"configure","base":"Local","folder":"Daily","hours":24,"revision":1}),
    )
    .unwrap();
    assert_eq!(plan["error"], "");
    tick(dir.path()).unwrap();
    assert_eq!(
        run(&mut db, json!({"action":"status"})).unwrap()["files"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    let file = &plan["files"][0];
    let inspect = json!({"action":"inspect","file":file});
    let preview = run(&mut db, inspect.clone()).unwrap();
    let second = post(&mut db, "Draft", draft(&client)).unwrap();
    post(&mut db, "Issue", json!({"id":second})).unwrap();
    let restore =
        |p: Value| json!({"action":"restore","file":file,"preview":p,"confirmation":"RESTORE"});
    assert!(run(&mut db, restore(preview)).is_err());
    let before = db.ledger().unwrap();
    let preview = run(&mut db, inspect.clone()).unwrap();
    let result = run(&mut db, restore(preview)).unwrap();
    assert!(Path::new(result["safety"].as_str().unwrap()).exists());
    let after = db.ledger().unwrap();
    assert_eq!(after["documents"].as_array().unwrap().len(), 1);
    assert!(after["version"].as_i64() > before["version"].as_i64());
    assert!(db.0.execute("DELETE FROM document", []).is_err());
    let next = post(&mut db, "Draft", draft(&client)).unwrap();
    post(&mut db, "Issue", json!({"id":next})).unwrap();
    assert_eq!(db.ledger().unwrap()["documents"][0]["number"], "INV-00003");
    let path = Path::new(plan["path"].as_str().unwrap()).join(file.as_str().unwrap());
    let corrupt = rusqlite::Connection::open(&path).unwrap();
    corrupt
        .execute_batch("DROP TRIGGER immutable_document")
        .unwrap();
    assert!(run(&mut db, inspect).is_err());
    assert!(run(
        &mut db,
        json!({"action":"inspect","file":"../workspace.sqlite3"})
    )
    .is_err());
    assert_eq!(
        db.ledger().unwrap()["documents"].as_array().unwrap().len(),
        2
    );
}
#[test]
fn two_devices_conflict_and_recovery() {
    use crate::sync::run;
    let tmp = tempfile::tempdir().unwrap();
    let mut a = crate::open_at(&tmp.path().join("a")).unwrap();
    let mut b = crate::open_at(&tmp.path().join("b")).unwrap();
    a.save(
        serde_json::from_value(json!({"name":"Cloud test","currency":"PKR","revision":0})).unwrap(),
    )
    .unwrap();
    let client = post(&mut a, "Customer", customer("Shared")).unwrap();
    let link = json!({"action":"link"});
    let first = run(&mut a, link.clone()).unwrap();
    let second = run(&mut b, link).unwrap();
    let export = json!({"action":"export"});
    let send = run(&mut a, export.clone()).unwrap();
    assert_eq!(send, run(&mut a, export).unwrap());
    let mut pull = json!({"action":"pull","state":second,"confirm":"REPLACE","id":send["id"],"data":send["data"],"remote":1});
    run(&mut b, pull.clone()).unwrap();
    assert!(run(&mut b, pull.clone()).is_err());
    let mut numbers = Vec::new();
    for db in [&mut a, &mut b] {
        let inv = post(db, "Draft", draft(&client)).unwrap();
        post(db, "Issue", json!({"id":inv})).unwrap();
        numbers.push(db.ledger().unwrap()["documents"][0]["number"].clone());
    }
    assert_ne!(numbers[0], numbers[1]);
    let ack=run(&mut a,json!({"action":"ack","expected":0,"remote":1,"device":first["device"],"version":first["version"]})).unwrap();
    assert_ne!(ack["version"], ack["ack"]);
    let current = run(&mut b, json!({"action":"status"})).unwrap();
    let conflict=run(&mut b,json!({"action":"conflict","expected":1,"remote":2,"version":current["version"],"device":second["device"]})).unwrap();
    pull["state"] = conflict;
    pull["remote"] = json!(2);
    pull["data"] = run(&mut a, json!({"action":"export"})).unwrap()["data"].clone();
    let mut broken = pull.clone();
    broken["data"]["document"][0][11] = json!(1);
    assert!(run(&mut b, broken).is_err());
    assert_eq!(b.ledger().unwrap()["documents"][0]["number"], numbers[1]);
    let applied = run(&mut b, pull).unwrap();
    assert!(Path::new(applied["safety"].as_str().unwrap()).exists());
    assert_eq!(b.ledger().unwrap()["documents"][0]["number"], numbers[0]);
}

#[test]
fn reminder_requires_current_positive_due_balance() {
    let mut db = setup();
    let c = post(&mut db, "Customer", customer("Client")).unwrap();
    let invoice = post(&mut db, "Draft", draft(&c)).unwrap();
    let call = json!({"action":"handoff","id":invoice,"balance":200000});
    assert!(crate::assistant::run(&db, call.clone()).is_err());
    post(&mut db, "Issue", json!({"id":invoice})).unwrap();
    assert!(crate::assistant::run(&db, call).is_err());
    assert!(crate::assistant::run(&db, json!({"action":"extract","file":""})).is_err());
    let mut d = draft(&c);
    d["due"] = json!("2020-01-02");
    let due = post(&mut db, "Draft", d).unwrap();
    post(&mut db, "Issue", json!({"id":due})).unwrap();
    let stale = json!({"action":"handoff","id":due,"balance":100});
    assert!(crate::assistant::run(&db, stale).is_err());
}
