//! The in-app browser tab.
//!
//! CrewBot hosts the browser as a child webview of its main window. The React
//! interface owns the surrounding tab, toolbar, and approval cards; this
//! module owns the native webview and the tools a Agent may call. The child
//! webview has no Tauri command permissions, so page content cannot reach
//! CrewBot's local API even if a page tries to invoke it.

use crate::gui::{is_allowed_external_url, launch_system_browser};
use axum::{extract::State, http::StatusCode, Json};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::net::IpAddr;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{Emitter, LogicalPosition, LogicalSize, Manager, WebviewBuilder, WebviewUrl};

pub const BROWSER_SKILL_ID: &str = "browser-control";
pub const BROWSER_STATE_EVENT: &str = "crewbot-browser-state";
pub const BROWSER_ACTIVATE_EVENT: &str = "crewbot-browser-activate";
pub const BROWSER_WEBVIEW_LABEL: &str = "crewbot-browser";
pub const BROWSER_HANDOFF_TIMEOUT_SECS: u64 = 60;

pub const OPEN_TOOL: &str = "crewbot_browser_open";
pub const SYSTEM_OPEN_TOOL: &str = "crewbot_system_browser_open";
pub const NAVIGATE_TOOL: &str = "crewbot_browser_navigate";
pub const SNAPSHOT_TOOL: &str = "crewbot_browser_snapshot";
pub const CLICK_TOOL: &str = "crewbot_browser_click";
pub const TYPE_TOOL: &str = "crewbot_browser_type";
pub const SCROLL_TOOL: &str = "crewbot_browser_scroll";
pub const HISTORY_TOOL: &str = "crewbot_browser_history";
pub const REQUEST_USER_TOOL: &str = "crewbot_browser_request_user";
pub const CLOSE_TOOL: &str = "crewbot_browser_close";

const MAIN_WINDOW_LABEL: &str = "main";
const MAX_URL_CHARS: usize = 2_048;
const EVAL_TIMEOUT: Duration = Duration::from_secs(12);

