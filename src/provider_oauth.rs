use crate::{AppState, Provider};
use axum::{
    extract::{Path, Query, State},
    http::{header, HeaderValue, StatusCode},
    response::{Html, IntoResponse, Response},
    Json,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex, OnceLock},
    time::{Duration, Instant},
};

const LOGIN_TIMEOUT: Duration = Duration::from_secs(180);
const KEY_EXCHANGE_TIMEOUT: Duration = Duration::from_secs(20);
const OPENROUTER_BASE_URL: &str = "https://openrouter.ai/api/v1";

#[derive(Clone, Copy)]
enum AttemptState {
    Pending,
    Exchanging,
    Connected,
    Failed,
    Expired,
}

#[derive(Clone)]
struct Attempt {
    code_verifier: String,
    created_at: Instant,
    provider_id: Option<String>,
    name: String,
    state: AttemptState,
    failure_message: Option<String>,
}

static ATTEMPTS: OnceLock<Mutex<HashMap<String, Attempt>>> = OnceLock::new();

fn attempts() -> &'static Mutex<HashMap<String, Attempt>> {
    ATTEMPTS.get_or_init(|| Mutex::new(HashMap::new()))
}

#[derive(Deserialize)]
pub struct StartInput {
    provider_id: Option<String>,
    name: Option<String>,
}

pub async fn start(
    State(st): State<Arc<AppState>>,
    Json(input): Json<StartInput>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let configured_name = {
        let cfg = st.config.lock().unwrap();
        match input.provider_id.as_deref() {
            Some(id) => {
                let Some(provider) = cfg.providers.iter().find(|provider| provider.id == id) else {
                    return Err(error(StatusCode::NOT_FOUND, "provider not found"));
                };
                if !is_openrouter(provider) {
                    return Err(error(
                        StatusCode::BAD_REQUEST,
                        "Browser sign-in is not available for this provider.",
                    ));
                }
                provider.name.clone()
            }
            None => input
                .name
                .as_deref()
                .map(str::trim)
                .filter(|name| !name.is_empty())
                .unwrap_or("Connected provider")
                .to_string(),
        }
    };

    let state = uuid::Uuid::new_v4().simple().to_string();
    let mut verifier_bytes = [0; 32];
    verifier_bytes[..16].copy_from_slice(uuid::Uuid::new_v4().as_bytes());
    verifier_bytes[16..].copy_from_slice(uuid::Uuid::new_v4().as_bytes());
    let code_verifier = URL_SAFE_NO_PAD.encode(verifier_bytes);
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(code_verifier.as_bytes()));
    let port = crate::db::env_var("CREWBOT_PORT")
        .and_then(|port| port.parse::<u16>().ok())
        .unwrap_or(8787);
    let callback = format!("http://127.0.0.1:{port}/api/providers/callback");
    let auth_url = format!(
        "https://openrouter.ai/auth?callback_url={}&code_challenge={challenge}&code_challenge_method=S256&state={state}&key_label=CrewBot",
        percent_encode(&callback)
    );

    let mut pending = attempts().lock().unwrap();
    pending.retain(|_, attempt| attempt.created_at.elapsed() < Duration::from_secs(600));
    pending.insert(
        state.clone(),
        Attempt {
            code_verifier,
            created_at: Instant::now(),
            provider_id: input.provider_id,
            name: configured_name,
            state: AttemptState::Pending,
            failure_message: None,
        },
    );

    Ok(Json(json!({
        "id": state,
        "url": auth_url,
        "timeout_seconds": LOGIN_TIMEOUT.as_secs(),
    })))
}

#[derive(Deserialize)]
pub struct CallbackQuery {
    code: Option<String>,
    state: Option<String>,
    error: Option<String>,
}

