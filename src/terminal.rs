//! Full interactive terminal sessions for the CrewBot desktop workspace.
//!
//! The existing process manager remains a separate feature and keeps its
//! bounded logs. This module provides a real pseudo-terminal for interactive
//! shells, terminal editors, and programs that need terminal resizing.

use axum::{
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        Query, State,
    },
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};
use portable_pty::{native_pty_system, CommandBuilder, MasterPty, PtySize};
use serde::Deserialize;
use std::{
    io::{Read, Write},
    path::{Path, PathBuf},
    thread,
};

#[derive(Deserialize)]
pub struct TerminalQuery {
    cwd: Option<String>,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum ClientMessage {
    Input { data: String },
    Resize { cols: u16, rows: u16 },
}

pub async fn websocket(
    State(state): State<std::sync::Arc<crate::AppState>>,
    Query(query): Query<TerminalQuery>,
    headers: HeaderMap,
    ws: WebSocketUpgrade,
) -> Response {
    if !same_desktop_origin(&headers) {
        return (
            StatusCode::FORBIDDEN,
            "The terminal only accepts CrewBot desktop connections.",
        )
            .into_response();
    }
    if crate::server::is_headless() || state.gui_runtime.lock().unwrap().is_none() {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            "The interactive terminal is available only in CrewBot's desktop window.",
        )
            .into_response();
    }
    ws.max_message_size(128 * 1024)
        .on_upgrade(move |socket| run_session(socket, query.cwd))
}

fn same_desktop_origin(headers: &HeaderMap) -> bool {
    let Some(origin) = headers.get("origin").and_then(|value| value.to_str().ok()) else {
        return false;
    };
    let Some(host) = headers.get("host").and_then(|value| value.to_str().ok()) else {
        return false;
    };
    let Ok(origin) = reqwest::Url::parse(origin) else {
        return false;
    };
    let Ok(local) = reqwest::Url::parse(&format!("http://{host}")) else {
        return false;
    };
    origin.scheme() == "http"
        && origin.host_str() == Some("127.0.0.1")
        && local.host_str() == Some("127.0.0.1")
        && origin.port_or_known_default() == local.port_or_known_default()
        && origin.path() == "/"
        && origin.query().is_none()
        && origin.fragment().is_none()
}

async fn run_session(mut socket: WebSocket, requested_cwd: Option<String>) {
    let cwd = working_directory(requested_cwd.as_deref());
    let shell = std::env::var_os("SHELL").unwrap_or_else(|| {
        if cfg!(windows) {
            "powershell.exe".into()
        } else {
            "/bin/sh".into()
        }
    });
    let pty = native_pty_system();
    let pair = match pty.openpty(PtySize {
        rows: 32,
        cols: 112,
        pixel_width: 0,
        pixel_height: 0,
    }) {
        Ok(pair) => pair,
        Err(error) => {
            let _ = socket
                .send(Message::Text(
                    format!("CrewBot could not start a terminal: {error}\r\n").into(),
                ))
                .await;
            return;
        }
    };

    let mut command = CommandBuilder::new(shell);
    if cfg!(windows) {
        command.args(["-NoLogo", "-NoExit"]);
    } else {
        command.arg("-i");
    }
    command.cwd(&cwd);
    command.env("TERM", "xterm-256color");
    command.env("COLORTERM", "truecolor");

    let mut child = match pair.slave.spawn_command(command) {
        Ok(child) => child,
        Err(error) => {
            let _ = socket
                .send(Message::Text(
                    format!("CrewBot could not start the shell: {error}\r\n").into(),
                ))
                .await;
            return;
        }
    };
    drop(pair.slave);

    let mut reader = match pair.master.try_clone_reader() {
        Ok(reader) => reader,
        Err(error) => {
            let _ = child.kill();
            let _ = socket
                .send(Message::Text(
                    format!("CrewBot could not read terminal output: {error}\r\n").into(),
                ))
                .await;
            return;
        }
    };
    let mut writer = match pair.master.take_writer() {
        Ok(writer) => writer,
        Err(error) => {
            let _ = child.kill();
            let _ = socket
                .send(Message::Text(
                    format!("CrewBot could not write to the terminal: {error}\r\n").into(),
                ))
                .await;
            return;
        }
    };

    let (output_tx, mut output_rx) = tokio::sync::mpsc::channel::<Vec<u8>>(32);
    let reader_thread = thread::Builder::new()
        .name("crewbot-terminal-reader".to_string())
        .spawn(move || {
            let mut buffer = [0_u8; 4096];
            loop {
                match reader.read(&mut buffer) {
                    Ok(0) | Err(_) => break,
                    Ok(length) => {
                        if output_tx.blocking_send(buffer[..length].to_vec()).is_err() {
                            break;
                        }
                    }
                }
            }
        });
    if reader_thread.is_err() {
        let _ = child.kill();
        let _ = socket
            .send(Message::Text(
                "CrewBot could not start the terminal output reader.\r\n".into(),
            ))
            .await;
        return;
    }

    let master: Box<dyn MasterPty + Send> = pair.master;
    while let Some(result) = tokio::select! {
        output = output_rx.recv() => {
            match output {
                Some(bytes) => Some(socket.send(Message::Binary(bytes.into())).await),
                None => None,
            }
        }
        incoming = socket.recv() => {
            match incoming {
                Some(Ok(Message::Text(text))) => {
                    handle_client_message(text.as_str(), &mut writer, master.as_ref());
                    Some(Ok(()))
                }
                Some(Ok(Message::Binary(bytes))) => {
                    let _ = writer.write_all(&bytes);
                    let _ = writer.flush();
                    Some(Ok(()))
                }
                Some(Ok(Message::Ping(bytes))) => Some(socket.send(Message::Pong(bytes)).await),
                Some(Ok(Message::Pong(_))) => Some(Ok(())),
                Some(Ok(Message::Close(_))) | None => None,
                Some(Err(_)) => None,
            }
        }
    } {
        if result.is_err() {
            break;
        }
    }

    let _ = child.kill();
}

fn handle_client_message(
    raw: &str,
    writer: &mut (dyn std::io::Write + Send),
    master: &dyn MasterPty,
) {
    let Ok(message) = serde_json::from_str::<ClientMessage>(raw) else {
        return;
    };
    match message {
        ClientMessage::Input { data } if data.len() <= 64 * 1024 => {
            let _ = writer.write_all(data.as_bytes());
            let _ = writer.flush();
        }
        ClientMessage::Resize { cols, rows } => {
            let size = PtySize {
                cols: cols.clamp(20, 500),
                rows: rows.clamp(5, 200),
                pixel_width: 0,
                pixel_height: 0,
            };
            let _ = master.resize(size);
        }
        ClientMessage::Input { .. } => {}
    }
}

fn working_directory(requested: Option<&str>) -> PathBuf {
    let home = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."));
    let candidate = requested
        .map(str::trim)
        .filter(|path| !path.is_empty())
        .map(|path| {
            if path == "~" {
                home.clone()
            } else if let Some(rest) = path.strip_prefix("~/") {
                home.join(rest)
            } else {
                PathBuf::from(path)
            }
        })
        .unwrap_or_else(|| home.clone());
    canonical_directory(&candidate).unwrap_or_else(|| canonical_directory(&home).unwrap_or(home))
}

fn canonical_directory(path: &Path) -> Option<PathBuf> {
    let canonical = std::fs::canonicalize(path).ok()?;
    canonical.is_dir().then_some(canonical)
}
