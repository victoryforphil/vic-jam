use axum::{
    Router,
    extract::ws::{Message, WebSocket, WebSocketUpgrade},
    http::{HeaderMap, StatusCode},
    response::{Html, IntoResponse},
    routing::get,
};
use std::{
    collections::HashMap,
    process::{Command, Stdio},
    sync::Mutex,
    time::Duration,
};
use tokio::{
    net::TcpListener,
    sync::{mpsc, oneshot},
    time::{Instant, sleep_until, timeout},
};

pub(crate) const MAIN: &str = "https://jam.victoryfor.dev";
const EXPIRED: &str = "Sharing disconnected. Sign in again.";
/// An 8 MiB image as base64, plus its envelope.
const MAX_REPLY: usize = 12 * 1024 * 1024;
/// Requests the browser works on at once. Others wait their turn, so nothing is refused or lost.
const MAX_ACTIVE: usize = 8;
const MAX_WAITING: usize = 64;
/// The page answers every request within 30 seconds, even to say it failed. Silence means it is gone.
const UNRESPONSIVE: Duration = Duration::from_secs(45);

fn origin() -> &'static str {
    if cfg!(debug_assertions) && option_env!("VIC_JAM_LOCAL_SHARING") == Some("1") {
        "http://127.0.0.1:8757"
    } else {
        MAIN
    }
}

struct Request {
    body: String,
    reply: oneshot::Sender<String>,
}

struct Connection {
    // Dropping this also stops the socket if it is waiting for an API reply.
    _stop: oneshot::Sender<()>,
    requests: mpsc::Sender<Request>,
    ready: oneshot::Receiver<()>,
    connected: bool,
}

#[derive(Default)]
pub struct Session(Mutex<Option<Connection>>);

fn allowed(headers: &HeaderMap, host: &str) -> bool {
    headers.get("host").is_some_and(|h| h == host)
        && headers
            .get("origin")
            .is_some_and(|h| h == &format!("http://{host}"))
}

/// The page returns the ID of the request it answers. Everything else in a reply is for the frontend.
#[derive(serde::Deserialize)]
struct Envelope {
    id: u64,
}

/// Adds the ID to a request the frontend serialized, which is always a JSON object with fields.
fn with_id(id: u64, body: &str) -> Option<String> {
    let fields = body.strip_prefix('{').filter(|f| f.starts_with('"'))?;
    Some(format!("{{\"id\":{id},{fields}"))
}

/// Several requests share the socket, so a large image never holds up a save or presence.
async fn relay(mut socket: WebSocket, mut requests: mpsc::Receiver<Request>) {
    if socket
        .send(Message::Text("connected".into()))
        .await
        .is_err()
    {
        return;
    }
    let mut next = 0u64;
    let mut active: HashMap<u64, (Instant, oneshot::Sender<String>)> = HashMap::new();
    loop {
        let oldest = active.values().map(|(sent, _)| *sent).min();
        let silent = async {
            match oldest {
                Some(sent) => sleep_until(sent + UNRESPONSIVE).await,
                None => std::future::pending().await,
            }
        };
        tokio::select! {
            _ = silent => return,
            message = socket.recv() => {
                let Some(Ok(message)) = message else { return };
                let text = match message {
                    Message::Text(text) => text,
                    Message::Ping(_) | Message::Pong(_) => continue,
                    _ => return,
                };
                let Ok(Envelope { id }) = serde_json::from_str(&text) else { return };
                // The caller may have stopped waiting. That is not a reason to end the session.
                let Some((_, reply)) = active.remove(&id) else { return };
                let _ = reply.send(text.to_string());
            }
            request = requests.recv(), if active.len() < MAX_ACTIVE => {
                let Some(Request { body, reply }) = request else { return };
                if reply.is_closed() {
                    continue;
                }
                next += 1;
                let Some(body) = with_id(next, &body) else { continue };
                if socket.send(Message::Text(body.into())).await.is_err() {
                    return;
                }
                active.insert(next, (Instant::now(), reply));
            }
        }
    }
}