pub async fn callback(
    State(st): State<Arc<AppState>>,
    Query(query): Query<CallbackQuery>,
) -> Response {
    let Some(state) = query.state.as_deref() else {
        return callback_page(
            "Sign-in could not be completed",
            "Return to CrewBot and try browser sign-in again.",
        );
    };

    let attempt = {
        let mut pending = attempts().lock().unwrap();
        let Some(attempt) = pending.get_mut(state) else {
            return callback_page(
                "Sign-in expired",
                "Return to CrewBot and use the API-key option, or start browser sign-in again.",
            );
        };
        if attempt.created_at.elapsed() >= LOGIN_TIMEOUT {
            attempt.state = AttemptState::Expired;
            attempt.code_verifier.clear();
            return callback_page(
                "Sign-in expired",
                "Return to CrewBot and use the API-key option, or start browser sign-in again.",
            );
        }
        if !matches!(attempt.state, AttemptState::Pending) {
            return callback_page(
                "Sign-in already processed",
                "Return to CrewBot to check the connection status.",
            );
        }
        if query.error.is_some() {
            attempt.state = AttemptState::Failed;
            attempt.code_verifier.clear();
            attempt.failure_message = Some(
                "OpenRouter did not approve the connection. Start again or use an API key."
                    .to_string(),
            );
            return callback_page(
                "Sign-in was not approved",
                "Return to CrewBot and start again, or enter an API key to connect manually.",
            );
        }
        let Some(code) = query.code.as_deref().filter(|code| !code.is_empty()) else {
            attempt.state = AttemptState::Failed;
            attempt.code_verifier.clear();
            attempt.failure_message = Some(
                "OpenRouter returned without an authorization code. Start again or use an API key."
                    .to_string(),
            );
            return callback_page(
                "Sign-in could not be completed",
                "OpenRouter did not return an authorization code. Return to CrewBot and start again, or enter an API key.",
            );
        };
        attempt.state = AttemptState::Exchanging;
        (attempt.clone(), code.to_string())
    };

    let (attempt, code) = attempt;
    let key_response = st
        .client
        .post("https://openrouter.ai/api/v1/auth/keys")
        .timeout(KEY_EXCHANGE_TIMEOUT)
        .json(&json!({
            "code": code,
            "code_verifier": attempt.code_verifier.clone(),
            "code_challenge_method": "S256",
        }))
        .send()
        .await;

    let key_response: Result<String, String> = match key_response {
        Ok(response) if response.status().is_success() => match response.json::<Value>().await {
            Ok(body) => body
                .get("key")
                .and_then(Value::as_str)
                .filter(|key| !key.trim().is_empty())
                .map(str::to_string)
                .ok_or_else(|| {
                    "OpenRouter returned no API key. Start sign-in again or use an API key."
                        .to_string()
                }),
            Err(_) => Err(
                "OpenRouter returned an unreadable response. Start sign-in again or use an API key."
                    .to_string(),
            ),
        },
        Ok(response) => Err(format!(
            "OpenRouter rejected the sign-in (HTTP {}). Start again or use an API key.",
            response.status()
        )),
        Err(error) if error.is_timeout() => Err(
            "OpenRouter's key exchange timed out. Start sign-in again or use an API key.".to_string(),
        ),
        Err(_) => Err(
            "CrewBot could not reach OpenRouter to finish sign-in. Check your network and try again, or use an API key."
                .to_string(),
        ),
    };
    let api_key = match key_response {
        Ok(api_key) => api_key,
        Err(message) => {
            mark_failed(state, message.clone());
            return callback_page("Sign-in could not be completed", &message);
        }
    };

    let mut pending = attempts().lock().unwrap();
    let Some(current) = pending.get(state) else {
        return callback_page(
            "Sign-in was cancelled",
            "Return to CrewBot and use the API-key option if you still want to connect.",
        );
    };
    if !matches!(current.state, AttemptState::Exchanging)
        || current.created_at.elapsed() >= LOGIN_TIMEOUT
    {
        if let Some(current) = pending.get_mut(state) {
            current.state = AttemptState::Expired;
            current.code_verifier.clear();
        }
        return callback_page(
            "Sign-in expired",
            "Return to CrewBot and use the API-key option, or start browser sign-in again.",
        );
    }

    let mut cfg = st.config.lock().unwrap();
    let old_config = cfg.clone();
    if let Some(provider_id) = attempt.provider_id.as_deref() {
        let Some(provider) = cfg
            .providers
            .iter_mut()
            .find(|provider| provider.id == provider_id)
        else {
            if let Some(current) = pending.get_mut(state) {
                current.state = AttemptState::Failed;
                current.code_verifier.clear();
                current.failure_message = Some(
                    "The provider was removed while sign-in was in progress. Start again or use an API key."
                        .to_string(),
                );
            }
            return callback_page(
                "Provider is no longer available",
                "Return to CrewBot and start browser sign-in again.",
            );
        };
        provider.api_key = api_key;
    } else if let Some(provider) = cfg
        .providers
        .iter_mut()
        .find(|provider| is_openrouter(provider))
    {
        provider.api_key = api_key;
    } else {
        let provider = Provider {
            id: uuid::Uuid::new_v4().to_string(),
            name: attempt.name,
            base_url: OPENROUTER_BASE_URL.to_string(),
            api_key,
            models: Vec::new(),
        };
        cfg.providers.push(provider);
    }

    if crate::save_config(&cfg).is_err() {
        *cfg = old_config;
        if let Some(current) = pending.get_mut(state) {
            current.state = AttemptState::Failed;
            current.code_verifier.clear();
            current.failure_message = Some(
                "CrewBot could not save the new connection on this computer. Check the config folder permissions or enter an API key."
                    .to_string(),
            );
        }
        return callback_page(
            "Could not save the connection",
            "CrewBot could not save the new connection on this computer. Return to the app and enter an API key.",
        );
    }

    if let Some(current) = pending.get_mut(state) {
        current.state = AttemptState::Connected;
        current.code_verifier.clear();
    }
    callback_page(
        "Account connected",
        "You can close this browser tab and return to CrewBot.",
    )
}

