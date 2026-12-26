use crate::{
    money::{calculate, rate, scaled, Pricing, Result},
    store::Database,
};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value as V};
use sha2::{Digest, Sha256};
use uuid::Uuid;

trait Safe<T> {
    fn safe(self) -> Result<T>;
}
impl<T> Safe<T> for rusqlite::Result<T> {
    fn safe(self) -> Result<T> {
        self.map_err(|_| "Could not complete the database operation. Refresh and retry.")
    }
}
fn id() -> String {
    Uuid::new_v4().to_string()
}
fn field<'a>(v: &'a V, k: &str) -> Result<&'a str> {
    let s = v[k].as_str().ok_or("Missing field.")?;
    if s.chars()
        .any(|c| c.is_control() && !matches!(c, '\n' | '\r' | '\t'))
        || s.len() > 4000
    {
        return Err("Invalid or excessively long text.");
    }
    Ok(s)
}
fn required<'a>(v: &'a V, k: &str) -> Result<&'a str> {
    let s = field(v, k)?.trim();
    if s.is_empty() || s.len() > 300 {
        return Err("Enter a name or reason of up to 300 bytes.");
    }
    Ok(s)
}
fn check_fields(v: &V, keys: &str) -> Result<()> {
    if v.as_object()
        .is_none_or(|o| o.len() != keys.split_whitespace().count())
    {
        return Err("Invalid fields.");
    }
    for k in keys.split_whitespace() {
        if k != "logo" {
            field(v, k)?;
        }
    }
    if let Some(email) = v["email"].as_str() {
        if !email.is_empty() && (!email.contains('@') || email.contains(' ')) {
            return Err("Enter a valid email address.");
        }
    }
    Ok(())
}