#[derive(Debug, Clone, Serialize, Default)]
pub struct BrowserTabState {
    pub open: bool,
    pub url: String,
    pub title: String,
    pub loading: bool,
    pub error: String,
    #[serde(default)]
    pub local_preview: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct BrowserPreview {
    pub url: String,
    pub title: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub text: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct BrowserHandoffDecision {
    pub action: String,
    #[serde(default)]
    pub note: String,
}

#[derive(Default)]
pub struct BrowserBridge {
    app: Mutex<Option<tauri::AppHandle>>,
    state: Mutex<BrowserTabState>,
    creating: Mutex<()>,
}

impl BrowserBridge {
    pub fn attach(&self, app: tauri::AppHandle) {
        *self.app.lock().unwrap() = Some(app);
    }

    fn app_handle(&self) -> Option<tauri::AppHandle> {
        self.app.lock().unwrap().clone()
    }

    pub fn is_available(&self) -> bool {
        self.app_handle().is_some()
    }

    pub fn tab_state(&self) -> BrowserTabState {
        self.state.lock().unwrap().clone()
    }

    fn update_state(&self, apply: impl FnOnce(&mut BrowserTabState)) {
        let snapshot = {
            let mut state = self.state.lock().unwrap();
            apply(&mut state);
            state.clone()
        };
        if let Some(app) = self.app_handle() {
            let _ = app.emit_to(MAIN_WINDOW_LABEL, BROWSER_STATE_EVENT, snapshot);
        }
    }

    pub fn activate_tab(&self) {
        if let Some(app) = self.app_handle() {
            let _ = app.emit_to(MAIN_WINDOW_LABEL, BROWSER_ACTIVATE_EVENT, ());
        }
    }

    pub fn open(
        self: &Arc<Self>,
        raw_url: &str,
        activate: bool,
    ) -> Result<BrowserTabState, String> {
        let app = self.app_handle().ok_or_else(|| {
            "The in-app browser is available only in CrewBot's desktop window.".to_string()
        })?;
        let url = normalize_browser_url(raw_url)?;
        if is_allowed_external_url(url.as_str()) {
            launch_system_browser(url.as_str())?;
            return Err(
                "This is a CrewBot sign-in page, so CrewBot opened it in your default browser. Finish there, then return to CrewBot."
                    .to_string(),
            );
        }

        let window = app
            .get_window(MAIN_WINDOW_LABEL)
            .ok_or_else(|| "CrewBot's main window is not available.".to_string())?;
        let existing = app.get_webview(BROWSER_WEBVIEW_LABEL);
        if let Some(webview) = existing {
            if webview.navigate(url.clone()).is_err() {
                // A just-closed child webview can still be registered for a
                // moment. Wait for it to leave the manager, then recreate it.
                std::thread::sleep(Duration::from_millis(140));
                if let Err(error) = webview.navigate(url.clone()) {
                    return Err(format!("CrewBot could not open that page: {error}"));
                }
            }
        } else {
            self.create_webview(&app, &window, url.clone())?;
        }

        let title = url
            .host_str()
            .map(|host| host.trim_start_matches("www.").to_string())
            .unwrap_or_else(|| "Browser".to_string());
        self.update_state(|state| {
            state.open = true;
            state.url = url.to_string();
            state.title = title;
            state.loading = true;
            state.error.clear();
            state.local_preview = is_loopback_url(&url);
        });
        if activate {
            self.activate_tab();
        }
        Ok(self.tab_state())
    }

    fn create_webview(
        self: &Arc<Self>,
        app: &tauri::AppHandle,
        window: &tauri::Window,
        url: tauri::Url,
    ) -> Result<(), String> {
        let _guard = self.creating.lock().unwrap();
        if app.get_webview(BROWSER_WEBVIEW_LABEL).is_some() {
            return Ok(());
        }

        let data_dir = crate::db::data_dir().join("browser-profile");
        std::fs::create_dir_all(&data_dir)
            .map_err(|error| format!("CrewBot could not create the browser profile: {error}"))?;

        let mut attempts = 0;
        loop {
            let navigation_bridge = self.clone();
            let title_bridge = self.clone();
            let load_bridge = self.clone();
            let new_window_bridge = self.clone();
            let builder =
                WebviewBuilder::new(BROWSER_WEBVIEW_LABEL, WebviewUrl::External(url.clone()))
                    .data_directory(data_dir.clone())
                    .on_navigation(move |url| {
                        if is_allowed_external_url(url.as_str()) {
                            let _ = launch_system_browser(url.as_str());
                            return false;
                        }
                        if !is_browser_web_url(url) {
                            if url.scheme() == "mailto" {
                                let _ = launch_system_browser(url.as_str());
                            }
                            return false;
                        }
                        navigation_bridge.update_state(|state| {
                            state.url = url.to_string();
                            state.loading = true;
                            state.error.clear();
                            state.local_preview = is_loopback_url(url);
                        });
                        true
                    })
                    .on_document_title_changed(move |_webview, title| {
                        let title = title.trim().to_string();
                        if title.is_empty() {
                            return;
                        }
                        title_bridge.update_state(|state| state.title = title);
                    })
                    .on_page_load(move |_webview, payload| {
                        let url = payload.url().to_string();
                        match payload.event() {
                            tauri::webview::PageLoadEvent::Started => {
                                load_bridge.update_state(|state| {
                                    state.url = url;
                                    state.loading = true;
                                });
                            }
                            tauri::webview::PageLoadEvent::Finished => {
                                load_bridge.update_state(|state| {
                                    state.url = url;
                                    state.loading = false;
                                });
                            }
                        }
                    })
                    .on_new_window(move |url, _features| {
                        if is_allowed_external_url(url.as_str()) {
                            let _ = launch_system_browser(url.as_str());
                        } else if is_browser_web_url(&url) {
                            if let Some(app) = new_window_bridge.app_handle() {
                                if let Some(webview) = app.get_webview(BROWSER_WEBVIEW_LABEL) {
                                    if webview.navigate(url).is_ok() {
                                        let _ = webview.set_focus();
                                    }
                                }
                            }
                        }
                        tauri::webview::NewWindowResponse::Deny
                    });

            match window.add_child(
                builder,
                LogicalPosition::new(0.0, 0.0),
                LogicalSize::new(1.0, 1.0),
            ) {
                Ok(webview) => {
                    let _ = webview.hide();
                    return Ok(());
                }
                Err(error) if attempts < 3 => {
                    attempts += 1;
                    eprintln!("CrewBot: retrying browser webview creation: {error}");
                    std::thread::sleep(Duration::from_millis(150));
                    if let Some(webview) = app.get_webview(BROWSER_WEBVIEW_LABEL) {
                        let _ = webview.hide();
                        return Ok(());
                    }
                }
                Err(error) => {
                    return Err(format!("CrewBot could not create the browser tab: {error}"));
                }
            }
        }
    }

    pub fn set_bounds(
        &self,
        x: f64,
        y: f64,
        width: f64,
        height: f64,
        focus: bool,
    ) -> Result<(), String> {
        let app = self
            .app_handle()
            .ok_or_else(|| "The in-app browser is not available.".to_string())?;
        let webview = app
            .get_webview(BROWSER_WEBVIEW_LABEL)
            .ok_or_else(|| "The browser tab is not open.".to_string())?;
        let width = width.max(1.0);
        let height = height.max(1.0);
        webview
            .set_position(LogicalPosition::new(x, y))
            .map_err(|error| error.to_string())?;
        webview
            .set_size(LogicalSize::new(width, height))
            .map_err(|error| error.to_string())?;
        webview.show().map_err(|error| error.to_string())?;
        if focus {
            let _ = webview.set_focus();
        }
        Ok(())
    }

    pub fn hide(&self) -> Result<(), String> {
        let Some(app) = self.app_handle() else {
            return Ok(());
        };
        if let Some(webview) = app.get_webview(BROWSER_WEBVIEW_LABEL) {
            webview.hide().map_err(|error| error.to_string())?;
        }
        Ok(())
    }

    pub fn close_tab(&self) -> Result<(), String> {
        if let Some(app) = self.app_handle() {
            if let Some(webview) = app.get_webview(BROWSER_WEBVIEW_LABEL) {
                let _ = webview.close();
            }
        }
        self.update_state(|state| {
            *state = BrowserTabState::default();
        });
        Ok(())
    }

    pub fn navigate(&self, raw_url: &str) -> Result<BrowserTabState, String> {
        let app = self
            .app_handle()
            .ok_or_else(|| "The in-app browser is not available.".to_string())?;
        let url = normalize_browser_url(raw_url)?;
        if is_allowed_external_url(url.as_str()) {
            launch_system_browser(url.as_str())?;
            return Err("CrewBot opened this sign-in page in your default browser.".to_string());
        }
        let webview = app
            .get_webview(BROWSER_WEBVIEW_LABEL)
            .ok_or_else(|| "Open the browser tab first.".to_string())?;
        webview
            .navigate(url.clone())
            .map_err(|error| format!("CrewBot could not open that page: {error}"))?;
        self.update_state(|state| {
            state.url = url.to_string();
            state.loading = true;
            state.error.clear();
            state.local_preview = is_loopback_url(&url);
        });
        Ok(self.tab_state())
    }

    pub fn history(&self, action: &str) -> Result<(), String> {
        let app = self
            .app_handle()
            .ok_or_else(|| "The in-app browser is not available.".to_string())?;
        let webview = app
            .get_webview(BROWSER_WEBVIEW_LABEL)
            .ok_or_else(|| "The browser tab is not open.".to_string())?;
        let script = match action {
            "back" => "history.back()",
            "forward" => "history.forward()",
            "reload" => "location.reload()",
            _ => return Err("Browser history action must be back, forward, or reload.".to_string()),
        };
        webview.eval(script).map_err(|error| error.to_string())
    }

    pub fn open_in_system_browser(&self, raw_url: &str) -> Result<(), String> {
        let url = normalize_browser_url(raw_url)?;
        launch_system_browser(url.as_str())
    }

    fn eval_json(&self, script: String) -> Result<Value, String> {
        let app = self
            .app_handle()
            .ok_or_else(|| "The in-app browser is not available.".to_string())?;
        let webview = app
            .get_webview(BROWSER_WEBVIEW_LABEL)
            .ok_or_else(|| "Open a page in the browser tab first.".to_string())?;
        let (tx, rx) = std::sync::mpsc::channel();
        webview
            .eval_with_callback(script, move |value| {
                let _ = tx.send(value);
            })
            .map_err(|error| error.to_string())?;
        let raw = rx
            .recv_timeout(EVAL_TIMEOUT)
            .map_err(|_| "The browser page did not respond in time.".to_string())?;
        let value: Value = serde_json::from_str(&raw)
            .map_err(|_| "The browser page returned an unreadable response.".to_string())?;
        match value {
            Value::String(inner) => match serde_json::from_str::<Value>(&inner) {
                Ok(value) => Ok(value),
                Err(_) => Ok(Value::String(inner)),
            },
            other => Ok(other),
        }
    }

    pub fn snapshot(&self) -> Result<Value, String> {
        self.eval_json(SNAPSHOT_SCRIPT.to_string())
    }

    pub fn preview(&self) -> Result<BrowserPreview, String> {
        let value = self.eval_json(PREVIEW_SCRIPT.to_string())?;
        serde_json::from_value(value)
            .map_err(|_| "CrewBot could not read a preview of this page.".to_string())
    }
}

#[derive(Deserialize)]
pub struct BrowserUrlRequest {
    url: String,
}

#[derive(Deserialize)]
pub struct BrowserLayoutRequest {
    visible: bool,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    #[serde(default)]
    focus: bool,
}

#[derive(Deserialize)]
pub struct BrowserHistoryRequest {
    action: String,
}

async fn browser_api_blocking<T, F>(job: F) -> Result<T, crate::routes::ApiError>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    tokio::task::spawn_blocking(job)
        .await
        .map_err(|_| {
            crate::routes::ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "The browser operation was cancelled.".to_string(),
            )
        })?
        .map_err(|error| crate::routes::ApiError(StatusCode::BAD_REQUEST, error))
}