pub async fn status(Path(id): Path<String>) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let mut pending = attempts().lock().unwrap();
    let Some(attempt) = pending.get_mut(&id) else {
        return Err(error(StatusCode::NOT_FOUND, "sign-in request not found"));
    };
    if matches!(attempt.state, AttemptState::Pending)
        && attempt.created_at.elapsed() >= LOGIN_TIMEOUT
    {
        attempt.state = AttemptState::Expired;
        attempt.code_verifier.clear();
    }
    let (status, message) =
        match attempt.state {
            AttemptState::Pending | AttemptState::Exchanging => ("pending", None),
            AttemptState::Connected => ("connected", None),
            AttemptState::Failed => (
                "failed",
                Some(attempt.failure_message.as_deref().unwrap_or(
                    "Browser sign-in did not complete. You can enter an API key instead.",
                )),
            ),
            AttemptState::Expired => (
                "expired",
                Some("Browser sign-in timed out. You can enter an API key instead."),
            ),
        };
    let result = json!({ "status": status, "message": message });
    if !matches!(
        attempt.state,
        AttemptState::Pending | AttemptState::Exchanging
    ) {
        pending.remove(&id);
    }
    Ok(Json(result))
}

pub async fn cancel(Path(id): Path<String>) -> Json<Value> {
    attempts().lock().unwrap().remove(&id);
    Json(json!({ "ok": true }))
}

fn mark_failed(state: &str, message: String) {
    if let Some(attempt) = attempts().lock().unwrap().get_mut(state) {
        attempt.state = AttemptState::Failed;
        attempt.code_verifier.clear();
        attempt.failure_message = Some(message);
    }
}

fn is_openrouter(provider: &Provider) -> bool {
    provider
        .base_url
        .trim()
        .trim_end_matches('/')
        .eq_ignore_ascii_case(OPENROUTER_BASE_URL)
}

fn percent_encode(value: &str) -> String {
    let mut encoded = String::with_capacity(value.len());
    for byte in value.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_' | b'~') {
            encoded.push(byte as char);
        } else {
            encoded.push_str(&format!("%{byte:02X}"));
        }
    }
    encoded
}

fn error(status: StatusCode, message: &str) -> (StatusCode, Json<Value>) {
    (status, Json(json!({ "error": message })))
}

fn callback_page(title: &str, message: &str) -> Response {
    let mut response = Html(format!(
        "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><meta name=\"referrer\" content=\"no-referrer\"><title>{title} · CrewBot</title></head><body style=\"font:16px system-ui,sans-serif;max-width:38rem;margin:12vh auto;padding:0 1.5rem;color:#18181b\"><h1 style=\"font-size:1.4rem\">{title}</h1><p style=\"line-height:1.6;color:#52525b\">{message}</p></body></html>"
    ))
    .into_response();
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}
