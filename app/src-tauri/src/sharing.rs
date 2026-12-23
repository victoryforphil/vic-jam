use axum::{
    Router,
    extract::ws::{Message, WebSocket, WebSocketUpgrade},
    http::{HeaderMap, StatusCode},
    response::{Html, IntoResponse},
    routing::get,
};
use std::{
    process::{Command, Stdio},
    sync::Mutex,
    time::Duration,
};
use tokio::{
    net::TcpListener,
    sync::{mpsc, oneshot},
    time::timeout,
};

pub(crate) const MAIN: &str = "https://jam.victoryfor.dev";
const EXPIRED: &str = "Sharing disconnected. Sign in again.";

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

async fn relay(mut socket: WebSocket, mut requests: mpsc::Receiver<Request>) {
    if socket
        .send(Message::Text("connected".into()))
        .await
        .is_err()
    {
        return;
    }
    loop {
        let request = tokio::select! {
            _ = socket.recv() => return,
            request = requests.recv() => match request { Some(r) => r, None => return },
        };
        if socket
            .send(Message::Text(request.body.into()))
            .await
            .is_err()
        {
            return;
        }
        let Ok(Some(Ok(Message::Text(body)))) =
            timeout(Duration::from_secs(20), socket.recv()).await
        else {
            return;
        };
        if request.reply.send(body.to_string()).is_err() {
            return;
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
            ws.max_message_size(2 * 1024 * 1024).on_upgrade(async move |socket| { let _ = send.try_send(socket); })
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
    let (requests, receiver) = mpsc::channel(1);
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
    {
        let guard = state.0.lock().unwrap();
        let connection = guard.as_ref().filter(|c| c.connected).ok_or(EXPIRED)?;
        connection
            .requests
            .try_send(Request { body, reply })
            .map_err(|_| EXPIRED)?;
    }
    result.await.map_err(|_| EXPIRED)
}

#[tauri::command]
pub fn stop_sharing(state: tauri::State<'_, Session>) {
    *state.0.lock().unwrap() = None;
}

#[cfg(test)]
mod tests {
    use super::*;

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