pub async fn state(State(state): State<Arc<crate::AppState>>) -> Json<Value> {
    Json(json!({ "tab": state.browser.tab_state() }))
}

pub async fn open(
    State(state): State<Arc<crate::AppState>>,
    Json(input): Json<BrowserUrlRequest>,
) -> Result<Json<Value>, crate::routes::ApiError> {
    let bridge = state.browser.clone();
    let tab = browser_api_blocking(move || bridge.open(&input.url, true)).await?;
    Ok(Json(json!({ "tab": tab })))
}

pub async fn navigate(
    State(state): State<Arc<crate::AppState>>,
    Json(input): Json<BrowserUrlRequest>,
) -> Result<Json<Value>, crate::routes::ApiError> {
    let bridge = state.browser.clone();
    let tab = browser_api_blocking(move || bridge.navigate(&input.url)).await?;
    Ok(Json(json!({ "tab": tab })))
}

pub async fn layout(
    State(state): State<Arc<crate::AppState>>,
    Json(input): Json<BrowserLayoutRequest>,
) -> Result<Json<Value>, crate::routes::ApiError> {
    if input.visible
        && (!input.x.is_finite()
            || !input.y.is_finite()
            || !input.width.is_finite()
            || !input.height.is_finite()
            || input.x < 0.0
            || input.y < 0.0
            || input.width < 1.0
            || input.height < 1.0
            || input.x > 10_000.0
            || input.y > 10_000.0
            || input.width > 10_000.0
            || input.height > 10_000.0)
    {
        return Err(crate::routes::ApiError(
            StatusCode::BAD_REQUEST,
            "The browser tab bounds are not valid.".to_string(),
        ));
    }
    let bridge = state.browser.clone();
    browser_api_blocking(move || {
        if input.visible {
            bridge.set_bounds(input.x, input.y, input.width, input.height, input.focus)
        } else {
            bridge.hide()
        }
    })
    .await?;
    Ok(Json(json!({ "ok": true })))
}

