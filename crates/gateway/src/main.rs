use axum::{
    Json, Router,
    http::{HeaderValue, header},
    routing::get,
};
use std::{env, io, net::SocketAddr, path::PathBuf};
use tokio::net::TcpListener;
use tower_http::{
    services::{ServeDir, ServeFile},
    set_header::SetResponseHeaderLayer,
};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let address: SocketAddr = env::var("BRIDGE_BIND")
        .unwrap_or_else(|_| "127.0.0.1:8787".into())
        .parse()?;
    let web_root = PathBuf::from(env::var_os("WEB_ROOT").unwrap_or_else(|| "app/dist".into()));
    if !web_root.join("index.html").is_file() {
        return Err(io::Error::new(
            io::ErrorKind::NotFound,
            format!(
                "{} needs a built index.html (run npm run build in app)",
                web_root.display()
            ),
        )
        .into());
    }

    let api = Router::new()
        .route("/health", get(|| async { "ok" }))
        .route("/snapshot", get(|| async { Json(bridge_core::snapshot()) }))
        .layer(SetResponseHeaderLayer::overriding(
            header::CACHE_CONTROL,
            HeaderValue::from_static("no-store"),
        ));
    // The same shell serves the My documents page; the app picks the page from the path.
    let shell = ServeFile::new(web_root.join("index.html"));
    let app = Router::new()
        .nest("/api", api)
        .route_service("/documents", shell.clone())
        .route_service("/documents/", shell)
        .route(
            "/api/{*path}",
            get(|| async { axum::http::StatusCode::NOT_FOUND }),
        )
        .fallback_service(ServeDir::new(web_root))
        .layer(SetResponseHeaderLayer::if_not_present(
            header::CONTENT_SECURITY_POLICY,
            HeaderValue::from_static(
                "default-src 'self'; connect-src 'self' https://en.wikipedia.org https://upload.wikimedia.org https://api.github.com https://www.youtube.com https://i.ytimg.com https://vimeo.com https://i.vimeocdn.com; img-src 'self' blob: data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
            ),
        ));

    let listener = TcpListener::bind(address).await?;
    println!(
        "Vic Jam gateway listening on http://{}",
        listener.local_addr()?
    );
    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown())
        .await?;
    Ok(())
}

async fn shutdown() {
    #[cfg(unix)]
    {
        if let Ok(mut terminate) =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            tokio::select! { _ = tokio::signal::ctrl_c() => {}, _ = terminate.recv() => {} }
            return;
        }
    }
    let _ = tokio::signal::ctrl_c().await;
}
