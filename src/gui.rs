use crate::{AppState, LinkOpenMode};
use std::process::Command;
use std::sync::Arc;
use tauri::{Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

const MAIN_WINDOW_LABEL: &str = "main";
const MEGATHREAD_PET_LABEL: &str = "megathread-pet";
const MEGATHREAD_PET_STATE_EVENT: &str = "crewbot-megathread-pet-state";

#[derive(Clone)]
struct LocalAppUrl(tauri::Url);

#[derive(Clone)]
pub(crate) struct DesktopRuntime {
    app: tauri::AppHandle,
    app_url: tauri::Url,
    port: u16,
    browser: Arc<crate::browser::BrowserBridge>,
}

pub(crate) fn is_allowed_external_url(url: &str) -> bool {
    if url.contains('\n') || url.contains('\r') {
        return false;
    }
    let Ok(parsed) = reqwest::Url::parse(url) else {
        return false;
    };
    if parsed.scheme() != "https"
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.port().is_some()
    {
        return false;
    }

    if (parsed.host_str() == Some("openrouter.ai") && parsed.path() == "/auth")
        || (parsed.host_str() == Some("auth.openai.com")
            && parsed.path() == "/api/accounts/authorize")
        || (parsed.host_str() == Some("accounts.google.com")
            && matches!(parsed.path(), "/o/oauth2/v2/auth" | "/o/oauth2/auth"))
        // These are the authorization endpoints currently advertised by the
        // hosted MCP servers in integration_oauth. Pin both host and path so
        // provider metadata cannot make the desktop open an arbitrary URL.
        || matches!(
            (parsed.host_str(), parsed.path()),
            (Some("gitlab.com"), "/oauth/authorize")
                | (Some("mcp.linear.app"), "/authorize")
                | (Some("mcp.notion.com"), "/authorize")
                | (Some("auth.atlassian.com"), "/authorize")
                | (Some("todoist.com"), "/oauth/authorize")
                | (Some("app.asana.com"), "/-/oauth_authorize")
                | (Some("slack.com"), "/oauth/v2_user/authorize")
                | (Some("github.com"), "/login/device")
                | (Some("mcp.cloudflare.com"), "/authorize")
                | (Some("vercel.com"), "/oauth/authorize")
        )
    {
        return true;
    }

    let Ok(auth_base) = reqwest::Url::parse(crate::auth::NEON_AUTH_URL) else {
        return false;
    };
    let google_init_path = format!(
        "{}/sign-in/social/init",
        auth_base.path().trim_end_matches('/')
    );
    parsed.host_str() == auth_base.host_str() && parsed.path() == google_init_path
}

/// A link that CrewBot may hand to the user's browser. Sign-in handoffs use the
/// stricter allowlist above; normal Markdown links only need a safe web scheme.
fn is_openable_link(url: &tauri::Url) -> bool {
    if !url.username().is_empty() || url.password().is_some() {
        return false;
    }
    match url.scheme() {
        "http" | "https" => url.host_str().is_some(),
        "mailto" => true,
        _ => false,
    }
}

#[cfg(test)]
fn parse_openable_link(raw: &str) -> Option<tauri::Url> {
    if raw.chars().any(char::is_control) {
        return None;
    }
    let url = tauri::Url::parse(raw).ok()?;
    is_openable_link(&url).then_some(url)
}

fn is_app_url(url: &tauri::Url, port: u16) -> bool {
    url.scheme() == "http"
        && matches!(url.host_str(), Some("127.0.0.1") | Some("localhost"))
        && url.port_or_known_default() == Some(port)
}

pub(crate) fn launch_system_browser(url: &str) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    let mut command = {
        let mut command = Command::new("xdg-open");
        command.arg(url);
        command
    };
    #[cfg(target_os = "macos")]
    let mut command = {
        let mut command = Command::new("open");
        command.arg(url);
        command
    };
    #[cfg(target_os = "windows")]
    let mut command = {
        let mut command = Command::new("rundll32");
        command.arg("url.dll,FileProtocolHandler").arg(url);
        command
    };

    command
        .spawn()
        .map(|_| ())
        .map_err(|_| "Could not open the link in your browser. Please try again.".into())
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    if !is_allowed_external_url(&url) {
        return Err("Only CrewBot’s approved sign-in pages can be opened here.".into());
    }

    launch_system_browser(&url)
        .map_err(|_| "Could not open the sign-in page in your browser. Please try again.".into())
}