pub async fn history(
    State(state): State<Arc<crate::AppState>>,
    Json(input): Json<BrowserHistoryRequest>,
) -> Result<Json<Value>, crate::routes::ApiError> {
    let bridge = state.browser.clone();
    browser_api_blocking(move || bridge.history(&input.action)).await?;
    Ok(Json(json!({ "ok": true })))
}

pub async fn close(
    State(state): State<Arc<crate::AppState>>,
) -> Result<Json<Value>, crate::routes::ApiError> {
    let bridge = state.browser.clone();
    browser_api_blocking(move || bridge.close_tab()).await?;
    Ok(Json(json!({ "ok": true })))
}

pub async fn open_external(
    State(state): State<Arc<crate::AppState>>,
    Json(input): Json<BrowserUrlRequest>,
) -> Result<Json<Value>, crate::routes::ApiError> {
    let bridge = state.browser.clone();
    browser_api_blocking(move || bridge.open_in_system_browser(&input.url)).await?;
    Ok(Json(json!({ "ok": true })))
}

pub async fn preview(
    State(state): State<Arc<crate::AppState>>,
) -> Result<Json<Value>, crate::routes::ApiError> {
    let bridge = state.browser.clone();
    let preview = browser_api_blocking(move || bridge.preview()).await?;
    Ok(Json(json!({ "preview": preview })))
}

fn is_browser_web_url(url: &tauri::Url) -> bool {
    matches!(url.scheme(), "http" | "https")
        && url.username().is_empty()
        && url.password().is_none()
        && url
            .host_str()
            .is_some_and(|host| is_loopback_host(host) || is_public_host(host))
        && !is_crewbot_local_url(url)
}

fn is_loopback_url(url: &tauri::Url) -> bool {
    url.host_str().is_some_and(is_loopback_host)
}

/// Loopback covers the machine itself: `localhost`, its subdomains, and the
/// IPv4/IPv6 loopback ranges. Private LAN addresses are handled separately and
/// stay blocked.
fn is_loopback_host(host: &str) -> bool {
    let host = normalized_host(host);
    if host.is_empty() {
        return false;
    }
    if host == "localhost" || host.ends_with(".localhost") {
        return true;
    }
    match host.parse::<IpAddr>() {
        Ok(IpAddr::V4(ip)) => ip.is_loopback(),
        Ok(IpAddr::V6(ip)) => {
            ip.is_loopback() || ip.to_ipv4_mapped().is_some_and(|ip| ip.is_loopback())
        }
        Err(_) => false,
    }
}

fn normalized_host(host: &str) -> String {
    host.trim()
        .trim_start_matches('[')
        .trim_end_matches(']')
        .trim_end_matches('.')
        .to_ascii_lowercase()
}

fn is_public_host(host: &str) -> bool {
    let host = normalized_host(host);
    if host.is_empty() {
        return false;
    }
    if host == "localhost"
        || host.ends_with(".localhost")
        || host.ends_with(".local")
        || host.ends_with(".internal")
        || host.ends_with(".lan")
        || host == "crewbot-browser.invalid"
    {
        return false;
    }
    if let Ok(ip) = host.parse::<IpAddr>() {
        return is_public_ip(ip);
    }
    true
}

fn crewbot_server_port() -> u16 {
    if let Ok(url) = reqwest::Url::parse(&crate::server::desktop_app_origin()) {
        if url.host_str().is_some_and(is_loopback_host) {
            if let Some(port) = url.port_or_known_default() {
                return port;
            }
        }
    }
    8787
}