pub fn settings(s: &V) -> Result<()> {
    use base64::prelude::*;
    let mut common = s.clone();
    if let Some(fields) = common.as_object_mut() {
        for (key, allowed) in [
            (
                "template",
                &["Modern", "Classic", "Minimal", "Corporate"][..],
            ),
            ("spacing", &["Standard", "Compact"]),
            ("ink", &["Color", "Monochrome"]),
        ] {
            if let Some(value) = fields.remove(key) {
                if !allowed.iter().any(|v| value == *v) {
                    return Err("Invalid document preference.");
                }
            }
        }
        if let Some(value) = fields.remove("accent") {
            let color = value.as_str().ok_or("Invalid color.")?;
            if color.len() != 7
                || !color.starts_with('#')
                || !color[1..].bytes().all(|c| c.is_ascii_hexdigit())
            {
                return Err("Invalid color.");
            }
        }
    }
    check_fields(
        &common,
        "address email phone taxId prefix start taxLabel tax terms instructions year format logo",
    )?;
    let prefix = required(s, "prefix")?;
    if prefix.len() > 12
        || prefix == "QUO"
        || !prefix
            .bytes()
            .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b == b'-')
    {
        return Err("Use up to 12 uppercase letters, digits or hyphens. QUO is reserved.");
    }
    if !matches!(field(s, "start")?.parse::<u32>(), Ok(1..=999999999))
        || !matches!(field(s, "year")?.parse::<u8>(), Ok(1..=12))
        || !matches!(
            field(s, "format")?,
            "DD/MM/YYYY" | "MM/DD/YYYY" | "YYYY-MM-DD"
        )
    {
        return Err("Check numbering, date format and financial year.");
    }
    rate(field(s, "tax")?)?;
    required(s, "taxLabel")?;
    let logo = s["logo"].as_str().ok_or("Invalid logo")?;
    if !logo.is_empty() {
        if logo.len() > 200000 {
            return Err("Logo too large.");
        }
        let bytes = BASE64_STANDARD
            .decode(
                logo.strip_prefix("data:image/png;base64,")
                    .ok_or("Use a PNG logo.")?,
            )
            .map_err(|_| "Invalid logo")?;
        let mut decoder = png::Decoder::new(std::io::Cursor::new(bytes));
        decoder.set_limits(png::Limits { bytes: 4_194_304 });
        let mut reader = decoder.read_info().map_err(|_| "Invalid PNG")?;
        let info = reader.info();
        if info.width > 512 || info.height > 512 || info.animation_control.is_some() {
            return Err("Use a static logo up to 512 pixels.");
        }
        let mut pixels = vec![0; reader.output_buffer_size().ok_or("Invalid logo")?];
        reader.next_frame(&mut pixels).map_err(|_| "Invalid PNG")?;
    }
    Ok(())
}
fn rows(db: &Connection, query: &str) -> Result<Vec<V>> {
    db.prepare(query)
        .safe()?
        .query_map([], |r| r.get::<_, String>(0))
        .safe()?
        .map(|r| serde_json::from_str(&r.safe()?).map_err(|_| "Invalid stored data."))
        .collect()
}
fn version(db: &Connection) -> Result<i64> {
    db.query_row("SELECT coalesce(max(version),0) FROM audit", [], |r| {
        r.get(0)
    })
    .safe()
}
fn today(db: &Connection) -> Result<String> {
    db.query_row("SELECT date('now','localtime')", [], |r| r.get(0))
        .safe()
}
fn date<'a>(db: &Connection, v: &'a V, k: &str) -> Result<&'a str> {
    let s = field(v, k)?;
    if s.len() != 10
        || !db
            .query_row("SELECT date(?1,'+0 days') IS ?1", [s], |r| {
                r.get::<_, bool>(0)
            })
            .safe()?
    {
        return Err("Enter a valid calendar date.");
    }
    Ok(s)
}
impl Database {
    pub fn revision(&self) -> Result<V> {
        self.0.query_row("SELECT coalesce(max(version),0),coalesce((SELECT revision FROM business),0),date('now','localtime') FROM audit",[],|r|Ok(json!({"version":r.get::<_,i64>(0)?,"profile":r.get::<_,i64>(1)?,"today":r.get::<_,String>(2)?}))).safe()
    }
    pub fn ledger(&mut self) -> Result<V> {
        let db = self.0.transaction().safe()?;
        let customers=rows(&db,"SELECT json_object('id',id,'name',name,'details',json(details),'archived',archived) FROM customer ORDER BY name COLLATE NOCASE")?;
        let items=rows(&db,"SELECT json_object('id',id,'name',name,'sku',sku,'details',json(details),'archived',archived) FROM item ORDER BY name COLLATE NOCASE")?;
        let documents=rows(&db,"SELECT json_object('id',d.id,'customer',customer,'kind',kind,'number',number,'status',status,'issued',issued,'due',due,'reason',reason,'source',source,'voided',CASE WHEN status='Voided' THEN date(updated_at,'localtime') END,'created',date(created_at,'localtime'),'header',json(header),'totals',json(totals),'collected',coalesce(b.collected,0),'lines',json((SELECT json_group_array(json(detail) ORDER BY position) FROM line WHERE document=d.id))) FROM document d LEFT JOIN balances b ON b.document=d.id ORDER BY d.rowid DESC")?;
        let payments=rows(&db,"SELECT json_object('id',p.id,'document',document,'amount',amount,'paid',paid,'method',method,'reference',reference,'notes',notes,'reason',r.reason,'reversed',r.reversed) FROM payment p LEFT JOIN reversal r ON r.payment=p.id ORDER BY p.rowid DESC")?;
        let audit=rows(&db,"SELECT json_object('action',action,'target',target,'at',created_at) FROM audit ORDER BY version DESC")?;
        let profile = db
            .query_row("SELECT revision FROM business", [], |r| r.get::<_, i64>(0))
            .safe()?;
        let value = json!({"version":version(&db)?,"profile":profile,"today":today(&db)?,"customers":customers,"items":items,"documents":documents,"payments":payments,"audit":audit});
        db.commit().safe()?;
        Ok(value)
    }