#[tauri::command]
async fn set_megathread_pet_visible(
    app: tauri::AppHandle,
    ui_url: tauri::State<'_, LocalAppUrl>,
    visible: bool,
) -> Result<(), String> {
    let app_for_main = app.clone();
    let mut url = ui_url.0.clone();
    let app_port = url
        .port_or_known_default()
        .ok_or_else(|| "CrewBot's local server URL has no port.".to_string())?;
    url.query_pairs_mut()
        .append_pair("crewbot-window", "megathread-pet");
    let (result_tx, result_rx) = tokio::sync::oneshot::channel();

    app.run_on_main_thread(move || {
        let result = (|| {
            if !visible {
                if let Some(window) = app_for_main.get_webview_window(MEGATHREAD_PET_LABEL) {
                    window.hide().map_err(|error| error.to_string())?;
                }
                let _ = app_for_main.emit_to(
                    MAIN_WINDOW_LABEL,
                    MEGATHREAD_PET_STATE_EVENT,
                    serde_json::json!({ "visible": false }),
                );
                return Ok(());
            }

            let window = if let Some(window) = app_for_main.get_webview_window(MEGATHREAD_PET_LABEL)
            {
                window
            } else {
                let builder = WebviewWindowBuilder::new(
                    &app_for_main,
                    MEGATHREAD_PET_LABEL,
                    WebviewUrl::External(url),
                );
                // WebKitGTK denies media requests by default in a desktop
                // embedder unless the host handles its permission signal.
                // Only the trusted Megathread window may request a microphone;
                // other webview permissions keep the platform default.
                #[cfg(target_os = "linux")]
                let builder = builder.on_permission_request(move |webview, kind| {
                    use tauri::webview::{PermissionKind, PermissionResponse};

                    if matches!(kind, PermissionKind::Microphone)
                        && webview.label() == MEGATHREAD_PET_LABEL
                    {
                        PermissionResponse::Allow
                    } else {
                        PermissionResponse::Default
                    }
                });
                let window = builder
                    .title("CrewBot Assistant")
                    .inner_size(720.0, 104.0)
                    .min_inner_size(520.0, 88.0)
                    .resizable(false)
                    .decorations(false)
                    .transparent(true)
                    .shadow(false)
                    .always_on_top(true)
                    .skip_taskbar(true)
                    .on_navigation(move |url| is_app_url(url, app_port))
                    .build()
                    .map_err(|error| {
                        format!("Could not open the CrewBot Assistant window: {error}")
                    })?;
                let keep_above = window.clone();
                window.on_window_event(move |event| {
                    if matches!(event, tauri::WindowEvent::Focused(_)) {
                        let _ = keep_above.set_always_on_top(true);
                    }
                });
                window
            };
            // The pet is a single compact island. Reset previous tall window
            // geometry so an upgrade does not preserve the old stacked layout.
            window
                .set_size(tauri::LogicalSize::new(880.0, 104.0))
                .map_err(|error| {
                    format!("Could not resize the CrewBot Assistant window: {error}")
                })?;
            window.set_always_on_top(true).map_err(|error| {
                format!("Could not keep CrewBot Assistant above other windows: {error}")
            })?;
            window.show().map_err(|error| error.to_string())?;
            window.set_always_on_top(true).map_err(|error| {
                format!("Could not keep CrewBot Assistant above other windows: {error}")
            })?;
            let _ = app_for_main.emit_to(
                MAIN_WINDOW_LABEL,
                MEGATHREAD_PET_STATE_EVENT,
                serde_json::json!({ "visible": true }),
            );
            Ok(())
        })();
        let _ = result_tx.send(result);
    })
    .map_err(|error| format!("Could not open the CrewBot Assistant window: {error}"))?;

    result_rx
        .await
        .map_err(|_| "Could not open the CrewBot Assistant window.".to_string())?
}

#[tauri::command]
fn focus_megathread(app: tauri::AppHandle) -> Result<(), String> {
    let window = app
        .get_webview_window(MAIN_WINDOW_LABEL)
        .ok_or_else(|| "CrewBot's main window is not available.".to_string())?;
    window.show().map_err(|error| error.to_string())?;
    window.set_focus().map_err(|error| error.to_string())
}

pub(crate) async fn focus_existing_main_window(runtime: DesktopRuntime) -> Result<(), String> {
    let scheduler = runtime.app.clone();
    let (result_tx, result_rx) = tokio::sync::oneshot::channel();
    scheduler
        .run_on_main_thread(move || {
            let result = (|| {
                let window = match runtime.app.get_webview_window(MAIN_WINDOW_LABEL) {
                    Some(window) => window,
                    None => create_main_window(&runtime).map_err(|error| error.to_string())?,
                };
                window.show().map_err(|error| error.to_string())?;
                window.unminimize().map_err(|error| error.to_string())?;
                window.set_focus().map_err(|error| error.to_string())
            })();
            let _ = result_tx.send(result);
        })
        .map_err(|error| format!("Could not bring CrewBot's window forward: {error}"))?;

    result_rx
        .await
        .map_err(|_| "Could not bring CrewBot's window forward.".to_string())?
}

pub(crate) fn restart(runtime: DesktopRuntime) {
    runtime.app.restart();
}

/// Sign-in handoffs keep the established system-browser path even when the
/// CrewBot Browser tab is selected, because its profile cannot complete CrewBot's
/// callback.
fn navigation_link_mode(url: &tauri::Url) -> LinkOpenMode {
    if is_allowed_external_url(url.as_str()) {
        LinkOpenMode::External
    } else {
        crate::load_config().link_open_mode
    }
}