fn is_crewbot_local_url(url: &tauri::Url) -> bool {
    url.host_str().is_some_and(is_loopback_host)
        && url.port_or_known_default() == Some(crewbot_server_port())
}

fn is_public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => {
            let octets = ip.octets();
            !(ip.is_private()
                || ip.is_loopback()
                || ip.is_link_local()
                || ip.is_unspecified()
                || ip.is_broadcast()
                || ip.is_documentation()
                || (octets[0] == 100 && (64..=127).contains(&octets[1]))
                || octets[0] == 0
                || octets[0] >= 224)
        }
        IpAddr::V6(ip) => {
            if let Some(ip) = ip.to_ipv4_mapped() {
                return is_public_ip(IpAddr::V4(ip));
            }
            !(ip.is_loopback()
                || ip.is_unspecified()
                || ip.is_unique_local()
                || ip.is_unicast_link_local()
                || ip.is_multicast())
        }
    }
}

pub fn normalize_browser_url(raw: &str) -> Result<tauri::Url, String> {
    let raw = raw.trim();
    if raw.is_empty() {
        return Err("Enter a web address.".to_string());
    }
    if raw.chars().count() > MAX_URL_CHARS || raw.chars().any(char::is_control) {
        return Err("That web address is not valid.".to_string());
    }
    let candidate = if raw.contains("://") || raw.starts_with("mailto:") {
        raw.to_string()
    } else {
        let local_preview = format!("http://{raw}");
        if tauri::Url::parse(&local_preview)
            .ok()
            .and_then(|url| url.host_str().map(is_loopback_host))
            == Some(true)
        {
            local_preview
        } else {
            format!("https://{raw}")
        }
    };
    let url =
        tauri::Url::parse(&candidate).map_err(|_| "Enter a complete web address.".to_string())?;
    if url.scheme() != "http" && url.scheme() != "https" {
        return Err("The in-app browser only opens HTTP and HTTPS pages.".to_string());
    }
    if url.host_str().is_none() {
        return Err("That web address has no host.".to_string());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("Web addresses cannot contain a username or password.".to_string());
    }
    if is_crewbot_local_url(&url) {
        return Err("CrewBot's own local server cannot be opened in the browser tab.".to_string());
    }
    if !url
        .host_str()
        .is_some_and(|host| is_loopback_host(host) || is_public_host(host))
    {
        return Err(
            "For safety, CrewBot opens public pages and local previews on this computer, but not private network addresses."
                .to_string(),
        );
    }
    Ok(url)
}

pub fn is_tool(name: &str) -> bool {
    matches!(
        name,
        OPEN_TOOL
            | SYSTEM_OPEN_TOOL
            | NAVIGATE_TOOL
            | SNAPSHOT_TOOL
            | CLICK_TOOL
            | TYPE_TOOL
            | SCROLL_TOOL
            | HISTORY_TOOL
            | REQUEST_USER_TOOL
            | CLOSE_TOOL
    )
}

pub fn is_read_only(name: &str) -> bool {
    matches!(
        name,
        OPEN_TOOL | SYSTEM_OPEN_TOOL | NAVIGATE_TOOL | SNAPSHOT_TOOL | SCROLL_TOOL
    )
}

pub fn runs_without_balanced_approval(name: &str) -> bool {
    name == REQUEST_USER_TOOL
}

pub fn tool_description(name: &str) -> Option<&'static str> {
    match name {
        OPEN_TOOL => Some("Open a public web page or a loopback local preview (localhost, 127.0.0.1, or ::1) in CrewBot's visible browser tab. Private LAN addresses and CrewBot's own port are blocked. The user can watch and take over. Use this before interacting with a site or a local dev server."),
        SYSTEM_OPEN_TOOL => Some("Open a public web page in the computer's default system browser. Use this only when the user asks for the external, default, or system browser, or names a system browser app. This opens a new system-browser page; it is not CrewBot Browser. If opening fails, report the failure instead of silently switching to CrewBot Browser."),
        NAVIGATE_TOOL => Some("Navigate the current CrewBot browser tab to a public web address or a loopback local preview. Private LAN addresses and CrewBot's own port are blocked."),
        SNAPSHOT_TOOL => Some("Read the current browser tab's URL, title, visible text, and interactive elements. Elements get stable ref numbers for click and type. This is read-only and does not change the page."),
        CLICK_TOOL => Some("Click an interactive element in the browser tab by its ref number from the latest snapshot."),
        TYPE_TOOL => Some("Type text into a browser field by its ref number from the latest snapshot. Do not type passwords, one-time codes, or payment details; ask the user to take over instead."),
        SCROLL_TOOL => Some("Scroll the browser tab up or down, or to the top or bottom, to reveal more of the page."),
        HISTORY_TOOL => Some("Go back, go forward, or reload the current browser tab."),
        REQUEST_USER_TOOL => Some("Pause and ask the user to take over the browser tab, for example to sign in, enter a one-time code, solve a CAPTCHA, or approve a sensitive step. CrewBot shows the page preview and Done, Completed, Skip, and Deny actions in chat."),
        CLOSE_TOOL => Some("Close the browser tab when the browsing task is finished."),
        _ => None,
    }
}