async fn pair(
    listener: TcpListener,
    host: String,
    code: String,
    requests: mpsc::Receiver<Request>,
    ready: oneshot::Sender<()>,
) {
    let (send, mut sockets) = mpsc::channel(1);
    let page = include_str!("relay.html").replace("SERVICE_ORIGIN", origin());
    let app = Router::new()
        .route("/", get(async move || ([
            ("Cache-Control", "no-store"), ("Referrer-Policy", "no-referrer"),
            ("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'"),
        ], Html(page))))
        .route("/session", get(async move |headers: HeaderMap, ws: WebSocketUpgrade| {
            if !allowed(&headers, &host) { return StatusCode::FORBIDDEN.into_response(); }
            ws.max_message_size(MAX_REPLY).on_upgrade(async move |socket| { let _ = send.try_send(socket); })
        }));
    // Accept one attempt. Drop the listener before allowing any board traffic.
    let accept = async {
        let mut socket = tokio::select! {
            _ = axum::serve(listener, app).into_future() => return None,
            socket = sockets.recv() => socket?,
        };
        match socket.recv().await {
            Some(Ok(Message::Text(value))) if value.as_str() == code => Some(socket),
            _ => None,
        }
    };
    let Ok(Some(socket)) = timeout(Duration::from_secs(120), accept).await else {
        return;
    };
    if ready.send(()).is_ok() {
        let _ = timeout(Duration::from_secs(3600), relay(socket, requests)).await;
    }
}

#[tauri::command]
pub async fn start_sharing(state: tauri::State<'_, Session>) -> Result<String, &'static str> {
    let error = "Could not start sharing. Check your default browser and try again.";
    let listener = TcpListener::bind("127.0.0.1:0").await.map_err(|_| error)?;
    let addr = listener.local_addr().map_err(|_| error)?;
    let code = format!(
        "{}-{:012x}",
        addr.port(),
        getrandom::u64().map_err(|_| error)? >> 16
    );
    let (requests, receiver) = mpsc::channel(MAX_WAITING);
    let (notify, ready) = oneshot::channel();
    let (stop, stopped) = oneshot::channel();
    let opener = if cfg!(target_os = "macos") {
        "/usr/bin/open"
    } else {
        "/usr/bin/xdg-open"
    };
    let mut child = Command::new(opener)
        .arg(format!("{}/desktop", origin()))
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| error)?;
    let launched = tauri::async_runtime::spawn_blocking(move || child.wait());
    *state.0.lock().unwrap() = Some(Connection {
        _stop: stop,
        requests,
        ready,
        connected: false,
    });
    let challenge = code.clone();
    tokio::spawn(async move {
        let pairing = pair(listener, addr.to_string(), challenge, receiver, notify);
        tokio::pin!(pairing);
        // Some default browser handlers stay alive until the tab closes.
        let launch_failed = async {
            if matches!(launched.await, Ok(Ok(status)) if status.success()) {
                std::future::pending::<()>().await;
            }
        };
        tokio::select! {
            biased;
            _ = stopped => (),
            _ = launch_failed => (),
            _ = pairing => (),
        }
    });
    Ok(code)
}

#[tauri::command]
pub fn sharing_status(state: tauri::State<'_, Session>) -> &'static str {
    let mut guard = state.0.lock().unwrap();
    let Some(connection) = guard.as_mut() else {
        return "";
    };
    if connection.requests.is_closed() {
        return "expired";
    }
    if !connection.connected {
        connection.connected = connection.ready.try_recv().is_ok();
    }
    if connection.connected {
        origin()
    } else {
        "waiting"
    }
}

#[tauri::command]
pub async fn sharing_request(
    state: tauri::State<'_, Session>,
    body: String,
) -> Result<String, &'static str> {
    let (reply, result) = oneshot::channel();
    let requests = {
        let guard = state.0.lock().unwrap();
        let connection = guard.as_ref().filter(|c| c.connected).ok_or(EXPIRED)?;
        connection.requests.clone()
    };
    requests
        .send(Request { body, reply })
        .await
        .map_err(|_| EXPIRED)?;
    result.await.map_err(|_| EXPIRED)
}

#[tauri::command]
pub fn stop_sharing(state: tauri::State<'_, Session>) {
    *state.0.lock().unwrap() = None;
}

#[cfg(test)]
mod tests {
    use super::*;
    use futures_util::{SinkExt, StreamExt};
    use tokio_tungstenite::{
        MaybeTlsStream, WebSocketStream, connect_async,
        tungstenite::{Message as Frame, client::IntoClientRequest},
    };

    type Page = WebSocketStream<MaybeTlsStream<tokio::net::TcpStream>>;

    /// Pairs a stand-in browser page with the real listener and relay.
    async fn paired() -> (Page, mpsc::Sender<Request>, tokio::task::JoinHandle<()>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let host = listener.local_addr().unwrap().to_string();
        let (requests, receiver) = mpsc::channel(MAX_WAITING);
        let (notify, ready) = oneshot::channel();
        let task = tokio::spawn(pair(
            listener,
            host.clone(),
            "synthetic-code".into(),
            receiver,
            notify,
        ));
        let mut request = format!("ws://{host}/session")
            .into_client_request()
            .unwrap();
        request
            .headers_mut()
            .insert("origin", format!("http://{host}").parse().unwrap());
        let (mut page, _) = connect_async(request).await.unwrap();
        page.send(Frame::text("synthetic-code")).await.unwrap();
        ready.await.unwrap();
        assert_eq!(text(&mut page).await, "connected");
        (page, requests, task)
    }