    pub fn post(&mut self, request: V) -> Result<String> {
        let encoded = request.to_string();
        if encoded.len() > 1_000_000 {
            return Err("Request too large.");
        }
        let digest = Sha256::digest(encoded.as_bytes()).to_vec();
        let operation = field(&request, "operation")?;
        Uuid::parse_str(operation).map_err(|_| "Missing operation ID.")?;
        let db = self
            .0
            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
            .safe()?;
        if let Some((prior, target)) = db
            .query_row(
                "SELECT digest,target FROM audit WHERE operation=?1",
                [operation],
                |r| Ok((r.get::<_, Vec<u8>>(0)?, r.get::<_, String>(1)?)),
            )
            .optional()
            .safe()?
        {
            return if prior == digest {
                Ok(target)
            } else {
                Err("Operation ID already used.")
            };
        }
        if request["version"].as_i64() != Some(version(&db)?) {
            return Err("Records changed in another window. Reopen this page before saving.");
        }
        let action = field(&request, "action")?;
        let data = &request["data"];
        let business: String = db
            .query_row("SELECT id FROM business", [], |r| r.get(0))
            .safe()?;
        let target = match action {
            "Import" => {
                let kind = field(data, "kind")?;
                let records = data["records"].as_array().ok_or("Select a CSV file.")?;
                if !matches!(kind, "Item" | "Customer") || !(1..=500).contains(&records.len()) {
                    return Err("Import between 1 and 500 records.");
                }
                for entry in records {
                    if !field(entry, "id")?.is_empty() {
                        return Err("Imports can only create records.");
                    }
                    let name = required(entry, "name")?;
                    let duplicate = if kind == "Customer" {
                        let email = field(&entry["details"], "email")?.trim();
                        db.query_row("SELECT EXISTS(SELECT 1 FROM customer WHERE name=?1 COLLATE NOCASE OR (?2<>'' AND trim(json_extract(details,'$.email'))=?2 COLLATE NOCASE))",[name,email],|r|r.get::<_,bool>(0)).safe()?
                    } else {
                        field(entry,"sku")?.trim().is_empty() && db.query_row("SELECT EXISTS(SELECT 1 FROM item WHERE name=?1 COLLATE NOCASE)",[name],|r|r.get::<_,bool>(0)).safe()?
                    };
                    if duplicate {
                        return Err("Duplicate customer or item. No rows were imported.");
                    }
                    record(&db, &business, kind, entry)?;
                }
                format!("{} {kind} records", records.len())
            }
            "Customer" | "Item" => record(&db, &business, action, data)?,
            "Draft" => draft(&db, &business, data)?,
            "Send" | "Accept" | "Reject" | "Convert" | "Issue" | "Void" => {
                transition(&db, &business, action, data)?
            }
            "Payment" | "Reverse" => payment(&db, action, data)?,
            _ => return Err("Unknown operation."),
        };
        db.execute(
            "INSERT INTO audit(business,operation,digest,action,target) VALUES(?1,?2,?3,?4,?5)",
            params![business, operation, digest, action, target],
        )
        .safe()?;
        db.commit().safe()?;
        Ok(target)
    }
}

fn record(db: &Connection, business: &str, action: &str, v: &V) -> Result<String> {
    let old = field(v, "id")?;
    let key = if old.is_empty() { id() } else { old.to_owned() };
    let name = required(v, "name")?;
    let d = &v["details"];
    let archived = v["archived"].as_bool().ok_or("Select a status.")?;
    let detail = d.to_string();
    let changed=if action=="Customer"{
 check_fields(d,"email phone billing shipping taxId notes")?;
 if old.is_empty(){db.execute("INSERT INTO customer(id,business,name,details,archived) VALUES(?1,?2,?3,?4,?5)",params![key,business,name,detail,archived])}
 else{db.execute("UPDATE customer SET name=?3,details=?4,archived=?5,updated_at=CURRENT_TIMESTAMP WHERE id=?1 AND business=?2",params![key,business,name,detail,archived])}
 }else{
 check_fields(d,"category description unit price tax kind")?;
 scaled(field(d,"price")?,2)?;
 rate(field(d,"tax")?)?;
 required(d,"unit")?;
 if !matches!(field(d,"kind")?,"Product"|"Service"){return Err("Invalid item type.")}
 let sku=field(v,"sku")?.trim();
 if !sku.is_empty()&&db.query_row("SELECT EXISTS(SELECT 1 FROM item WHERE sku=?1 AND id<>?2)",[sku,&key],|r|r.get::<_,bool>(0)).safe()?{return Err("SKU already in use.")}
 if old.is_empty(){db.execute("INSERT INTO item(id,business,name,details,archived,sku) VALUES(?1,?2,?3,?4,?5,?6)",params![key,business,name,detail,archived,sku])}
 else{db.execute("UPDATE item SET name=?3,details=?4,archived=?5,sku=?6,updated_at=CURRENT_TIMESTAMP WHERE id=?1 AND business=?2",params![key,business,name,detail,archived,sku])}
 }.safe()?;
    if changed != 1 {
        return Err("Record missing.");
    }
    Ok(key)
}