pub fn tool_definitions() -> Vec<Value> {
    vec![
        json!({
            "type": "function",
            "function": {
                "name": OPEN_TOOL,
                "description": tool_description(OPEN_TOOL),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "url": { "type": "string", "description": "HTTP or HTTPS address to open. Public pages and loopback previews are allowed." }
                    },
                    "required": ["url"],
                    "additionalProperties": false
                }
            }
        }),
        system_open_tool_definition(),
        json!({
            "type": "function",
            "function": {
                "name": NAVIGATE_TOOL,
                "description": tool_description(NAVIGATE_TOOL),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "url": { "type": "string", "description": "HTTP or HTTPS address to open in the current tab. Public pages and loopback previews are allowed." }
                    },
                    "required": ["url"],
                    "additionalProperties": false
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": SNAPSHOT_TOOL,
                "description": tool_description(SNAPSHOT_TOOL),
                "parameters": { "type": "object", "properties": {}, "additionalProperties": false }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": CLICK_TOOL,
                "description": tool_description(CLICK_TOOL),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "ref": { "type": "integer", "minimum": 0, "description": "Element ref from the latest browser snapshot." }
                    },
                    "required": ["ref"],
                    "additionalProperties": false
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": TYPE_TOOL,
                "description": tool_description(TYPE_TOOL),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "ref": { "type": "integer", "minimum": 0, "description": "Field ref from the latest browser snapshot." },
                        "text": { "type": "string", "description": "Text to enter." },
                        "submit": { "type": "boolean", "description": "Submit the field's form after typing. Defaults to false." }
                    },
                    "required": ["ref", "text"],
                    "additionalProperties": false
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": SCROLL_TOOL,
                "description": tool_description(SCROLL_TOOL),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "direction": { "type": "string", "enum": ["up", "down", "top", "bottom"], "description": "Where to scroll." },
                        "amount": { "type": "integer", "minimum": 100, "maximum": 5000, "description": "Pixels to scroll for up or down. Defaults to 600." }
                    },
                    "required": ["direction"],
                    "additionalProperties": false
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": HISTORY_TOOL,
                "description": tool_description(HISTORY_TOOL),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "action": { "type": "string", "enum": ["back", "forward", "reload"] }
                    },
                    "required": ["action"],
                    "additionalProperties": false
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": REQUEST_USER_TOOL,
                "description": tool_description(REQUEST_USER_TOOL),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "message": { "type": "string", "description": "Short explanation of what the user should do in the browser tab." }
                    },
                    "required": ["message"],
                    "additionalProperties": false
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": CLOSE_TOOL,
                "description": tool_description(CLOSE_TOOL),
                "parameters": { "type": "object", "properties": {}, "additionalProperties": false }
            }
        }),
    ]
}

pub fn system_open_tool_definition() -> Value {
    json!({
        "type": "function",
        "function": {
            "name": SYSTEM_OPEN_TOOL,
            "description": tool_description(SYSTEM_OPEN_TOOL),
            "parameters": {
                "type": "object",
                "properties": {
                    "url": { "type": "string", "description": "HTTP or HTTPS address to open in the computer's default system browser." }
                },
                "required": ["url"],
                "additionalProperties": false
            }
        }
    })
}

pub async fn execute(
    state: &Arc<crate::AppState>,
    name: &str,
    arguments: &Value,
) -> Result<Value, String> {
    let bridge = state.browser.clone();
    match name {
        OPEN_TOOL => {
            let url = required_string(arguments, "url")?;
            let tab = blocking(move || bridge.open(&url, true)).await??;
            Ok(json!({ "opened": true, "tab": tab }))
        }
        SYSTEM_OPEN_TOOL => {
            let url = required_string(arguments, "url")?;
            blocking(move || bridge.open_in_system_browser(&url)).await??;
            Ok(json!({ "opened": true, "browser": "system" }))
        }
        NAVIGATE_TOOL => {
            let url = required_string(arguments, "url")?;
            let tab = blocking(move || bridge.navigate(&url)).await??;
            Ok(json!({ "navigated": true, "tab": tab }))
        }
        SNAPSHOT_TOOL => {
            let snapshot = blocking(move || bridge.snapshot()).await??;
            Ok(json!({ "page": snapshot }))
        }
        CLICK_TOOL => {
            let reference = required_ref(arguments)?;
            let script = click_script(reference)?;
            let result = blocking(move || bridge.eval_json(script)).await??;
            std::thread::sleep(Duration::from_millis(250));
            Ok(json!({ "clicked": true, "result": result }))
        }
        TYPE_TOOL => {
            let reference = required_ref(arguments)?;
            let text = required_string(arguments, "text")?;
            if text.chars().count() > 4_000 {
                return Err("Browser field text must be 4,000 characters or fewer.".to_string());
            }
            let submit = arguments
                .get("submit")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            let script = type_script(reference, &text, submit)?;
            let result = blocking(move || bridge.eval_json(script)).await??;
            if let Some(error) = result.get("error").and_then(Value::as_str) {
                return Err(error.to_string());
            }
            std::thread::sleep(Duration::from_millis(250));
            Ok(json!({ "typed": true, "submitted": submit, "result": result }))
        }
        SCROLL_TOOL => {
            let direction = required_string(arguments, "direction")?;
            if !matches!(direction.as_str(), "up" | "down" | "top" | "bottom") {
                return Err("Scroll direction must be up, down, top, or bottom.".to_string());
            }
            let amount = arguments
                .get("amount")
                .and_then(Value::as_u64)
                .unwrap_or(600)
                .clamp(100, 5_000);
            let script = scroll_script(&direction, amount)?;
            let result = blocking(move || bridge.eval_json(script)).await??;
            std::thread::sleep(Duration::from_millis(200));
            Ok(json!({ "scrolled": direction, "result": result }))
        }
        HISTORY_TOOL => {
            let action = required_string(arguments, "action")?;
            bridge.history(&action)?;
            Ok(json!({ "requested": action }))
        }
        CLOSE_TOOL => {
            bridge.close_tab()?;
            Ok(json!({ "closed": true }))
        }
        REQUEST_USER_TOOL => {
            Err("The browser handoff must be requested by CrewBot's chat runtime.".to_string())
        }
        _ => Err("Unknown in-app browser tool.".to_string()),
    }
}

