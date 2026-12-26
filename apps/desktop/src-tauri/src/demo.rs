//! Each demo owns a new temporary workspace. Use normal ledger operations throughout.
use crate::{money::Result, store::Database};
use serde_json::{json, Value};

fn post(db: &mut Database, action: &str, data: Value) -> Result<String> {
    let version = db.revision()?["version"].clone();
    db.post(json!({"operation":uuid::Uuid::new_v4(),"version":version,"action":action,"data":data}))
}

fn seed(db: &mut Database) -> Result<()> {
    db.save(
        serde_json::from_value(json!({"name":"Demo · Cedar Studio","currency":"PKR","revision":0}))
            .map_err(|_| "Invalid demo")?,
    )?;
    let today = db.revision()?["today"].clone();
    let mut clients = Vec::new();
    for name in ["River Press", "Orchard House", "Maple Works"] {
        clients.push(post(db,"Customer",json!({"id":"","archived":false,"name":name,
            "details":{"email":"","phone":"","billing":"Sample address","shipping":"","taxId":"","notes":""}}))?);
    }
    for (i, price) in [
        12000, 14000, 13500, 11800, 15100, 12500, 13900, 15000, 95000, 22000, 18000,
    ]
    .into_iter()
    .enumerate()
    {
        let quote = i == 10;
        let due: String =
            db.0.query_row(
                "SELECT date('now','localtime',?1)",
                [match i {
                    8 => "-14 days",
                    9 => "0 days",
                    10 => "+10 days",
                    _ => "-2 days",
                }],
                |r| r.get(0),
            )
            .map_err(|_| "Invalid demo date")?;
        let issued: String =
            db.0.query_row("SELECT date('now','localtime','-18 days')", [], |r| {
                r.get(0)
            })
            .map_err(|_| "Invalid demo date")?;
        let id = post(
            db,
            "Draft",
            json!({"id":"","kind":if quote{"Quotation"}else{"Invoice"},
            "customer":clients[i%3],"issued":issued,"due":due,"terms":"","notes":"Synthetic example",
            "pricing":{"discount":"0","percent":false,"charges":"0","lines":[{"name":(["Brand design","Photo editing","Print layout"][i%3]),
            "item":"","unit":"project","qty":"1","price":price.to_string(),"discount":"0","percent":false,"tax":"0"}]}}),
        )?;
        post(db, if quote { "Send" } else { "Issue" }, json!({"id":id}))?;
        if i < 9 {
            let amount = if i == 8 { 25000 } else { price };
            post(
                db,
                "Payment",
                json!({"id":id,"amount":amount.to_string(),"method":"Bank transfer","paid":today,"reference":"","notes":""}),
            )?;
        }
    }
    Ok(())
}

pub fn launch() -> Result<()> {
    let session = tempfile::Builder::new()
        .prefix("EnavueDemo-")
        .tempdir()
        .map_err(|_| "Cannot create temporary workspace.")?;
    let root = session.path().to_owned();
    seed(&mut crate::open_at(&root)?)?;
    let mut context = tauri::generate_context!();
    context.config_mut().identifier = "com.enavue.invoicing.demo".into();
    context.config_mut().app.windows[0].title =
        "Enavue · Temporary demo · Closing discards changes".into();
    let app = crate::builder(Some(root.clone()))
        .build(context)
        .map_err(|_| "Cannot open demo.")?;
    if std::env::args_os().any(|a| a == "--browser") {
        crate::browser::demo_window(root)?;
    }
    app.run_return(|_, _| {});
    session
        .close()
        .map_err(|_| "Close files still open in the temporary demo folder.")
}

#[test]
fn demo_has_real_balances_and_is_removed_on_close() {
    let session = tempfile::Builder::new()
        .prefix("EnavueDemo-")
        .tempdir()
        .unwrap();
    let root = session.path().to_owned();
    let mut db = crate::open_at(&root).unwrap();
    seed(&mut db).unwrap();
    assert!(seed(&mut db).is_err());
    assert!(crate::store::is_demo(&db.0));
    assert!(crate::sync::run(&mut db, json!({"action":"link"})).is_err());
    let ledger = crate::open_at(&root).unwrap().ledger().unwrap();
    assert_eq!(ledger["documents"].as_array().unwrap().len(), 11);
    assert_eq!(ledger["payments"].as_array().unwrap().len(), 9);
    assert_eq!(ledger["documents"][2]["collected"], 2500000);
    assert_eq!(ledger["documents"][2]["totals"]["total"], 9500000);
    drop(db);
    if let Some(folder) = std::env::var_os("ENAVUE_FIXTURE_DIR") {
        let target = std::path::PathBuf::from(folder).join("demo.sqlite3");
        assert!(!target.exists());
        std::fs::copy(root.join("workspace.sqlite3"), target).unwrap();
    }
    session.close().unwrap();
    assert!(!root.exists());
}