fn draft(db: &Connection, business: &str, v: &V) -> Result<String> {
    let old = field(v, "id")?;
    let key = if old.is_empty() { id() } else { old.to_owned() };
    let customer = field(v, "customer")?;
    let kind = field(v, "kind")?;
    if !matches!(kind, "Quotation" | "Invoice") {
        return Err("Invalid document type.");
    }
    let issued = date(db, v, "issued")?;
    let due = date(db, v, "due")?;
    if due < issued {
        return Err("End date must be on or after the document date.");
    }
    let pricing: Pricing =
        serde_json::from_value(v["pricing"].clone()).map_err(|_| "Invalid pricing.")?;
    let amounts = calculate(&pricing)?;
    let totals = serde_json::to_string(&amounts).map_err(|_| "Invalid totals.")?;
    let (name, details): (String, String) = db
        .query_row(
            "SELECT name,details FROM customer WHERE id=?1 AND archived=0",
            [customer],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|_| "Select an active customer.")?;
    let buyer: V = serde_json::from_str(&details).map_err(|_| "Invalid customer.")?;
    let (seller, currency, s): (String, String, String) = db
        .query_row("SELECT name,currency,settings FROM business", [], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?))
        })
        .safe()?;
    let prefs: V = serde_json::from_str(&s).map_err(|_| "Invalid settings.")?;
    let header=json!({"buyer":buyer,"name":name,"seller":seller,"currency":currency,"settings":prefs,"terms":field(v,"terms")?,"notes":field(v,"notes")?,"discount":pricing.discount,"percent":pricing.percent,"charges":pricing.charges}).to_string();
    if old.is_empty() {
        db.execute("INSERT INTO document(id,business,customer,kind,status,issued,due,header,totals,total) VALUES(?1,?2,?3,?4,'Draft',?5,?6,?7,?8,?9)",params![key,business,customer,kind,issued,due,header,totals,amounts.total]).safe()?;
    } else {
        if db.execute("UPDATE document SET customer=?3,issued=?5,due=?6,header=?7,totals=?8,total=?9,updated_at=CURRENT_TIMESTAMP WHERE id=?1 AND business=?2 AND kind=?4 AND status='Draft'",params![key,business,customer,kind,issued,due,header,totals,amounts.total]).safe()?!=1{return Err("Only drafts can be changed.")}
        db.execute("DELETE FROM line WHERE document=?1", [&key])
            .safe()?;
    }
    for (i, l) in pricing.lines.iter().enumerate() {
        if l.name.trim().is_empty()
            || l.name.len() > 1000
            || l.unit.len() > 80
            || l.name.contains('\0')
        {
            return Err("Give each line a short description.");
        }
        let item = (!l.item.is_empty()).then_some(&l.item);
        if item.is_some()
            && !db
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM item WHERE id=?1 AND archived=0)",
                    [&l.item],
                    |r| r.get::<_, bool>(0),
                )
                .safe()?
        {
            return Err("Select an active item or use a custom line.");
        }
        db.execute(
            "INSERT INTO line(document,position,item,detail) VALUES(?1,?2,?3,?4)",
            params![key, i as i64, item, json!(l).to_string()],
        )
        .safe()?;
    }
    Ok(key)
}