async fn blocking<T, F>(job: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> T + Send + 'static,
{
    tokio::task::spawn_blocking(job)
        .await
        .map_err(|_| "The browser operation was cancelled.".to_string())
}

fn required_string(arguments: &Value, key: &str) -> Result<String, String> {
    arguments
        .get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
        .ok_or_else(|| format!("The {key} parameter is required."))
}

fn required_ref(arguments: &Value) -> Result<u64, String> {
    arguments
        .get("ref")
        .and_then(Value::as_u64)
        .ok_or_else(|| "A ref number from the latest browser snapshot is required.".to_string())
}

fn click_script(reference: u64) -> Result<String, String> {
    let ref_json =
        serde_json::to_string(&reference.to_string()).map_err(|error| error.to_string())?;
    Ok(format!(
        r#"(function(){{
            const ref = {ref_json};
            const el = document.querySelector('[data-crewbot-ref="' + ref + '"]');
            if (!el) return JSON.stringify({{ error: "That element is no longer on the page. Read a new snapshot." }});
            el.scrollIntoView({{ block: "center", inline: "center" }});
            el.click();
            return JSON.stringify({{ clicked: true, tag: el.tagName.toLowerCase() }});
        }})()"#
    ))
}

fn type_script(reference: u64, text: &str, submit: bool) -> Result<String, String> {
    let ref_json =
        serde_json::to_string(&reference.to_string()).map_err(|error| error.to_string())?;
    let text_json = serde_json::to_string(text).map_err(|error| error.to_string())?;
    Ok(format!(
        r#"(function(){{
            const ref = {ref_json};
            const el = document.querySelector('[data-crewbot-ref="' + ref + '"]');
            if (!el) return JSON.stringify({{ error: "That field is no longer on the page. Read a new snapshot." }});
            const identity = [el.type, el.name, el.id, el.autocomplete, el.placeholder, el.getAttribute("aria-label")].join(" ").toLowerCase();
            if (el.type === "password" || /one-time-code|current-password|new-password|cc-number|cc-exp|cc-csc|password|passcode|\botp\b|\btotp\b|credit.?card|card.?number|security.?code/.test(identity)) {{
                return JSON.stringify({{ error: "This looks like a password, verification code, or payment field. Ask the user to enter it in the browser." }});
            }}
            el.focus();
            const text = {text_json};
            if (el.isContentEditable) {{
                el.textContent = text;
                el.dispatchEvent(new InputEvent("input", {{ bubbles: true, inputType: "insertText", data: text }}));
            }} else {{
                const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
                const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
                if (setter) setter.call(el, text); else el.value = text;
                el.dispatchEvent(new Event("input", {{ bubbles: true }}));
                el.dispatchEvent(new Event("change", {{ bubbles: true }}));
            }}
            if ({submit}) {{
                if (el.form && el.form.requestSubmit) el.form.requestSubmit();
                else {{
                    el.dispatchEvent(new KeyboardEvent("keydown", {{ key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true }}));
                    el.dispatchEvent(new KeyboardEvent("keyup", {{ key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true }}));
                }}
            }}
            return JSON.stringify({{ typed: true }});
        }})()"#
    ))
}

fn scroll_script(direction: &str, amount: u64) -> Result<String, String> {
    let direction = serde_json::to_string(direction).map_err(|error| error.to_string())?;
    Ok(format!(
        r#"(function(){{
            const direction = {direction};
            const amount = {amount};
            if (direction === "top") window.scrollTo({{ top: 0, behavior: "instant" }});
            else if (direction === "bottom") window.scrollTo({{ top: document.body.scrollHeight, behavior: "instant" }});
            else window.scrollBy({{ top: direction === "up" ? -amount : amount, behavior: "instant" }});
            return JSON.stringify({{ scrollY: window.scrollY }});
        }})()"#
    ))
}