    async fn text(page: &mut Page) -> String {
        let frame = timeout(Duration::from_secs(5), page.next()).await.unwrap();
        frame.unwrap().unwrap().into_text().unwrap().to_string()
    }

    async fn ask(requests: &mpsc::Sender<Request>, name: &str) -> oneshot::Receiver<String> {
        let (reply, result) = oneshot::channel();
        let body = format!("{{\"path\":\"{name}\"}}");
        requests.send(Request { body, reply }).await.ok().unwrap();
        result
    }

    #[tokio::test]
    async fn replies_reach_their_own_request_in_any_order() {
        let (mut page, requests, _task) = paired().await;
        let image = ask(&requests, "image").await;
        let presence = ask(&requests, "presence").await;
        assert_eq!(text(&mut page).await, r#"{"id":1,"path":"image"}"#);
        // The second request goes out while the first is still being answered.
        assert_eq!(text(&mut page).await, r#"{"id":2,"path":"presence"}"#);
        page.send(Frame::text(r#"{"id":2,"status":200}"#))
            .await
            .unwrap();
        assert_eq!(presence.await.unwrap(), r#"{"id":2,"status":200}"#);
        let large = format!(r#"{{"id":1,"body":"{}"}}"#, "A".repeat(11_184_812));
        page.send(Frame::text(large.clone())).await.unwrap();
        assert!(image.await.unwrap() == large);
    }

    #[tokio::test]
    async fn an_abandoned_request_does_not_end_the_session() {
        let (mut page, requests, _task) = paired().await;
        drop(ask(&requests, "abandoned").await);
        let kept = ask(&requests, "kept").await;
        loop {
            let sent = text(&mut page).await;
            let Envelope { id } = serde_json::from_str(&sent).unwrap();
            page.send(Frame::text(format!(r#"{{"id":{id}}}"#)))
                .await
                .unwrap();
            if sent.contains("kept") {
                break;
            }
        }
        assert!(kept.await.is_ok());
    }

    #[tokio::test]
    async fn requests_over_the_limit_wait_their_turn() {
        let (mut page, requests, _task) = paired().await;
        let mut waiting = Vec::new();
        for _ in 0..MAX_ACTIVE + 1 {
            waiting.push(ask(&requests, "busy").await);
        }
        for _ in 0..MAX_ACTIVE {
            text(&mut page).await;
        }
        assert!(
            timeout(Duration::from_millis(100), page.next())
                .await
                .is_err()
        );
        page.send(Frame::text(r#"{"id":1}"#)).await.unwrap();
        assert!(text(&mut page).await.starts_with(r#"{"id":9,"#));
    }

    #[tokio::test]
    async fn an_unknown_reply_or_a_closed_page_ends_every_waiting_request() {
        for ending in [Frame::text(r#"{"id":99}"#), Frame::text("disconnected")] {
            let (mut page, requests, task) = paired().await;
            let waiting = ask(&requests, "waiting").await;
            text(&mut page).await;
            page.send(ending).await.unwrap();
            assert!(waiting.await.is_err());
            task.await.unwrap();
            assert!(requests.is_closed());
        }
        let (page, requests, task) = paired().await;
        drop(page);
        task.await.unwrap();
        assert!(requests.is_closed());
    }

    #[test]
    fn only_a_json_object_with_fields_gets_an_id() {
        assert_eq!(with_id(3, r#"{"a":1}"#).unwrap(), r#"{"id":3,"a":1}"#);
        for bad in ["", "{}", "[1]", "null", "disconnect"] {
            assert!(with_id(3, bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn socket_requires_exact_loopback_host_and_origin() {
        let host = "127.0.0.1:49152";
        let mut headers = HeaderMap::new();
        headers.insert("host", host.parse().unwrap());
        assert!(!allowed(&headers, host));
        for origin in [
            "null",
            "https://example.org",
            "http://127.0.0.1:49153",
            "http://localhost:49152",
        ] {
            headers.insert("origin", origin.parse().unwrap());
            assert!(!allowed(&headers, host));
        }
        headers.insert("origin", "http://127.0.0.1:49152".parse().unwrap());
        assert!(allowed(&headers, host));
        headers.insert("host", "example.org:49152".parse().unwrap());
        assert!(!allowed(&headers, host));
    }
}