fn dispatch_link(browser: Arc<crate::browser::BrowserBridge>, url: tauri::Url, mode: LinkOpenMode) {
    std::thread::spawn(move || {
        let result =
            if matches!(mode, LinkOpenMode::InApp) && matches!(url.scheme(), "http" | "https") {
                browser.open(url.as_str(), true).map(|_| ())
            } else {
                launch_system_browser(url.as_str())
            };
        if let Err(error) = result {
            eprintln!("CrewBot: could not open web link: {error}");
        }
    });
}

fn create_main_window(runtime: &DesktopRuntime) -> Result<tauri::WebviewWindow, tauri::Error> {
    let navigation_browser = runtime.browser.clone();
    let new_window_browser = runtime.browser.clone();
    let close_browser = runtime.browser.clone();
    let port = runtime.port;

    let window = WebviewWindowBuilder::new(
        &runtime.app,
        MAIN_WINDOW_LABEL,
        WebviewUrl::External(runtime.app_url.clone()),
    )
    .title("CrewBot")
    .inner_size(1280.0, 820.0)
    .min_inner_size(900.0, 620.0)
    .resizable(true)
    .transparent(true)
    .on_navigation(move |url| {
        if is_app_url(url, port) {
            return true;
        }
        if is_openable_link(url) {
            let mode = navigation_link_mode(url);
            dispatch_link(navigation_browser.clone(), url.clone(), mode);
        }
        false
    })
    .on_new_window(move |url, _features| {
        if is_openable_link(&url) {
            let mode = navigation_link_mode(&url);
            dispatch_link(new_window_browser.clone(), url, mode);
        }
        tauri::webview::NewWindowResponse::Deny
    })
    .build()?;

    window.on_window_event(move |event| {
        if matches!(event, tauri::WindowEvent::Destroyed) {
            let browser = close_browser.clone();
            std::thread::spawn(move || {
                let _ = browser.close_tab();
            });
        }
    });
    Ok(window)
}

/// Run the React frontend in Tauri's native desktop window and keep external
/// links from replacing the CrewBot interface.
pub fn run(port: u16, state: Arc<AppState>) -> anyhow::Result<()> {
    let app_url = tauri::Url::parse(&format!("http://127.0.0.1:{port}"))?;
    let browser = state.browser.clone();
    let runtime_state = state.clone();

    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            open_external_url,
            set_megathread_pet_visible,
            focus_megathread
        ])
        .setup(move |app| {
            let runtime = DesktopRuntime {
                app: app.handle().clone(),
                app_url: app_url.clone(),
                port,
                browser: browser.clone(),
            };
            app.manage(LocalAppUrl(runtime.app_url.clone()));
            app.manage(runtime.clone());
            runtime.browser.attach(runtime.app.clone());
            *runtime_state.gui_runtime.lock().unwrap() = Some(runtime.clone());

            let window = create_main_window(&runtime)?;
            let _ = window.set_focus();
            Ok(())
        })
        .run(tauri::generate_context!())?;

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn openable_links_accept_web_and_mail_only() {
        for url in [
            "https://example.com/article",
            "http://example.com:8080/path",
            "mailto:hello@example.com",
        ] {
            assert!(parse_openable_link(url).is_some(), "{url}");
        }

        for url in [
            "file:///etc/passwd",
            "javascript:alert(1)",
            "data:text/html,hello",
            "https://user:secret@example.com",
            "https://example.com/path\nnext",
        ] {
            assert!(parse_openable_link(url).is_none(), "{url}");
        }
    }

    #[test]
    fn only_the_loopback_crewbot_origin_stays_in_the_main_window() {
        let port = 8787;
        assert!(is_app_url(
            &tauri::Url::parse("http://127.0.0.1:8787/").unwrap(),
            port
        ));
        assert!(is_app_url(
            &tauri::Url::parse("http://localhost:8787/chat").unwrap(),
            port
        ));
        assert!(!is_app_url(
            &tauri::Url::parse("http://127.0.0.1:9000/").unwrap(),
            port
        ));
        assert!(!is_app_url(
            &tauri::Url::parse("https://example.com/").unwrap(),
            port
        ));
    }

    #[test]
    fn link_mode_defaults_to_the_default_browser() {
        assert_eq!(LinkOpenMode::default(), LinkOpenMode::External);
        assert_eq!(
            serde_json::from_str::<LinkOpenMode>("\"in_app\"").unwrap(),
            LinkOpenMode::InApp
        );
    }

    #[test]
    fn sign_in_links_keep_the_system_browser_path() {
        let auth = tauri::Url::parse(
            "https://openrouter.ai/auth?callback_url=http%3A%2F%2F127.0.0.1%3A8787%2Fapi%2Fauth",
        )
        .unwrap();
        assert_eq!(navigation_link_mode(&auth), LinkOpenMode::External);
    }
}
