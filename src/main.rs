mod auth;
mod browser;
mod chatgpt_oauth;
mod db;
mod gui;
mod integration_oauth;
mod integrations;
mod internet;
mod local_access;
mod mcp;
mod provider_oauth;
mod routes;
mod screen_capture;
mod server;
mod skills;
mod terminal;
mod updater;

use axum::{
    body::Body,
    extract::State,
    http::{header, HeaderValue, StatusCode, Uri},
    middleware,
    response::{IntoResponse, Response},
    routing::{delete, get, post},
    Json, Router,
};
use rust_embed::RustEmbed;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashMap};
use std::sync::{Arc, Mutex};

#[derive(RustEmbed)]
#[folder = "ui/dist"]
struct Assets;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct Provider {
    pub id: String,
    pub name: String,
    pub base_url: String,
    #[serde(default)]
    pub api_key: String,
    #[serde(default)]
    pub models: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct Agent {
    pub id: String,
    pub name: String,
    pub provider_id: String,
    pub model: String,
    #[serde(default)]
    pub system_prompt: String,
    #[serde(default)]
    pub temperature: Option<f64>,
    #[serde(default)]
    pub color: String,
    #[serde(default = "default_agent_avatar_style")]
    pub avatar_style: String,
    #[serde(default)]
    pub show_reasoning: bool,
    #[serde(default)]
    pub disabled_skill_ids: Vec<String>,
    #[serde(default)]
    pub local_access_enabled: bool,
    /// Explicitly set only when this configured endpoint/model accepts images.
    #[serde(default)]
    pub supports_images: bool,
    #[serde(default = "default_megathread_desktop_control_enabled")]
    pub megathread_desktop_control_enabled: bool,
}

pub const MEGATHREAD_AGENT_ID: &str = "crewbot-megathread";

impl Agent {
    pub fn is_megathread(&self) -> bool {
        self.id == MEGATHREAD_AGENT_ID
    }
}

fn default_agent_avatar_style() -> String {
    "circle".to_string()
}

fn default_megathread_desktop_control_enabled() -> bool {
    true
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum McpApprovalMode {
    FullAccess,
    Manual,
    #[default]
    Balanced,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum LinkOpenMode {
    #[default]
    External,
    InApp,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct Skill {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub source: String,
    #[serde(default)]
    pub instructions: String,
    #[serde(default)]
    pub metadata: BTreeMap<String, String>,
    #[serde(default)]
    pub installed_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct Config {
    #[serde(default)]
    pub providers: Vec<Provider>,
    #[serde(default)]
    pub agents: Vec<Agent>,
    #[serde(default)]
    pub default_agent_id: Option<String>,
    #[serde(default)]
    pub temperature: Option<f64>,
    #[serde(default)]
    pub max_tokens: Option<i64>,
    #[serde(default)]
    pub system_prompt: Option<String>,
    #[serde(default)]
    pub workspace: Option<String>,
    #[serde(default = "memory_enabled_by_default")]
    pub memory_enabled: bool,
    #[serde(default = "enter_to_send_by_default")]
    pub enter_to_send: bool,
    #[serde(default)]
    pub github: integrations::GitHubIntegration,
    #[serde(default)]
    pub github_oauth: integrations::GitHubOAuth,
    #[serde(default)]
    pub notion: integrations::NotionIntegration,
    #[serde(default)]
    pub linear: integrations::LinearIntegration,
    #[serde(default)]
    pub slack: integrations::SlackIntegration,
    #[serde(default)]
    pub gitlab: integrations::GitLabIntegration,
    #[serde(default)]
    pub jira: integrations::JiraIntegration,
    #[serde(default)]
    pub asana: integrations::AsanaIntegration,
    #[serde(default)]
    pub todoist: integrations::TodoistIntegration,
    #[serde(default)]
    pub render: integrations::RenderIntegration,
    #[serde(default)]
    pub cloudflare: integrations::CloudflareIntegration,
    /// Service-issued OAuth credentials for hosted integration MCP servers.
    /// This is kept separate from manually supplied API tokens so the UI can
    /// distinguish the connection method and renew service-issued tokens.
    #[serde(default)]
    pub integration_oauth: BTreeMap<String, Value>,
    /// Additional OAuth accounts linked for the same integration. The first
    /// account remains in `integration_oauth` for backwards compatibility.
    #[serde(default)]
    pub integration_oauth_accounts:
        BTreeMap<String, BTreeMap<String, integration_oauth::IntegrationOAuthAccount>>,
    /// Provider-supplied account identity, kept separate from credentials.
    #[serde(default)]
    pub integration_profiles: BTreeMap<String, integrations::IntegrationProfile>,
    /// User-registered confidential clients for hosted MCP services that do
    /// not allow dynamic client registration (currently Asana and Slack).
    #[serde(default)]
    pub integration_oauth_clients: BTreeMap<String, integration_oauth::OAuthClientRegistration>,
    /// HTTPS Client ID Metadata Documents used by Vercel's OAuth flow.
    #[serde(default)]
    pub integration_oauth_client_metadata_urls: BTreeMap<String, String>,
    #[serde(default)]
    pub skills: Vec<Skill>,
    #[serde(default)]
    pub builtin_skill_overrides: BTreeMap<String, String>,
    #[serde(default)]
    pub mcp_approval_mode: McpApprovalMode,
    #[serde(default)]
    pub link_open_mode: LinkOpenMode,
}

fn memory_enabled_by_default() -> bool {
    true
}

fn enter_to_send_by_default() -> bool {
    true
}

pub fn config_path() -> std::path::PathBuf {
    db::config_dir().join("config.json")
}

pub fn megathread_config_path() -> std::path::PathBuf {
    db::config_dir().join("megathread.json")
}

fn read_config() -> Config {
    std::fs::read_to_string(config_path())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_else(|| Config {
            memory_enabled: true,
            enter_to_send: true,
            ..Config::default()
        })
}

pub fn load_config() -> Config {
    let mut config = read_config();
    config.agents.retain(|agent| !agent.is_megathread());
    config
}

pub fn save_megathread_agent(agent: &Agent) -> std::io::Result<()> {
    let dir = db::config_dir();
    std::fs::create_dir_all(&dir)?;
    let path = megathread_config_path();
    let tmp = dir.join(format!(".megathread.json.{}.tmp", std::process::id()));
    std::fs::write(
        &tmp,
        serde_json::to_vec_pretty(agent).expect("agent serializes"),
    )?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o600))?;
    }
    std::fs::rename(tmp, path)
}

fn load_desktop_config() -> anyhow::Result<(Config, Option<Agent>)> {
    let mut config = read_config();
    let legacy_agent = config
        .agents
        .iter()
        .find(|agent| agent.is_megathread())
        .cloned();
    let megathread_path = megathread_config_path();
    let mut megathread_agent = if megathread_path.exists() {
        Some(serde_json::from_slice::<Agent>(&std::fs::read(
            &megathread_path,
        )?)?)
    } else {
        legacy_agent.clone()
    };

    if let Some(agent) = megathread_agent.as_mut() {
        let mut persist_migration = false;
        if agent.id != MEGATHREAD_AGENT_ID || agent.name != "CrewBot Assistant" {
            persist_migration = true;
        }
        agent.id = MEGATHREAD_AGENT_ID.to_string();
        agent.name = "CrewBot Assistant".to_string();
        if agent
            .system_prompt
            .starts_with("You are Megathread, CrewBot's dedicated desktop-assistance Agent.")
        {
            agent.system_prompt = agent
                .system_prompt
                .replacen("You are Megathread", "You are CrewBot Assistant", 1)
                .replace("stop Megathread", "stop CrewBot Assistant");
            persist_migration = true;
        }
        if agent.color.trim().is_empty() {
            agent.color = "#218da8".to_string();
        }
        let canonical_avatar_style = match agent.avatar_style.as_str() {
            "circle" | "rounded-square" | "square" | "triangle" | "diamond" | "star"
            | "hexagon" | "octagon" | "capsule" => agent.avatar_style.as_str(),
            "skein" => "star",
            "cake" => "hexagon",
            "cone" => "triangle",
            "curious" => "diamond",
            "focused" => "octagon",
            "friendly" => "capsule",
            "calm" | "ball" | "megathread" | _ => "circle",
        };
        if agent.avatar_style != canonical_avatar_style {
            agent.avatar_style = canonical_avatar_style.to_string();
            persist_migration = true;
        }
        if !megathread_path.exists() || persist_migration {
            save_megathread_agent(agent)?;
        }
    }

    config.agents.retain(|agent| !agent.is_megathread());
    if config.default_agent_id.as_deref() == Some(MEGATHREAD_AGENT_ID) {
        config.default_agent_id = config.agents.first().map(|agent| agent.id.clone());
    }
    if legacy_agent.is_some() {
        save_config(&config)?;
    }
    Ok((config, megathread_agent))
}

pub fn save_config(cfg: &Config) -> std::io::Result<()> {
    let dir = db::config_dir();
    std::fs::create_dir_all(&dir)?;
    let path = config_path();
    let mut config = cfg.clone();
    config.agents.retain(|agent| !agent.is_megathread());
    std::fs::write(&path, serde_json::to_string_pretty(&config).unwrap())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

pub struct AppState {
    pub db: Mutex<rusqlite::Connection>,
    pub megathread_db: Mutex<rusqlite::Connection>,
    pub megathread_agent: Mutex<Option<Agent>>,
    pub client: reqwest::Client,
    pub auth_client: reqwest::Client,
    pub auth_cookie_store: Arc<reqwest_cookie_store::CookieStoreMutex>,
    pub config: Mutex<Config>,
    pub pending_mcp_approvals: Mutex<HashMap<String, PendingMcpApproval>>,
    pub pending_auth_handoffs: Mutex<HashMap<String, auth::ExternalOAuthHandoff>>,
    pub browser: Arc<browser::BrowserBridge>,
    pub pending_browser_handoffs: Mutex<HashMap<String, PendingBrowserHandoff>>,
    pub screen_capture: Arc<screen_capture::ScreenCaptureManager>,
    pub(crate) gui_runtime: Mutex<Option<gui::DesktopRuntime>>,
}

pub struct PendingMcpApproval {
    pub request: Value,
    pub decision: tokio::sync::oneshot::Sender<(bool, bool)>,
    pub task_scope_key: Option<String>,
    pub first_approval_received: bool,
}

pub struct PendingBrowserHandoff {
    pub request: Value,
    pub decision: tokio::sync::oneshot::Sender<browser::BrowserHandoffDecision>,
}

impl AppState {
    pub fn providers(&self) -> Vec<Provider> {
        let cfg = self.config.lock().unwrap();
        let env_key = db::env_var("CREWBOT_API_KEY").filter(|k| !k.trim().is_empty());
        let env_base = db::env_var("CREWBOT_BASE_URL")
            .map(|u| u.trim().trim_end_matches('/').to_string())
            .filter(|u| !u.is_empty());
        cfg.providers
            .iter()
            .map(|p| {
                let mut p = p.clone();
                if let Some(k) = env_key.as_ref() {
                    p.api_key = k.clone();
                }
                if let Some(b) = env_base.as_ref() {
                    p.base_url = b.clone();
                }
                p
            })
            .collect()
    }

    pub fn provider(&self, id: &str) -> Option<Provider> {
        self.providers().into_iter().find(|p| p.id == id)
    }

    pub fn agent(&self, id: &str) -> Option<Agent> {
        if id == MEGATHREAD_AGENT_ID {
            return self.megathread_agent.lock().unwrap().clone();
        }
        let cfg = self.config.lock().unwrap();
        cfg.agents.iter().find(|a| a.id == id).cloned()
    }

    pub fn agents(&self) -> Vec<Agent> {
        self.config
            .lock()
            .unwrap()
            .agents
            .iter()
            .filter(|agent| !agent.is_megathread())
            .cloned()
            .collect()
    }

    pub fn default_agent(&self) -> Option<Agent> {
        let cfg = self.config.lock().unwrap();
        cfg.default_agent_id
            .as_deref()
            .and_then(|id| {
                cfg.agents
                    .iter()
                    .find(|agent| agent.id == id && !agent.is_megathread())
            })
            .cloned()
            .or_else(|| {
                cfg.agents
                    .iter()
                    .find(|agent| !agent.is_megathread())
                    .cloned()
            })
    }
}

async fn static_handler(uri: Uri) -> Response {
    let is_megathread_pet_window = uri.query().is_some_and(|query| {
        query.split('&').any(|pair| {
            let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
            key == "crewbot-window" && value == "megathread-pet"
        })
    });
    let path = uri.path().trim_start_matches('/');
    let path = if path.is_empty() { "index.html" } else { path };
    if let Some(file) = Assets::get(path) {
        let mime = mime_guess::from_path(path).first_or_octet_stream();
        let mut response = (
            [(header::CONTENT_TYPE, mime.as_ref())],
            Body::from(file.data.into_owned()),
        )
            .into_response();
        if mime.essence_str() == "text/html" && is_megathread_pet_window {
            add_voice_isolation_headers(&mut response);
        } else if matches!(
            mime.essence_str(),
            "application/javascript" | "text/javascript" | "application/wasm"
        ) {
            add_voice_worker_headers(&mut response);
        }
        return response;
    }
    // SPA fallback
    match Assets::get("index.html") {
        Some(file) => {
            let mut response = (
                [(header::CONTENT_TYPE, "text/html")],
                Body::from(file.data.into_owned()),
            )
                .into_response();
            if is_megathread_pet_window {
                add_voice_isolation_headers(&mut response);
            }
            response
        }
        None => (
            StatusCode::NOT_FOUND,
            "UI assets missing. Build the frontend first (ui: npm run build).",
        )
            .into_response(),
    }
}

fn add_voice_isolation_headers(response: &mut Response) {
    response.headers_mut().insert(
        "cross-origin-opener-policy",
        HeaderValue::from_static("same-origin"),
    );
    response.headers_mut().insert(
        "cross-origin-embedder-policy",
        HeaderValue::from_static("require-corp"),
    );
}

fn add_voice_worker_headers(response: &mut Response) {
    response.headers_mut().insert(
        "cross-origin-embedder-policy",
        HeaderValue::from_static("require-corp"),
    );
}

fn main() -> anyhow::Result<()> {
    let args = std::env::args().skip(1).collect::<Vec<_>>();
    if args.len() == 1 && matches!(args[0].as_str(), "--version" | "-V" | "version") {
        println!(
            "CrewBot {} (build {})",
            env!("CARGO_PKG_VERSION"),
            env!("CREWBOT_BUILD_NUMBER")
        );
        return Ok(());
    }

    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()?;

    // MCP clients can launch CrewBot as a stdio server. Keep all protocol
    // output on stdout; normal app diagnostics are written only by the GUI mode.
    if args.first().is_some_and(|arg| arg == "mcp") {
        if args.len() > 2 || args.get(1).is_some_and(|transport| transport != "stdio") {
            anyhow::bail!("Usage: crewbot mcp [stdio]");
        }
        runtime.block_on(mcp::run_stdio())?;
        return Ok(());
    }

    if args
        .first()
        .is_some_and(|arg| matches!(arg.as_str(), "serve" | "server"))
    {
        if args.iter().any(|arg| arg == "--help" || arg == "-h") {
            println!(
                "Usage: crewbot serve [--host IP] [--port PORT] [--public-url URL]\n\n\
                 Starts CrewBot without opening a desktop window. Set CREWBOT_SERVER_TOKEN to a random value\n\
                 of at least 32 characters. Use HTTPS through a trusted reverse proxy for internet access.\n\n\
                 Environment: CREWBOT_SERVER_HOST, CREWBOT_SERVER_PORT, CREWBOT_SERVER_TOKEN,\n\
                 CREWBOT_SERVER_TOKEN_FILE, CREWBOT_SERVER_NAME, CREWBOT_PUBLIC_URL"
            );
            return Ok(());
        }
        let options = server::ServeOptions::parse(&args[1..])?;
        runtime.block_on(run_headless_server(options))?;
        return Ok(());
    }

    // WebKitGTK keeps SharedArrayBuffer disabled unless JavaScriptCore is
    // explicitly opted in. The option still observes cross-origin isolation,
    // so Megathread's COOP/COEP headers remain the security boundary. WebKit
    // child processes inherit this value when the desktop webview is created.
    #[cfg(target_os = "linux")]
    if std::env::var_os("JSC_useSharedArrayBuffer").is_none() {
        std::env::set_var("JSC_useSharedArrayBuffer", "true");
    }

    // Tauri owns the desktop event loop on the main thread. The Axum service
    // runs on Tokio workers and serves the React window, local website, and MCP.
    let result = match runtime.block_on(prepare_service(&runtime))? {
        DesktopService::Started { port, state } => {
            updater::start_background_check_on(runtime.handle());
            gui::run(port, state)
        }
        DesktopService::Focused { port } => {
            println!("Focused the existing CrewBot window at http://127.0.0.1:{port}.");
            Ok(())
        }
        DesktopService::Existing { port } => {
            eprintln!("CrewBot is already serving at http://127.0.0.1:{port}; opening a window on that service.");
            // A previous CrewBot build may still own the service after its main
            // window was closed. Give this launch a fresh native window while
            // reusing the existing backend and its persisted data.
            create_ephemeral_app_state().and_then(|state| gui::run(port, state))
        }
    };
    // Background dev servers and watchers are owned by CrewBot. Stop them before
    // the process exits so they do not outlive the window.
    if local_access::has_running_processes() {
        let _ = runtime.block_on(local_access::stop_all_processes());
    }
    result?;
    Ok(())
}

async fn run_headless_server(options: server::ServeOptions) -> anyhow::Result<()> {
    let address = std::net::SocketAddr::new(options.host, options.port);
    let listener = tokio::net::TcpListener::bind(address).await?;
    let port = listener.local_addr()?.port();
    std::env::set_var("CREWBOT_HEADLESS", "1");
    std::env::set_var("CREWBOT_SERVER_PORT", port.to_string());
    std::env::set_var("CREWBOT_SERVER_NAME", &options.name);
    if let Some(url) = options.public_url.as_ref() {
        std::env::set_var("CREWBOT_PUBLIC_URL", url.origin().ascii_serialization());
    }

    let state = create_app_state()?;
    let app = build_app(
        state.clone(),
        port,
        server::ServerAuth::with_token(options.token),
        options.public_url.as_ref(),
    );
    if let Some(url) = options.public_url.as_ref() {
        println!(
            "CrewBot headless server listening at {}",
            url.origin().ascii_serialization()
        );
    } else {
        println!("CrewBot headless server listening on {}", address);
    }
    println!("health: http://127.0.0.1:{port}/healthz");
    println!("data: {}", db::data_dir().display());
    if options.public_url.is_none() {
        eprintln!("Set CREWBOT_PUBLIC_URL to the URL users will open, especially when using a reverse proxy.");
    }

    axum::serve(listener, app).await?;
    Ok(())
}

pub(crate) fn create_app_state() -> anyhow::Result<Arc<AppState>> {
    let (config, megathread_agent) = load_desktop_config()?;
    let mut conn = db::open()?;
    let megathread_db = db::open_megathread()?;
    db::isolate_megathread_conversations(
        &mut conn,
        &db::data_dir().join("megathread.db"),
        MEGATHREAD_AGENT_ID,
    )?;
    let auth_cookie_store = auth::load_cookie_store()?;
    Ok(Arc::new(AppState {
        db: Mutex::new(conn),
        megathread_db: Mutex::new(megathread_db),
        megathread_agent: Mutex::new(megathread_agent),
        client: reqwest::Client::builder()
            .user_agent("crewbot/0.1")
            .build()?,
        auth_client: reqwest::Client::builder()
            .user_agent("crewbot/0.1")
            .cookie_provider(auth_cookie_store.clone())
            .build()?,
        auth_cookie_store,
        config: Mutex::new(config),
        pending_mcp_approvals: Mutex::new(HashMap::new()),
        pending_auth_handoffs: Mutex::new(HashMap::new()),
        browser: Default::default(),
        pending_browser_handoffs: Mutex::new(HashMap::new()),
        screen_capture: Arc::new(screen_capture::ScreenCaptureManager::default()),
        gui_runtime: Mutex::new(None),
    }))
}

pub(crate) fn create_ephemeral_app_state() -> anyhow::Result<Arc<AppState>> {
    // A second desktop window and stdio MCP only need configuration. Keep the
    // otherwise-required AppState fields isolated from the live chat database
    // and account cookies.
    let empty_cookie_store = Arc::new(reqwest_cookie_store::CookieStoreMutex::new(
        cookie_store::CookieStore::default(),
    ));
    Ok(Arc::new(AppState {
        db: Mutex::new(rusqlite::Connection::open_in_memory()?),
        megathread_db: Mutex::new(rusqlite::Connection::open_in_memory()?),
        megathread_agent: Mutex::new(None),
        client: reqwest::Client::builder()
            .user_agent("crewbot/0.1")
            .build()?,
        auth_client: reqwest::Client::builder()
            .user_agent("crewbot/0.1")
            .build()?,
        auth_cookie_store: empty_cookie_store,
        config: Mutex::new(load_config()),
        pending_mcp_approvals: Mutex::new(HashMap::new()),
        pending_auth_handoffs: Mutex::new(HashMap::new()),
        browser: Default::default(),
        pending_browser_handoffs: Mutex::new(HashMap::new()),
        screen_capture: Arc::new(screen_capture::ScreenCaptureManager::default()),
        gui_runtime: Mutex::new(None),
    }))
}

enum DesktopService {
    Started { port: u16, state: Arc<AppState> },
    Focused { port: u16 },
    Existing { port: u16 },
}

async fn prepare_service(runtime: &tokio::runtime::Runtime) -> anyhow::Result<DesktopService> {
    let preferred = db::env_var("CREWBOT_PORT")
        .and_then(|p| p.parse::<u16>().ok())
        .unwrap_or(8787);

    // Probe and reserve the port before initializing persistent app state.
    let probe_client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_millis(600))
        .build()?;
    if let Ok(response) = probe_client
        .get(format!("http://127.0.0.1:{preferred}/api/ping"))
        .send()
        .await
    {
        let body = response.text().await.unwrap_or_default();
        if body.trim() == "crewbot" {
            let is_desktop_service = probe_client
                .get(format!("http://127.0.0.1:{preferred}/api/app-info"))
                .send()
                .await
                .is_ok_and(|response| response.status().is_success());
            if !is_desktop_service {
                anyhow::bail!("A CrewBot server is already using port {preferred}; stop that server before opening the desktop app.");
            }

            if let Ok(response) = probe_client
                .post(format!("http://127.0.0.1:{preferred}/api/app/focus"))
                .send()
                .await
            {
                let focused = response.status().is_success()
                    && response.text().await.unwrap_or_default().trim() == "focused";
                if focused {
                    return Ok(DesktopService::Focused { port: preferred });
                }
            }

            return Ok(DesktopService::Existing { port: preferred });
        }
    }
    let listener = match tokio::net::TcpListener::bind(("127.0.0.1", preferred)).await {
        Ok(listener) => listener,
        Err(error) if error.kind() == std::io::ErrorKind::AddrInUse => {
            anyhow::bail!("CrewBot port {preferred} is already in use by another process; close that process and relaunch CrewBot.");
        }
        Err(error) => return Err(error.into()),
    };

    let state = create_app_state()?;
    let app = build_app(
        state.clone(),
        preferred,
        server::ServerAuth::default(),
        None,
    );

    // Expose this loopback-only address to local browsers and the app window.
    let url = format!("http://127.0.0.1:{preferred}");
    println!("crewbot listening on {url}");
    println!("data: {}", db::data_dir().display());

    runtime.spawn(async move {
        if let Err(error) = axum::serve(listener, app).await {
            eprintln!("CrewBot server error: {error}");
        }
    });
    Ok(DesktopService::Started {
        port: preferred,
        state,
    })
}

async fn focus_desktop_window(State(state): State<Arc<AppState>>) -> Response {
    let runtime = state.gui_runtime.lock().unwrap().clone();
    let Some(runtime) = runtime else {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            "CrewBot's desktop window is not ready.",
        )
            .into_response();
    };

    match gui::focus_existing_main_window(runtime).await {
        Ok(()) => "focused".into_response(),
        Err(error) => (StatusCode::INTERNAL_SERVER_ERROR, error).into_response(),
    }
}

fn build_app(
    state: Arc<AppState>,
    port: u16,
    server_auth: server::ServerAuth,
    public_url: Option<&reqwest::Url>,
) -> Router {
    let mcp_state = state.clone();
    let mcp_service = rmcp::transport::StreamableHttpService::new(
        move || Ok(mcp::CrewBotMcpServer::new(mcp_state.clone(), false)),
        std::sync::Arc::new(
            rmcp::transport::streamable_http_server::session::local::LocalSessionManager::default(),
        ),
        mcp::http_config(port, public_url),
    );

    Router::new()
        .route_service("/mcp", mcp_service)
        .route("/healthz", get(|| async { "ok" }))
        .route("/api/ping", get(|| async { "crewbot" }))
        .route("/api/app/focus", post(focus_desktop_window))
        .route("/api/app-info", get(routes::app_info))
        .route(
            "/api/app/update",
            get(updater::get_status).post(updater::check_now),
        )
        .route("/api/app/update/restart", post(updater::restart_now))
        .route("/api/local-access/terminal", get(terminal::websocket))
        .route("/api/state", get(routes::state))
        .route("/api/settings", post(routes::save_settings))
        .route(
            "/api/memories",
            get(routes::list_memories)
                .put(routes::update_memory)
                .delete(routes::delete_memory),
        )
        .route("/api/mcp/approvals", get(routes::list_mcp_approvals))
        .route("/api/mcp/approvals/{id}", post(routes::decide_mcp_approval))
        .route("/api/skills", get(skills::list).post(skills::install))
        .route(
            "/api/skills/{id}",
            axum::routing::patch(skills::update_builtin).delete(skills::remove),
        )
        .route(
            "/api/providers",
            get(routes::list_providers).post(routes::create_provider),
        )
        .route("/api/providers/probe", post(routes::probe_models))
        .route(
            "/api/providers/chatgpt/status",
            get(|| async { Json(chatgpt_oauth::account_status()) }),
        )
        .route("/api/providers/chatgpt/usage", get(chatgpt_oauth::usage))
        .route("/api/providers/chatgpt/oauth", post(chatgpt_oauth::start))
        .route(
            "/api/providers/chatgpt/oauth/{id}",
            get(chatgpt_oauth::status).delete(chatgpt_oauth::cancel),
        )
        .route("/api/providers/chatgpt", delete(chatgpt_oauth::disconnect))
        .route("/auth/callback", get(chatgpt_oauth::callback))
        .route("/api/providers/oauth", post(provider_oauth::start))
        .route(
            "/api/providers/oauth/{id}",
            get(provider_oauth::status).delete(provider_oauth::cancel),
        )
        .route("/api/providers/callback", get(provider_oauth::callback))
        .route(
            "/api/providers/{id}",
            axum::routing::patch(routes::update_provider).delete(routes::delete_provider),
        )
        .route("/api/providers/{id}/models", post(routes::provider_models))
        .route(
            "/api/agents",
            get(routes::list_agents).post(routes::create_agent),
        )
        .route("/api/megathread", post(routes::ensure_megathread_agent))
        .route("/api/megathread/history", get(routes::megathread_history))
        .route("/api/megathread/chat", post(routes::megathread_chat))
        .route(
            "/api/screen-capture/capabilities",
            get(routes::screen_capture_capabilities),
        )
        .route(
            "/api/screen-capture/targets",
            get(routes::screen_capture_targets),
        )
        .route(
            "/api/screen-capture/sessions",
            post(routes::start_screen_capture_session),
        )
        .route(
            "/api/screen-capture/sessions/{id}",
            get(routes::get_screen_capture_session).delete(routes::stop_screen_capture_session),
        )
        .route(
            "/api/agents/{id}",
            axum::routing::patch(routes::update_agent).delete(routes::delete_agent),
        )
        .route(
            "/api/conversations",
            get(routes::list_conversations).post(routes::create_conversation),
        )
        .route(
            "/api/conversations/{id}",
            get(routes::get_conversation)
                .patch(routes::update_conversation)
                .delete(routes::delete_conversation),
        )
        .route(
            "/api/conversations/{id}/attachments",
            get(routes::list_conversation_attachments),
        )
        .route(
            "/api/conversations/{id}/attachments/{attachment_id}",
            get(routes::download_conversation_attachment),
        )
        .route(
            "/api/conversations/{id}/clear",
            post(routes::clear_agent_conversation),
        )
        .route("/api/chat", post(routes::chat))
        .route("/api/team-chat", post(routes::team_chat))
        .route("/api/browser/state", get(browser::state))
        .route("/api/browser/open", post(browser::open))
        .route("/api/browser/navigate", post(browser::navigate))
        .route("/api/browser/layout", post(browser::layout))
        .route("/api/browser/history", post(browser::history))
        .route("/api/browser/close", post(browser::close))
        .route("/api/browser/open-external", post(browser::open_external))
        .route("/api/browser/preview", get(browser::preview))
        .route("/api/browser/handoffs", get(routes::list_browser_handoffs))
        .route(
            "/api/browser/handoffs/{id}",
            post(routes::decide_browser_handoff),
        )
        .route(
            "/api/local-access/processes",
            get(local_access::api_list_processes).post(local_access::api_start_process),
        )
        .route(
            "/api/local-access/processes/stop-all",
            post(local_access::api_stop_all_processes),
        )
        .route(
            "/api/local-access/processes/{id}",
            get(local_access::api_process_output),
        )
        .route(
            "/api/local-access/processes/{id}/input",
            post(local_access::api_process_input),
        )
        .route(
            "/api/local-access/processes/{id}/stop",
            post(local_access::api_stop_process),
        )
        .route("/api/account/cloud", get(auth::cloud_status))
        .route("/api/account/cloud/sync", post(auth::cloud_sync))
        .route("/api/server/info", get(auth::server_info))
        .route("/api/auth/session", get(auth::session))
        .route("/api/auth/token", get(auth::data_api_token))
        .route("/api/auth/profile", post(auth::update_profile))
        .route(
            "/api/auth/google/start",
            post(auth::start_external_google_oauth),
        )
        .route(
            "/api/auth/google/link",
            post(auth::start_external_google_link),
        )
        .route(
            "/api/auth/google/handoff",
            post(auth::begin_external_oauth_handoff),
        )
        .route(
            "/api/auth/google/handoff/complete",
            post(auth::complete_external_oauth_handoff),
        )
        .route(
            "/api/auth/google/handoff/{state}",
            get(auth::poll_external_oauth_handoff).delete(auth::cancel_external_oauth_handoff),
        )
        .route("/api/auth/sign-in", post(auth::sign_in))
        .route("/api/auth/sign-up", post(auth::sign_up))
        .route("/api/auth/sign-out", post(auth::sign_out))
        .route(
            "/api/integrations/github",
            get(integrations::github_status)
                .post(integrations::github_connect)
                .delete(integrations::github_disconnect),
        )
        .route(
            "/api/integrations/github/oauth",
            get(integrations::github_oauth_start).post(integrations::github_oauth_exchange),
        )
        .route(
            "/api/integrations/github/device",
            get(integrations::github_device_start).post(integrations::github_device_poll),
        )
        .route(
            "/api/integrations/github/repos",
            get(integrations::github_repositories),
        )
        .route(
            "/api/integrations/notion",
            get(integrations::notion_status)
                .post(integrations::notion_connect)
                .delete(integrations::notion_disconnect),
        )
        .route(
            "/api/integrations/notion/search",
            post(integrations::notion_search),
        )
        .route(
            "/api/integrations/linear",
            get(integrations::linear_status)
                .post(integrations::linear_connect)
                .delete(integrations::linear_disconnect),
        )
        .route(
            "/api/integrations/linear/search",
            post(integrations::linear_search),
        )
        .route(
            "/api/integrations/slack",
            get(integrations::slack_status)
                .post(integrations::slack_connect)
                .delete(integrations::slack_disconnect),
        )
        .route(
            "/api/integrations/slack/search",
            post(integrations::slack_search),
        )
        .route(
            "/api/integrations/gitlab",
            get(integrations::gitlab_status)
                .post(integrations::gitlab_connect)
                .delete(integrations::gitlab_disconnect),
        )
        .route(
            "/api/integrations/gitlab/search",
            post(integrations::gitlab_search),
        )
        .route(
            "/api/integrations/jira",
            get(integrations::jira_status)
                .post(integrations::jira_connect)
                .delete(integrations::jira_disconnect),
        )
        .route(
            "/api/integrations/jira/search",
            post(integrations::jira_search),
        )
        .route(
            "/api/integrations/asana",
            get(integrations::asana_status)
                .post(integrations::asana_connect)
                .delete(integrations::asana_disconnect),
        )
        .route(
            "/api/integrations/asana/search",
            post(integrations::asana_search),
        )
        .route(
            "/api/integrations/todoist",
            get(integrations::todoist_status)
                .post(integrations::todoist_connect)
                .delete(integrations::todoist_disconnect),
        )
        .route(
            "/api/integrations/todoist/search",
            post(integrations::todoist_search),
        )
        .route(
            "/api/integrations/render",
            get(integrations::render_status)
                .post(integrations::render_connect)
                .delete(integrations::render_disconnect),
        )
        .route(
            "/api/integrations/cloudflare",
            get(integrations::cloudflare_status)
                .post(integrations::cloudflare_connect)
                .delete(integrations::cloudflare_disconnect),
        )
        .route(
            "/api/integrations/vercel",
            get(integrations::vercel_status).delete(integrations::vercel_disconnect),
        )
        .route(
            "/api/integrations/{service}",
            get(integrations::remote_mcp_status).delete(integrations::remote_mcp_disconnect),
        )
        .route("/api/integrations/oauth", post(integration_oauth::start))
        .route(
            "/api/integrations/oauth/config/{service}",
            get(integration_oauth::client_config).post(integration_oauth::save_client_config),
        )
        .route(
            "/api/integrations/oauth/callback",
            get(integration_oauth::callback),
        )
        .route(
            "/api/integrations/oauth/accounts/{service}",
            get(integration_oauth::accounts),
        )
        .route(
            "/api/integrations/oauth/accounts/{service}/{account_id}",
            delete(integration_oauth::disconnect_account),
        )
        .route(
            "/api/integrations/oauth/{id}",
            get(integration_oauth::status).delete(integration_oauth::cancel),
        )
        .route("/api/fs/list", get(routes::fs_list))
        .route("/api/fs/read", get(routes::fs_read))
        .route("/api/fs/home", get(routes::fs_home))
        .route("/api/export/{id}", get(routes::export_markdown))
        .route(
            "/api/conversations/{id}/messages/{mid}",
            delete(routes::delete_message),
        )
        .fallback(static_handler)
        .with_state(state)
        .layer(middleware::from_fn_with_state(
            server_auth,
            server::require_auth,
        ))
}
