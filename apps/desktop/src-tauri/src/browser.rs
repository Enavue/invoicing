//! A single-user, loopback-only companion. Never expose the database or accept paths.
use crate::money;
use axum::{
    body::Body,
    extract::{DefaultBodyLimit, Request, State},
    http::{header, HeaderMap, HeaderValue, StatusCode, Uri},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::post,
    Json, Router,
};
use include_dir::{include_dir, Dir};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{path::PathBuf, sync::Arc};
use uuid::Uuid;

static ASSETS: Dir<'static> = include_dir!("$CARGO_MANIFEST_DIR/../dist");

#[derive(Clone)]
struct Host {
    authority: String,
    bearer: String,
    root: PathBuf,
    session: Option<crate::access::Session>,
    pinned: bool,
    slots: Arc<tokio::sync::Semaphore>,
}

impl Host {
    fn new(address: std::net::SocketAddr, root: PathBuf) -> Self {
        Self {
            authority: address.to_string(),
            bearer: format!(
                "Bearer {}{}",
                Uuid::new_v4().simple(),
                Uuid::new_v4().simple()
            ),
            session: None,
            pinned: false,
            root,
            slots: Arc::new(tokio::sync::Semaphore::new(8)),
        }
    }
    fn url(&self) -> String {
        format!("http://{}/#connect={}", self.authority, &self.bearer[7..])
    }
    fn router(self) -> Router {
        Router::new()
            .route("/api", post(command))
            .fallback(assets)
            .layer(DefaultBodyLimit::max(20_000_000))
            .layer(middleware::from_fn_with_state(self.clone(), guard))
            .with_state(self)
    }
}
fn exact(headers: &HeaderMap, key: &str, value: &str) -> bool {
    let mut values = headers.get_all(key).iter();
    values
        .next()
        .is_some_and(|h| h.as_bytes() == value.as_bytes())
        && values.next().is_none()
}
async fn guard(State(host): State<Host>, req: Request, next: Next) -> Response {
    let h = req.headers();
    if !exact(h, "host", &host.authority)
        || (req.uri().path() == "/api"
            && (!exact(h, "origin", &format!("http://{}", host.authority))
                || !exact(h, "authorization", &host.bearer)
                || !exact(h, "content-type", "application/json")))
    {
        return StatusCode::FORBIDDEN.into_response();
    }
    let Ok(_permit) = host.slots.try_acquire() else {
        return StatusCode::TOO_MANY_REQUESTS.into_response();
    };
    let mut result = next.run(req).await;
    for (name,value) in [
        ("cache-control","no-store"),
        ("permissions-policy","camera=(), microphone=(), geolocation=(), payment=()"),
        ("x-content-type-options","nosniff"),
        ("referrer-policy","no-referrer"),
        ("cross-origin-resource-policy","same-origin"),
        ("cross-origin-opener-policy","same-origin"),
        ("content-security-policy","default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; connect-src 'self' https://localhost:7443")
    ]{result.headers_mut().insert(name,HeaderValue::from_static(value));}
    result
}
async fn assets(uri: Uri) -> Response {
    let key = match uri.path() {
        "/" => "index.html",
        path => path.trim_start_matches('/'),
    };
    let Some(file) = ASSETS.get_file(key) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let mime = match key.rsplit('.').next() {
        Some("html") => "text/html; charset=utf-8",
        Some("css") => "text/css",
        Some("js") => "text/javascript",
        Some("svg") => "image/svg+xml",
        Some("woff2") => "font/woff2",
        _ => return StatusCode::NOT_FOUND.into_response(),
    };
    ([(header::CONTENT_TYPE, mime)], Body::from(file.contents())).into_response()
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Call {
    command: String,
    args: Value,
}
fn dispatch(host: Host, call: Call) -> money::Result<Value> {
    if host.pinned {
        crate::storage::check(&host.root)?;
    }
    let token = Some(call.args["session"].as_str().unwrap_or(""));
    if call.command == "access" {
        return match &host.session {
            Some(session) => session.command(&host.root, call.args["input"].clone(), token),
            None => Ok(json!("demo")),
        };
    }
    let action = if call.command == "post" {
        &call.args["request"]["action"]
    } else {
        &call.args["input"]["action"]
    }
    .as_str()
    .unwrap_or("")
    .to_owned();
    let owner = match &host.session {
        Some(session) => session.permit(&host.root, token, &call.command, &action)?,
        None => true,
    };
    if call.command == "recovery"
        && call.args["input"]["action"] == "offsite"
        && host.session.is_some()
    {
        return crate::offsite::manual(&host.root, call.args["input"]["request"].clone());
    }
    let parse_error = |_: serde_json::Error| "Check the submitted values.";
    let args = &call.args;
    crate::license::guard(
        &host.root,
        &call.command,
        if call.command == "post" {
            &args["request"]
        } else {
            &args["input"]
        },
    )?;
    let operation = |db: &mut crate::store::Database| match call.command.as_str() {
        "entitlement" => {
            let mut data = crate::license::command(&host.root, args["input"].clone())?;
            if !owner {
                data["token"] = Value::Null;
            }
            Ok(data)
        }
        "read_workspace" => Ok(json!(db.read()?)),
        "save_workspace" => Ok(json!(
            db.save(serde_json::from_value(args["input"].clone()).map_err(parse_error)?)?
        )),
        "save_export" => crate::storage::save_export(&host.root, args["input"].clone()),
        "automation" => crate::assistant::run(db, args["input"].clone()),
        "ledger" => db.ledger(),
        "post" => Ok(json!(db.post(args["request"].clone())?)),
        "estimate" => Ok(json!(money::calculate(
            &serde_json::from_value(args["pricing"].clone()).map_err(parse_error)?
        )?)),
        "revision" => db.revision(),
        "sync_workspace" => crate::sync::run(db, args["input"].clone()),
        "recovery" => crate::recovery::run(db, args["input"].clone()),
        "backup" => Ok(json!(db.backup()?)),
        _ => Err("Unknown command."),
    };
    if let Some(session) = &host.session {
        session.checked(&host.root, Some((token, &call.command, &action)), operation)
    } else {
        operation(&mut crate::open_at(&host.root)?)
    }
}
async fn command(State(host): State<Host>, Json(call): Json<Call>) -> Response {
    match tokio::task::spawn_blocking(move || dispatch(host, call)).await {
        Ok(Ok(value)) => Json(value).into_response(),
        Ok(Err(error)) => (
            StatusCode::UNPROCESSABLE_ENTITY,
            Json(json!({"error":error})),
        )
            .into_response(),
        Err(_) => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}
pub(crate) fn demo_window(root: PathBuf) -> money::Result<()> {
    let listener = std::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0))
        .map_err(|_| "Cannot start demo listener.")?;
    listener
        .set_nonblocking(true)
        .map_err(|_| "Cannot start demo listener.")?;
    let host = Host::new(
        listener.local_addr().map_err(|_| "No local address.")?,
        root,
    );
    let url = host.url();
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|_| "Cannot start demo runtime.")?;
    let socket = {
        let _enter = runtime.enter();
        tokio::net::TcpListener::from_std(listener).map_err(|_| "Cannot open demo listener.")?
    };
    std::thread::spawn(move || {
        runtime.block_on(async move {
            let _ = axum::serve(socket, host.router()).await;
        })
    });
    open::that(url).map_err(|_| "Unable to open the default browser.")
}
pub fn run() -> std::io::Result<()> {
    let root = crate::storage::root().map_err(std::io::Error::other)?;
    tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build()?.block_on(async move{
        let listener=tokio::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST,0)).await?;
        let session=crate::access::Session::default();crate::recovery::start(root.clone(),session.clone());
        let mut host=Host::new(listener.local_addr()?,root);host.pinned=true;host.session=Some(session);
        println!("Enavue Invoicing is available in your default browser.\nKeep this window open. Close it or press Ctrl+C to end browser access.");
        open::that(host.url()).map_err(|_|std::io::Error::other("Unable to open the default browser."))?;
        axum::serve(listener,host.router()).await
    })
}
#[cfg(test)]
mod tests {
    #[test]
    #[ignore = "requires installed Edge and built frontend"]
    fn browser_workflow() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().to_owned();
        tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().unwrap().block_on(async move{
            let listener=tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let mut host=Host::new(listener.local_addr().unwrap(),root.clone());
let session=crate::access::Session::default(); host.session=Some(session.clone());
            let url=host.url();
            let server=tokio::spawn(async move{axum::serve(listener,host.router()).await.unwrap()});
            let status=tokio::task::spawn_blocking(move||{
                let mut child=std::process::Command::new("node").arg("tests/browser.mjs")
                    .env("ENAVUE_BROWSER_TEST",url)
                    .env("ENAVUE_TEST_DIR",&root).spawn().unwrap();
                let mut ok=false;
                for _ in 0..600{
                    if child.try_wait().unwrap().is_some(){break}
                    if root.join("saved").is_file(){
                        session.run(&root,|db|{
                        let ledger=db.ledger().unwrap();
                        assert_eq!(ledger["documents"][0]["collected"],7500);
                        assert_eq!(ledger["documents"][0]["totals"]["total"],20000);
                        db.post(json!({"operation":Uuid::new_v4().to_string(),"version":ledger["version"],"action":"Reverse","data":{"id":ledger["payments"][0]["id"],"reason":"Test correction from native client"}})).unwrap();
                        Ok(())}).unwrap();
                        ok=true;
                        break;
                    }
                    std::thread::sleep(std::time::Duration::from_millis(200));
                }
                let success=child.wait().unwrap().success();
                ok&&success
            }).await.unwrap();
            server.abort();
            assert!(status);
        });
    }
    use super::*;
    use tower::ServiceExt;
    #[test]
    fn accounts_across_launchers() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        let owner = crate::access::Session::default();
        let master = Uuid::new_v4().to_string();
        let phrase = Uuid::new_v4().to_string();
        owner
            .command(
                dir,
                json!({"action":"setup","phrase":master,"confirm":master}),
                None,
            )
            .unwrap();
        let mut host = Host::new("127.0.0.1:8765".parse().unwrap(), dir.to_owned());
        host.session = Some(crate::access::Session::default());
        let send = |command: &str, args: Value| {
            dispatch(
                host.clone(),
                Call {
                    command: command.into(),
                    args,
                },
            )
        };
        let create = |name: &str, role: &str, version: &str| {
            owner.command(dir,json!({"action":"account","username":name,"role":role,"phrase":phrase,"version":version,"ownerPassword":master}),None)
        };
        assert!(create("owner", "Sales", "").is_err());
        assert!(create("guest", "Owner", "").is_err());
        let users = create("guest", "Viewer", "").unwrap();
        let version = &users[0]["version"];
        let toggle = |action: &str| {
            owner.command(
                dir,
                json!({"action":action,"username":"guest","version":version}),
                None,
            )
        };
        let old = crate::access::Session::default();
        old.command(
            dir,
            json!({"action":"login","username":"guest","phrase":phrase}),
            None,
        )
        .unwrap();
        toggle("suspend").unwrap();
        assert!(old.permit(dir, None, "ledger", "").is_err());
        assert!(crate::accounts::unlock(dir, "guest".into(), &json!({"phrase":phrase})).is_err());
        toggle("resume").unwrap();
        assert!(old.permit(dir, None, "ledger", "").is_err());
        let history = owner
            .command(dir, json!({"action":"history","search":"guest"}), None)
            .unwrap();
        assert_eq!(history[0]["action"], "Account resumed");
        assert!(!history.to_string().contains(&phrase));
        let login = || {
            send(
                "access",
                json!({"input":{"action":"login","username":"Guest","phrase":phrase}}),
            )
            .unwrap()
        };
        let token = login();
        assert!(send("read_workspace", json!({"session":token})).is_ok());
        for cmd in [
            "post",
            "save_workspace",
            "recovery",
            "backup",
            "sync_workspace",
            "automation",
            "entitlement",
        ] {
            assert!(send(
                cmd,
                json!({"session":token,"request":{"action":"Payment"},"input":{"action":"clear"}})
            )
            .is_err());
        }
        assert!(send(
            "access",
            json!({"session":token,"input":{"action":"users"}})
        )
        .is_err());
        let v = users[0]["version"].as_str().unwrap();
        let changed = create("guest", "Sales", v).unwrap();
        assert!(send("read_workspace", json!({"session":token})).is_err());
        let token = login();
        let local = crate::access::Session::default();
        local
            .command(
                dir,
                json!({"action":"login","username":"guest","phrase":phrase}),
                None,
            )
            .unwrap();
        assert!(local.permit(dir, None, "post", "Draft").is_ok());
        assert!(local.permit(dir, None, "post", "Payment").is_err());
        assert!(local.permit(dir, None, "post", "Void").is_err());
        assert!(local.permit(dir, None, "recovery", "").is_err());
        assert!(owner
            .command(
                dir,
                json!({"action":"remove","username":"guest","version":v}),
                None
            )
            .is_err());
        owner
            .command(
                dir,
                json!({"action":"remove","username":"guest","version":changed[0]["version"]}),
                None,
            )
            .unwrap();
        assert!(local.run(dir, |db| db.ledger()).is_err());
        assert!(send("read_workspace", json!({"session":token})).is_err());
        assert!(send(
            "access",
            json!({"input":{"action":"login","username":"guest","phrase":phrase}})
        )
        .is_err());
        assert!(owner.permit(dir, None, "backup", "").is_ok());
    }
    #[test]
    fn browser_and_native_share_one_file() {
        let tmp = tempfile::tempdir().unwrap();
        let host = Host::new("127.0.0.1:8765".parse().unwrap(), tmp.path().to_owned());
        let call = |name: &str, args: Value| {
            dispatch(
                host.clone(),
                Call {
                    command: name.into(),
                    args,
                },
            )
        };
        call(
            "save_workspace",
            json!({"input":{"name":"Browser","currency":"PKR","revision":0}}),
        )
        .unwrap();
        let mut native = crate::open_at(tmp.path()).unwrap();
        let backup = call("backup", json!({})).unwrap();
        let copy =
            crate::store::Database::open(std::path::Path::new(backup.as_str().unwrap())).unwrap();
        assert_eq!(json!(copy.read().unwrap())["name"], "Browser");
        assert_eq!(json!(native.read().unwrap())["name"], "Browser");
        native
            .save(
                serde_json::from_value(json!({"name":"Desktop","currency":"PKR","revision":1}))
                    .unwrap(),
            )
            .unwrap();
        assert_eq!(
            call("read_workspace", json!({})).unwrap()["name"],
            "Desktop"
        );
        assert!(call(
            "save_workspace",
            json!({"input":{"name":"Stale","currency":"PKR","revision":1}})
        )
        .is_err());
        assert!(call("open_browser", json!({})).is_err());
        assert_eq!(json!(copy.read().unwrap())["name"], "Browser");
        assert_ne!(backup, call("backup", json!({})).unwrap());
    }
    #[test]
    fn only_authenticated_same_origin_requests() {
        let tmp = tempfile::tempdir().unwrap();
        let h = Host::new("127.0.0.1:8765".parse().unwrap(), tmp.path().to_owned());
        let app = h.clone().router();
        tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap()
            .block_on(async {
                for (authority, origin, token, expected) in [
                    (
                        "localhost:8765",
                        "http://127.0.0.1:8765",
                        &h.bearer[..],
                        403,
                    ),
                    (
                        "127.0.0.1:8765",
                        "http://example.invalid",
                        &h.bearer[..],
                        403,
                    ),
                    ("127.0.0.1:8765", "http://127.0.0.1:8765", "", 403),
                    (
                        "127.0.0.1:8765",
                        "http://127.0.0.1:8765",
                        &h.bearer[..],
                        200,
                    ),
                ] {
                    let req = axum::http::Request::post("/api")
                        .header("host", authority)
                        .header("origin", origin)
                        .header("authorization", token)
                        .header("content-type", "application/json")
                        .body(Body::from(r#"{"command":"read_workspace","args":{}}"#))
                        .unwrap();
                    let res = app.clone().oneshot(req).await.unwrap();
                    assert_eq!(res.status().as_u16(), expected);
                    assert!(!res.headers().contains_key("access-control-allow-origin"));
                    if expected == 200 {
                        assert_eq!(res.headers()["cache-control"], "no-store");
                        assert_eq!(res.headers()["referrer-policy"], "no-referrer");
                        assert!(res.headers()["content-security-policy"]
                            .to_str()
                            .unwrap()
                            .contains("frame-ancestors 'none'"));
                        assert!(res.headers().contains_key("permissions-policy"));
                    }
                }
            });
    }
}
