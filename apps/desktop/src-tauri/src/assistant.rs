use crate::{money::Result, store::Database};
use serde_json::{json, Value};
use std::{
    io::{Read, Write},
    process::{Command, Stdio},
    sync::Mutex,
    time::{Duration, Instant},
};

static WORKER: Mutex<()> = Mutex::new(());
const SCRIPT: &str = include_str!("../../../assistant/worker.py");

fn worker(action: &str, data: Value) -> Result<Value> {
    let _guard = WORKER
        .try_lock()
        .map_err(|_| "Another local task is running.")?;
    let exe = dirs::data_local_dir()
        .ok_or("Local folder unavailable.")?
        .join("Programs/Python/Python311/python.exe");
    let mut cmd = Command::new(exe);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    let mut child = cmd
        .args(["-E", "-P", "-X", "utf8", "-c", SCRIPT])
        .env("OMP_NUM_THREADS", "2")
        .env("OPENBLAS_NUM_THREADS", "1")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| "Install per-user Python 3.11 and the Enavue assistant dependencies.")?;
    let mut input = child.stdin.take().ok_or("Cannot open worker.")?;
    let output = child.stdout.take().ok_or("Cannot read worker.")?;
    let request = json!({"action":action,"data":data});
    std::thread::spawn(move || {
        let _ = input.write_all(request.to_string().as_bytes());
    });
    let reader = std::thread::spawn(move || {
        let mut bytes = Vec::new();
        output.take(400_000).read_to_end(&mut bytes).map(|_| bytes)
    });
    let start = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if start.elapsed() < Duration::from_secs(70) => {
                std::thread::sleep(Duration::from_millis(60))
            }
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("Local task timed out.");
            }
        }
    }
    let bytes = reader
        .join()
        .ok()
        .and_then(|r| r.ok())
        .ok_or("Worker stopped.")?;
    serde_json::from_slice(&bytes)
        .map_err(|_| "Local assistant unavailable. Check Python dependencies.")
}

pub fn run(db: &Database, input: Value) -> Result<Value> {
    match input["action"].as_str() {
        Some("extract") => {
            let encoded = input["file"]
                .as_str()
                .filter(|s| !s.is_empty() && s.len() <= 5_333_336)
                .ok_or("Choose a file up to 4 MB.")?;
            worker("extract", json!(encoded))
        }
        Some("insights") => {
            let mut statement=db.0.prepare("SELECT d.id,d.total,d.total-coalesce(b.collected,0),
            CASE WHEN d.total>coalesce(b.collected,0) THEN max(0,cast(julianday(date('now','localtime'))-julianday(d.due) as integer)) ELSE 0 END
            FROM document d LEFT JOIN balances b ON d.id=b.document WHERE d.status='Issued' AND d.kind='Invoice' ORDER BY d.issued DESC,d.id LIMIT 5000").map_err(|_|"Cannot load invoices.")?;
            let rows = statement
                .query_map([], |r| {
                    Ok(json!([
                        r.get::<_, String>(0)?,
                        r.get::<_, i64>(1)?,
                        r.get::<_, i64>(2)?,
                        r.get::<_, i64>(3)?
                    ]))
                })
                .map_err(|_| "Cannot load invoices.")?
                .collect::<rusqlite::Result<Vec<_>>>()
                .map_err(|_| "Cannot load invoices.")?;
            worker("insights", json!(rows))
        }
        Some("handoff") => {
            let id = input["id"].as_str().ok_or("Select an invoice.")?;
            let amount = input["balance"]
                .as_i64()
                .filter(|n| *n > 0)
                .ok_or("Check the balance.")?;
            let event=db.0.query_row("SELECT d.number,d.due,w.currency,date('now','localtime') FROM document d JOIN business w ON w.id=d.business LEFT JOIN balances b ON b.document=d.id
            WHERE d.id=?1 AND d.kind='Invoice' AND d.status='Issued' AND d.due<=date('now','localtime') AND d.total-coalesce(b.collected,0)=?2",
            (id,amount),|r|Ok(json!({"number":r.get::<_,String>(0)?,"due":r.get::<_,String>(1)?,"currency":r.get::<_,String>(2)?,"balance":amount,"eventId":format!("{}-{}-{}",id,r.get::<_,String>(3)?,amount)}))).map_err(|_|"Invoice no longer due or balance changed. Refresh before sending.")?;
            worker("handoff", event)
        }
        _ => Err("Unknown assistant task."),
    }
}