fn transition(db: &Connection, business: &str, action: &str, v: &V) -> Result<String> {
    let key = field(v, "id")?;
    let (kind, status, due, head): (String, String, String, String) = db
        .query_row(
            "SELECT kind,status,due,header FROM document WHERE id=?1",
            [key],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .safe()?;
    let now = today(db)?;
    let mut number: Option<String> = None;
    let mut reason = None;
    let mut target = key.to_owned();
    let next = match (kind.as_str(), status.as_str(), action) {
        ("Invoice", "Draft", "Issue") | ("Quotation", "Draft", "Send") => {
            let quote = kind == "Quotation";
            if quote && due < now {
                return Err("Extend the quotation validity date before sending.");
            }
            let header: V = serde_json::from_str(&head).map_err(|_| "Invalid document.")?;
            let settings = &header["settings"];
            let prefix = if quote {
                "QUO"
            } else {
                settings["prefix"].as_str().unwrap_or("INV").trim()
            };
            let start = if quote {
                1
            } else {
                settings["start"]
                    .as_str()
                    .and_then(|s| s.parse::<i64>().ok())
                    .unwrap_or(1)
            };
            let device: Option<String> = db
                .query_row("SELECT device FROM sync_state", [], |r| r.get(0))
                .optional()
                .safe()?;
            let prefix = match device {
                Some(d) => format!("{prefix}-{}", d.replace('-', "")[..12].to_ascii_uppercase()),
                None => prefix.to_owned(),
            };
            let seq:i64=db.query_row("INSERT INTO series(business,prefix,next) VALUES(?1,?2,?3+1) ON CONFLICT(business,prefix) DO UPDATE SET next=max(next,?3)+1 RETURNING next-1",params![business,prefix,start],|r|r.get(0)).safe()?;
            number = Some(format!("{prefix}-{seq:05}"));
            if quote {
                "Sent"
            } else {
                "Issued"
            }
        }
        ("Quotation", "Sent", "Accept" | "Reject") if due >= now => {
            if action == "Accept" {
                "Accepted"
            } else {
                "Rejected"
            }
        }
        ("Quotation", "Accepted", "Convert") => {
            target = id();
            db.execute("INSERT INTO document(id,business,customer,kind,status,issued,due,header,totals,total,source) SELECT ?1,business,customer,'Invoice','Draft',?2,date(?2,'+30 days'),header,totals,total,id FROM document WHERE id=?3",params![target,now,key]).safe()?;
            db.execute("INSERT INTO line(document,position,item,detail) SELECT ?1,position,item,detail FROM line WHERE document=?2",params![target,key]).safe()?;
            "Converted"
        }
        ("Invoice", "Issued", "Void") => {
            if db
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM balances WHERE document=?1)",
                    [key],
                    |r| r.get::<_, bool>(0),
                )
                .safe()?
            {
                return Err("Reverse remaining payments before voiding.");
            }
            reason = Some(required(v, "reason")?);
            "Voided"
        }
        _ => return Err("This action is not available for this document or date."),
    };
    db.execute("UPDATE document SET status=?2,number=coalesce(?3,number),reason=?4,updated_at=CURRENT_TIMESTAMP WHERE id=?1",params![key,next,number,reason]).safe()?;
    Ok(target)
}

fn payment(db: &Connection, action: &str, v: &V) -> Result<String> {
    let key = field(v, "id")?;
    let now = today(db)?;
    if action == "Reverse" {
        let reason = required(v, "reason")?;
        db.execute(
            "INSERT INTO reversal(payment,reason,reversed) VALUES(?1,?2,?3)",
            params![key, reason, now],
        )
        .map_err(|_| "Payment missing or already reversed.")?;
        return Ok(key.to_owned());
    }
    let paid = date(db, v, "paid")?;
    let amount = scaled(field(v, "amount")?, 2)? as i64;
    let method = field(v, "method")?;
    if amount == 0
        || paid > now.as_str()
        || !matches!(
            method,
            "Cash" | "Bank transfer" | "Cheque" | "Card" | "Mobile wallet" | "Other"
        )
    {
        return Err("Check amount, method and payment date.");
    }
    let receipt = id();
    db.execute("INSERT INTO payment(id,document,amount,paid,method,reference,notes) VALUES(?1,?2,?3,?4,?5,?6,?7)",params![receipt,key,amount,paid,method,field(v,"reference")?,field(v,"notes")?]).map_err(|_|"Check invoice status, remaining balance and invoice date.")?;
    Ok(receipt)
}