const SNAPSHOT_SCRIPT: &str = r#"(function(){
    const clean = (value) => (value || "").replace(/\s+/g, " ").trim();
    const visible = (el) => {
        const rect = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
    };
    document.querySelectorAll("[data-crewbot-ref]").forEach((el) => el.removeAttribute("data-crewbot-ref"));
    const nodes = Array.from(document.querySelectorAll('a[href],button,input,textarea,select,[role="button"],[role="link"],[contenteditable="true"]'))
        .filter(visible)
        .slice(0, 150);
    const elements = nodes.map((el, index) => {
        el.setAttribute("data-crewbot-ref", String(index));
        let text = clean(el.innerText || el.getAttribute("aria-label") || el.getAttribute("placeholder") || el.value || el.getAttribute("title") || el.name);
        if (el.tagName === "A" && !text) text = clean(el.href);
        return {
            ref: index,
            tag: el.tagName.toLowerCase(),
            type: el.getAttribute("type") || "",
            text: text.slice(0, 120),
            href: el.tagName === "A" ? el.href : undefined,
            disabled: !!el.disabled,
            checked: typeof el.checked === "boolean" ? el.checked : undefined
        };
    });
    const description = document.querySelector('meta[name="description"], meta[property="og:description"]')?.content || "";
    const text = (document.body?.innerText || "").replace(/\n{3,}/g, "\n\n").trim();
    return JSON.stringify({
        url: location.href,
        title: document.title,
        description: clean(description),
        text: text.slice(0, 14000),
        text_truncated: text.length > 14000,
        elements: elements
    });
})()"#;

const PREVIEW_SCRIPT: &str = r#"(function(){
    const clean = (value) => (value || "").replace(/\s+/g, " ").trim();
    const description = document.querySelector('meta[name="description"], meta[property="og:description"]')?.content || "";
    const text = (document.body?.innerText || "").replace(/\n{3,}/g, "\n\n").trim();
    return JSON.stringify({
        url: location.href,
        title: document.title,
        description: clean(description).slice(0, 400),
        text: text.slice(0, 1800)
    });
})()"#;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn browser_urls_allow_loopback_previews_but_not_lan_or_crewbot_itself() {
        assert_eq!(
            normalize_browser_url("example.com/docs").unwrap().as_str(),
            "https://example.com/docs"
        );
        assert_eq!(
            normalize_browser_url("http://example.com:8080/a")
                .unwrap()
                .as_str(),
            "http://example.com:8080/a"
        );
        for raw in [
            "http://localhost:3000",
            "http://localhost:5173/dashboard",
            "http://127.0.0.1:8080",
            "http://[::1]:3000",
        ] {
            assert!(normalize_browser_url(raw).is_ok(), "{raw}");
        }
        for raw in [
            "javascript:alert(1)",
            "file:///etc/passwd",
            "https://user:secret@example.com",
            "http://localhost:8787",
            "http://127.0.0.1:8787",
            "http://192.168.1.10",
            "http://10.0.0.8:3000",
            "http://172.16.4.2",
            "http://router.local",
            "http://printer.internal",
            "http://nas.lan",
            "crewbot-browser.invalid",
            "",
        ] {
            assert!(normalize_browser_url(raw).is_err(), "{raw}");
        }
        assert!(is_loopback_url(
            &normalize_browser_url("http://localhost:3000").unwrap()
        ));
        assert!(!is_loopback_url(
            &normalize_browser_url("https://example.com").unwrap()
        ));
    }

    #[test]
    fn browser_tools_cover_the_visible_browser_and_its_handoff() {
        let definitions = tool_definitions();
        let names = definitions
            .iter()
            .filter_map(|definition| definition["function"]["name"].as_str())
            .collect::<Vec<_>>();
        assert!(names.contains(&OPEN_TOOL));
        assert!(names.contains(&SNAPSHOT_TOOL));
        assert!(names.contains(&REQUEST_USER_TOOL));
        assert!(names.contains(&CLOSE_TOOL));
        assert!(is_read_only(SNAPSHOT_TOOL));
        assert!(!is_read_only(CLICK_TOOL));
        assert!(runs_without_balanced_approval(REQUEST_USER_TOOL));
    }

    #[test]
    fn snapshot_script_collects_refs_and_page_text() {
        assert!(SNAPSHOT_SCRIPT.contains("data-crewbot-ref"));
        assert!(SNAPSHOT_SCRIPT.contains("innerText"));
        assert!(PREVIEW_SCRIPT.contains("description"));
    }

    #[test]
    fn browser_state_defaults_to_closed() {
        let state = BrowserTabState::default();
        assert!(!state.open);
        assert!(state.url.is_empty());
    }
}
