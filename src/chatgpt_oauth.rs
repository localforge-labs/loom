//! Sign in with ChatGPT for ChatGPT-plan inference in CrewBot.
//!
//! Credentials are kept in a separate owner-only file. This uses the public
//! OAuth/Responses flow documented for open-source clients, never an API key.

use crate::{AppState, Provider};
use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    response::{Html, IntoResponse, Response},
    Json,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use jsonwebtoken::{decode, decode_header, Algorithm, DecodingKey, Validation};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs::{self, OpenOptions},
    io::Write,
    path::{Path as FsPath, PathBuf},
    sync::{Mutex, OnceLock},
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tokio::sync::Mutex as AsyncMutex;
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    process::Command,
    time::timeout,
};

pub const PROVIDER_ID: &str = "crewbot-chatgpt-plan";
pub const PROVIDER_NAME: &str = "ChatGPT plan";
pub const BASE_URL: &str = "https://api.openai.com/v1";

const ISSUER: &str = "https://auth.openai.com";
const AUTHORIZE_URL: &str = "https://auth.openai.com/api/accounts/authorize";
const TOKEN_URL: &str = "https://auth.openai.com/api/accounts/oauth/token";
const JWKS_URL: &str = "https://auth.openai.com/.well-known/jwks.json";
const RESOURCE: &str = "https://api.openai.com/v1";
const DIRECT_SCOPE: &str = "chatgpt.tokens.use.direct";
const LOGIN_TIMEOUT: Duration = Duration::from_secs(300);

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
    verifier: String,
    nonce: String,
    redirect_uri: String,
    client_id: String,
    host_id: String,
    created_at: std::time::Instant,
    state: AttemptState,
    error: Option<String>,
}

static ATTEMPTS: OnceLock<Mutex<HashMap<String, Attempt>>> = OnceLock::new();
static REFRESH_LOCK: OnceLock<AsyncMutex<()>> = OnceLock::new();

fn attempts() -> &'static Mutex<HashMap<String, Attempt>> {
    ATTEMPTS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn refresh_lock() -> &'static AsyncMutex<()> {
    REFRESH_LOCK.get_or_init(|| AsyncMutex::new(()))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Credentials {
    issuer: String,
    subject: String,
    email: Option<String>,
    client_id: String,
    ext_agent_host_id: String,
    id_token: String,
    access_token: String,
    refresh_token: String,
    scopes: Vec<String>,
    expires_at: u64,
}

#[derive(Debug, Deserialize)]
struct TokenReply {
    access_token: String,
    refresh_token: Option<String>,
    id_token: Option<String>,
    scope: Option<String>,
    expires_in: u64,
}

#[derive(Debug, Deserialize)]
struct IdentityClaims {
    iss: String,
    sub: String,
    aud: Audiences,
    nonce: String,
    email: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(untagged)]
enum Audiences {
    One(String),
    Many(Vec<String>),
}

impl Audiences {
    fn contains(&self, client_id: &str) -> bool {
        match self {
            Self::One(value) => value == client_id,
            Self::Many(values) => values.iter().any(|value| value == client_id),
        }
    }
}

#[derive(Debug, Deserialize)]
struct JwkSet {
    keys: Vec<Jwk>,
}

#[derive(Debug, Deserialize)]
struct Jwk {
    kid: String,
    kty: String,
    n: String,
    e: String,
    alg: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct CallbackQuery {
    code: Option<String>,
    state: Option<String>,
    client_id: Option<String>,
    error: Option<String>,
}

pub async fn start(
    State(st): State<std::sync::Arc<AppState>>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    if crate::server::is_headless() || st.gui_runtime.lock().unwrap().is_none() {
        return Err(error(
            StatusCode::SERVICE_UNAVAILABLE,
            "ChatGPT account sign-in is available only in CrewBot's desktop app.",
        ));
    }

    let port = crate::db::env_var("CREWBOT_PORT")
        .and_then(|value| value.parse::<u16>().ok())
        .unwrap_or(8787);
    let redirect_uri = format!("http://127.0.0.1:{port}/auth/callback");
    let existing = load_credentials().ok().flatten();
    let host_id = match existing.as_ref() {
        Some(credentials) => credentials.ext_agent_host_id.clone(),
        None => load_or_create_host_id().map_err(|_| {
            error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "CrewBot could not prepare its local sign-in storage.",
            )
        })?,
    };
    let client_id = existing
        .as_ref()
        .map(|credentials| credentials.client_id.clone())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| "dynamic_agent_client".to_string());
    // UUIDs contain 16 bytes. Four independent values form a valid 64-byte
    // PKCE verifier without the mismatched copy that previously panicked and
    // closed the local HTTP connection.
    let verifier = format!(
        "{}{}{}{}",
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple(),
    );
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    let state = uuid::Uuid::new_v4().simple().to_string();
    let nonce = uuid::Uuid::new_v4().simple().to_string();
    let mut url = reqwest::Url::parse(AUTHORIZE_URL).expect("fixed ChatGPT authorize URL");
    {
        let mut query = url.query_pairs_mut();
        query
            .append_pair("client_id", &client_id)
            .append_pair("response_type", "code")
            .append_pair("redirect_uri", &redirect_uri)
            .append_pair(
                "scope",
                "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct",
            )
            .append_pair("resource", RESOURCE)
            .append_pair("state", &state)
            .append_pair("nonce", &nonce)
            .append_pair("code_challenge_method", "S256")
            .append_pair("code_challenge", &challenge)
            .append_pair("ext_agent_host_id", &host_id);
        if client_id == "dynamic_agent_client" {
            query.append_pair("agent_name_hint", "CrewBot");
        } else if let Some(credentials) = existing.as_ref() {
            query
                .append_pair("id_token_hint", &credentials.id_token)
                .append_pair(
                    "login_hint",
                    credentials.email.as_deref().unwrap_or_default(),
                );
        }
    }

    let mut pending = attempts().lock().unwrap();
    pending.retain(|_, attempt| attempt.created_at.elapsed() < Duration::from_secs(600));
    pending.insert(
        state.clone(),
        Attempt {
            verifier,
            nonce,
            redirect_uri,
            client_id,
            host_id,
            created_at: std::time::Instant::now(),
            state: AttemptState::Pending,
            error: None,
        },
    );
    Ok(Json(json!({
        "id": state,
        "url": url.as_str(),
        "timeout_seconds": LOGIN_TIMEOUT.as_secs(),
    })))
}

pub async fn status(Path(id): Path<String>) -> Json<Value> {
    let mut pending = attempts().lock().unwrap();
    let Some(attempt) = pending.get_mut(&id) else {
        return Json(json!({ "status": "expired" }));
    };
    if attempt.created_at.elapsed() >= LOGIN_TIMEOUT
        && matches!(attempt.state, AttemptState::Pending)
    {
        attempt.state = AttemptState::Expired;
        attempt.verifier.clear();
    }
    let (status, message) = match attempt.state {
        AttemptState::Pending | AttemptState::Exchanging => ("pending", None),
        AttemptState::Connected => ("connected", None),
        AttemptState::Failed => ("failed", attempt.error.clone()),
        AttemptState::Expired => (
            "expired",
            Some("Sign-in expired. Start again in CrewBot.".to_string()),
        ),
    };
    Json(json!({ "status": status, "message": message }))
}

pub async fn cancel(Path(id): Path<String>) -> Json<Value> {
    if let Some(mut attempt) = attempts().lock().unwrap().remove(&id) {
        attempt.verifier.clear();
        attempt.nonce.clear();
    }
    Json(json!({ "ok": true }))
}

pub async fn callback(
    State(st): State<std::sync::Arc<AppState>>,
    Query(query): Query<CallbackQuery>,
) -> Response {
    let Some(state) = query.state.as_deref() else {
        return callback_page(false);
    };
    let attempt = {
        let mut pending = attempts().lock().unwrap();
        let Some(attempt) = pending.get_mut(state) else {
            return callback_page(false);
        };
        if attempt.created_at.elapsed() >= LOGIN_TIMEOUT
            || !matches!(attempt.state, AttemptState::Pending)
        {
            attempt.state = AttemptState::Expired;
            attempt.verifier.clear();
            return callback_page(false);
        }
        if query.error.is_some() {
            attempt.state = AttemptState::Failed;
            attempt.verifier.clear();
            attempt.error = Some("ChatGPT sign-in was not approved.".into());
            return callback_page(false);
        }
        let Some(code) = query.code.as_deref().filter(|code| !code.trim().is_empty()) else {
            attempt.state = AttemptState::Failed;
            attempt.verifier.clear();
            attempt.error = Some("ChatGPT returned no authorization code.".into());
            return callback_page(false);
        };
        if let Some(returned_client_id) = query.client_id.as_deref() {
            if attempt.client_id != "dynamic_agent_client"
                && returned_client_id != attempt.client_id
            {
                attempt.state = AttemptState::Failed;
                attempt.verifier.clear();
                attempt.error = Some("ChatGPT returned a different registered account.".into());
                return callback_page(false);
            }
        } else if attempt.client_id == "dynamic_agent_client" {
            attempt.state = AttemptState::Failed;
            attempt.verifier.clear();
            attempt.error = Some("ChatGPT did not finish app registration.".into());
            return callback_page(false);
        }
        attempt.state = AttemptState::Exchanging;
        (attempt.clone(), code.to_string(), query.client_id.clone())
    };

    let (attempt, code, returned_client_id) = attempt;
    let issued_client_id = if attempt.client_id == "dynamic_agent_client" {
        returned_client_id.unwrap_or_default()
    } else {
        attempt.client_id.clone()
    };
    if issued_client_id.is_empty() || issued_client_id == "dynamic_agent_client" {
        mark_failed(state, "ChatGPT did not provide a registered client ID.");
        return callback_page(false);
    }
    let token_result = exchange_code(&attempt, &issued_client_id, &code).await;
    let token_reply = match token_result {
        Ok(tokens) => tokens,
        Err(message) => {
            mark_failed(state, &message);
            return callback_page(false);
        }
    };
    let scopes = token_reply
        .scope
        .as_deref()
        .unwrap_or_default()
        .split_whitespace()
        .map(str::to_string)
        .collect::<Vec<_>>();
    if !scopes.iter().any(|scope| scope == DIRECT_SCOPE) {
        mark_failed(
            state,
            "This ChatGPT account did not grant plan-based model access.",
        );
        return callback_page(false);
    }
    let Some(id_token) = token_reply
        .id_token
        .as_deref()
        .filter(|value| !value.is_empty())
    else {
        mark_failed(state, "ChatGPT returned no identity token.");
        return callback_page(false);
    };
    let identity = match verify_identity(id_token, &issued_client_id, &attempt.nonce).await {
        Ok(identity) => identity,
        Err(message) => {
            mark_failed(state, &message);
            return callback_page(false);
        }
    };
    let refresh_token = token_reply.refresh_token.unwrap_or_default();
    if refresh_token.is_empty() {
        mark_failed(state, "ChatGPT did not return a refresh token.");
        return callback_page(false);
    }
    if let Ok(Some(existing)) = load_credentials() {
        if existing.subject != identity.sub {
            mark_failed(
                state,
                "This CrewBot connection is already linked to another ChatGPT account. Disconnect it first.",
            );
            return callback_page(false);
        }
    }

    let now = unix_now();
    let credentials = Credentials {
        issuer: identity.iss,
        subject: identity.sub,
        email: identity.email,
        client_id: issued_client_id,
        ext_agent_host_id: attempt.host_id,
        id_token: id_token.to_string(),
        access_token: token_reply.access_token,
        refresh_token,
        scopes,
        expires_at: now.saturating_add(token_reply.expires_in),
    };
    {
        // Keep cancellation and credential persistence ordered. If the user
        // cancels while the token exchange is in flight, discard its result.
        let mut pending = attempts().lock().unwrap();
        let Some(current) = pending.get_mut(state) else {
            return callback_page(false);
        };
        if current.created_at.elapsed() >= LOGIN_TIMEOUT {
            current.state = AttemptState::Expired;
            current.verifier.clear();
            current.nonce.clear();
            return callback_page(false);
        }
        if !matches!(current.state, AttemptState::Exchanging) {
            return callback_page(false);
        }
        if save_credentials(&credentials).is_err() {
            current.state = AttemptState::Failed;
            current.verifier.clear();
            current.nonce.clear();
            current.error = Some("CrewBot could not save the ChatGPT sign-in.".to_string());
            return callback_page(false);
        }
        if let Err(message) = save_provider(&st, Vec::new()) {
            let _ = remove_credentials();
            current.state = AttemptState::Failed;
            current.verifier.clear();
            current.nonce.clear();
            current.error = Some(message);
            return callback_page(false);
        }
        current.state = AttemptState::Connected;
        current.verifier.clear();
        current.nonce.clear();
    }
    callback_page(true)
}

async fn exchange_code(
    attempt: &Attempt,
    client_id: &str,
    code: &str,
) -> Result<TokenReply, String> {
    let response = reqwest::Client::new()
        .post(TOKEN_URL)
        .timeout(Duration::from_secs(25))
        .form(&[
            ("grant_type", "authorization_code"),
            ("client_id", client_id),
            ("code", code),
            ("code_verifier", attempt.verifier.as_str()),
            ("redirect_uri", attempt.redirect_uri.as_str()),
            ("resource", RESOURCE),
        ])
        .send()
        .await
        .map_err(|_| "CrewBot could not reach ChatGPT to finish sign-in.".to_string())?;
    let status = response.status();
    if !status.is_success() {
        return Err(format!(
            "ChatGPT token exchange failed (HTTP {}).",
            status.as_u16()
        ));
    }
    response
        .json::<TokenReply>()
        .await
        .map_err(|_| "ChatGPT returned an unreadable token response.".to_string())
}

async fn verify_identity(
    id_token: &str,
    client_id: &str,
    nonce: &str,
) -> Result<IdentityClaims, String> {
    let header = decode_header(id_token)
        .map_err(|_| "ChatGPT returned an invalid identity token.".to_string())?;
    if header.alg != Algorithm::RS256 {
        return Err("ChatGPT used an unsupported identity-token signature.".into());
    }
    let kid = header
        .kid
        .as_deref()
        .ok_or_else(|| "ChatGPT's identity token has no signing key ID.".to_string())?;
    let jwks = reqwest::Client::new()
        .get(JWKS_URL)
        .timeout(Duration::from_secs(15))
        .send()
        .await
        .map_err(|_| "CrewBot could not verify ChatGPT's identity token.".to_string())?
        .error_for_status()
        .map_err(|_| "CrewBot could not verify ChatGPT's identity token.".to_string())?
        .json::<JwkSet>()
        .await
        .map_err(|_| "CrewBot could not read ChatGPT's signing keys.".to_string())?;
    let key = jwks
        .keys
        .iter()
        .find(|key| {
            key.kid == kid
                && key.kty == "RSA"
                && key.alg.as_deref().is_none_or(|alg| alg == "RS256")
        })
        .ok_or_else(|| "ChatGPT's signing key was not found.".to_string())?;
    let decoding_key = DecodingKey::from_rsa_components(&key.n, &key.e)
        .map_err(|_| "ChatGPT's signing key was invalid.".to_string())?;
    let mut validation = Validation::new(Algorithm::RS256);
    validation.set_issuer(&[ISSUER]);
    validation.set_audience(&[client_id]);
    validation.set_required_spec_claims(&["iss", "sub", "aud", "exp"]);
    let claims = decode::<IdentityClaims>(id_token, &decoding_key, &validation)
        .map_err(|_| "ChatGPT's identity token could not be validated.".to_string())?
        .claims;
    if claims.iss != ISSUER || !claims.aud.contains(client_id) || claims.nonce != nonce {
        return Err("ChatGPT's identity did not match this sign-in attempt.".into());
    }
    Ok(claims)
}

pub fn account_status() -> Value {
    match load_credentials() {
        Ok(Some(credentials)) => json!({
            "connected": true,
            "email": credentials.email,
            "provider_id": PROVIDER_ID,
        }),
        _ => json!({ "connected": false, "email": null, "provider_id": PROVIDER_ID }),
    }
}

pub fn is_connected() -> bool {
    load_credentials().ok().flatten().is_some()
}

/// Read ChatGPT plan limits through Codex App Server's supported account RPC.
/// CrewBot's direct ChatGPT sign-in remains available for chat inference, while
/// the local Codex runtime owns the separate account session used for limits.
pub async fn usage() -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let (payload, account) = codex_app_server_rate_limits()
        .await
        .map_err(|message| error(StatusCode::SERVICE_UNAVAILABLE, &message))?;
    if account
        .get("type")
        .and_then(Value::as_str)
        .is_none_or(|account_type| account_type != "chatgpt")
    {
        return Err(error(
            StatusCode::SERVICE_UNAVAILABLE,
            "The local Codex runtime is not signed in with a ChatGPT account. Sign in to Codex with the same account you use for CrewBot, then refresh Usage.",
        ));
    }
    if payload.get("rateLimits").is_none_or(Value::is_null)
        && payload
            .get("rateLimitsByLimitId")
            .and_then(Value::as_object)
            .is_none_or(|limits| limits.is_empty())
    {
        return Err(error(
            StatusCode::SERVICE_UNAVAILABLE,
            "The local Codex runtime is signed in, but the account did not return ChatGPT plan limits. Confirm the ChatGPT plan supports Codex usage, then refresh Usage.",
        ));
    }
    Ok(Json(normalize_codex_rate_limits(
        &payload,
        account.get("planType"),
    )))
}

async fn codex_app_server_rate_limits() -> Result<(Value, Value), String> {
    let command = codex_app_server_command();
    let mut child = Command::new(command)
        .arg("app-server")
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .map_err(|source| {
            if source.kind() == std::io::ErrorKind::NotFound {
                "CrewBot could not find a Codex App Server runtime. It checks `codex` on PATH and the OpenBot-managed runtime on Linux. If neither is available, install Codex CLI, sign in with the same ChatGPT account, then refresh Usage. CrewBot's Providers & Agents sign-in remains separate and can still be used for chat.".to_string()
            } else {
                "CrewBot could not start Codex App Server. Check that the local Codex runtime is available to CrewBot, then refresh Usage.".to_string()
            }
        })?;
    let Some(mut stdin) = child.stdin.take() else {
        let _ = child.kill().await;
        return Err("Codex App Server did not open its input stream. Check the local Codex runtime, then refresh Usage.".into());
    };
    let Some(stdout) = child.stdout.take() else {
        let _ = child.kill().await;
        return Err("Codex App Server did not open its response stream. Check the local Codex runtime, then refresh Usage.".into());
    };
    let mut reader = BufReader::new(stdout);

    if let Err(message) = send_app_server_message(
        &mut stdin,
        &json!({
            "method": "initialize",
            "id": 0,
            "params": {
                "clientInfo": {
                    "name": "crewbot",
                    "title": "CrewBot",
                    "version": env!("CARGO_PKG_VERSION"),
                }
            }
        }),
    )
    .await
    {
        let _ = child.kill().await;
        return Err(message);
    }
    let initialize = match timeout(
        Duration::from_secs(15),
        read_app_server_response(&mut reader, 0),
    )
    .await
    {
        Ok(Ok(result)) => result,
        Ok(Err(message)) => {
            let _ = child.kill().await;
            return Err(message);
        }
        Err(_) => {
            let _ = child.kill().await;
            return Err(
                "Codex App Server did not finish starting. Update the local Codex runtime and try again."
                    .into(),
            );
        }
    };
    let _ = initialize;

    if let Err(message) = send_app_server_message(
        &mut stdin,
        &json!({ "method": "initialized", "params": {} }),
    )
    .await
    {
        let _ = child.kill().await;
        return Err(message);
    }
    if let Err(message) = send_app_server_message(
        &mut stdin,
        &json!({ "method": "account/read", "id": 1, "params": { "refreshToken": true } }),
    )
    .await
    {
        let _ = child.kill().await;
        return Err(message);
    }
    let account_result = match timeout(
        Duration::from_secs(20),
        read_app_server_response(&mut reader, 1),
    )
    .await
    {
        Ok(Ok(result)) => result,
        Ok(Err(message)) => {
            let _ = child.kill().await;
            return Err(message);
        }
        Err(_) => {
            let _ = child.kill().await;
            return Err("Codex could not check its ChatGPT sign-in. Sign in to Codex with the same ChatGPT account, then refresh Usage.".into());
        }
    };
    let account = account_result
        .get("account")
        .filter(|account| account.is_object())
        .cloned()
        .unwrap_or(Value::Null);

    if let Err(message) = send_app_server_message(
        &mut stdin,
        &json!({ "method": "account/rateLimits/read", "id": 2 }),
    )
    .await
    {
        let _ = child.kill().await;
        return Err(message);
    }
    let response = match timeout(
        Duration::from_secs(20),
        read_app_server_response(&mut reader, 2),
    )
    .await
    {
        Ok(Ok(result)) => result,
        Ok(Err(message)) => {
            let _ = child.kill().await;
            return Err(message);
        }
        Err(_) => {
            let _ = child.kill().await;
            return Err("Codex could not read ChatGPT plan limits. Sign in to Codex with the same ChatGPT account, then refresh Usage.".into());
        }
    };
    let _ = child.kill().await;
    Ok((response, account))
}

fn codex_app_server_command() -> std::ffi::OsString {
    if let Some(command) = std::env::var_os("CREWBOT_CODEX_CLI").filter(|value| !value.is_empty()) {
        return command;
    }
    if let Some(command) = codex_on_path() {
        return command.into_os_string();
    }
    #[cfg(target_os = "linux")]
    if let Some(command) = openbot_managed_codex() {
        return command.into_os_string();
    }
    "codex".into()
}

fn codex_on_path() -> Option<PathBuf> {
    let executable = if cfg!(windows) { "codex.exe" } else { "codex" };
    std::env::var_os("PATH")
        .into_iter()
        .flat_map(|path| std::env::split_paths(&path).collect::<Vec<_>>())
        .map(|directory| directory.join(executable))
        .find(|candidate| candidate.is_file())
}

#[cfg(target_os = "linux")]
fn openbot_managed_codex() -> Option<PathBuf> {
    let config_home = std::env::var_os("XDG_CONFIG_HOME")
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .or_else(|| {
            std::env::var_os("HOME")
                .map(PathBuf::from)
                .map(|home| home.join(".config"))
        })?;
    let platform = match std::env::consts::ARCH {
        "x86_64" => "linux-x64",
        "aarch64" => "linux-arm64",
        _ => return None,
    };
    let versions_dir = config_home
        .join("OpenBot")
        .join("provider-runtimes")
        .join("codex")
        .join(platform);
    let mut candidates = fs::read_dir(versions_dir)
        .ok()?
        .filter_map(Result::ok)
        .filter_map(|entry| {
            let executable = entry.path().join("bin").join("codex");
            if !executable.is_file() {
                return None;
            }
            let package = fs::read_to_string(entry.path().join("codex-package.json")).ok();
            let version = package
                .as_deref()
                .and_then(|contents| serde_json::from_str::<Value>(contents).ok())
                .and_then(|metadata| {
                    metadata
                        .get("version")
                        .and_then(Value::as_str)
                        .map(str::to_owned)
                })
                .unwrap_or_else(|| entry.file_name().to_string_lossy().into_owned());
            Some((codex_version_key(&version), executable))
        })
        .collect::<Vec<_>>();
    candidates.sort_by_key(|(version, _)| *version);
    candidates.pop().map(|(_, executable)| executable)
}

#[cfg(target_os = "linux")]
fn codex_version_key(version: &str) -> [u64; 3] {
    let mut parts = version.split('.').take(3).map(|part| {
        part.chars()
            .take_while(char::is_ascii_digit)
            .collect::<String>()
            .parse::<u64>()
            .unwrap_or_default()
    });
    [
        parts.next().unwrap_or_default(),
        parts.next().unwrap_or_default(),
        parts.next().unwrap_or_default(),
    ]
}

async fn send_app_server_message(
    stdin: &mut tokio::process::ChildStdin,
    message: &Value,
) -> Result<(), String> {
    let mut encoded = serde_json::to_vec(message)
        .map_err(|_| "CrewBot could not prepare the Codex App Server request.".to_string())?;
    encoded.push(b'\n');
    stdin
        .write_all(&encoded)
        .await
        .map_err(|_| "CrewBot could not send a request to Codex App Server.".to_string())?;
    stdin
        .flush()
        .await
        .map_err(|_| "CrewBot could not send a request to Codex App Server.".to_string())
}

async fn read_app_server_response(
    reader: &mut BufReader<tokio::process::ChildStdout>,
    expected_id: u64,
) -> Result<Value, String> {
    loop {
        let mut line = String::new();
        let bytes = reader
            .read_line(&mut line)
            .await
            .map_err(|_| "CrewBot could not read Codex App Server's response.".to_string())?;
        if bytes == 0 {
            return Err("Codex App Server closed before returning plan usage. Sign in to Codex with the same ChatGPT account, then refresh Usage.".into());
        }
        let message: Value = serde_json::from_str(&line)
            .map_err(|_| "Codex App Server returned an unreadable response.".to_string())?;
        if message.get("id").and_then(Value::as_u64) != Some(expected_id) {
            continue;
        }
        if message.get("error").is_some_and(|value| !value.is_null()) {
            return Err("Codex could not read ChatGPT plan limits. Sign in to Codex with the same ChatGPT account, then refresh Usage.".into());
        }
        return message
            .get("result")
            .cloned()
            .ok_or_else(|| "Codex App Server returned no plan-usage details.".into());
    }
}

fn normalize_codex_rate_limits(payload: &Value, account_plan_type: Option<&Value>) -> Value {
    let rate_limits_by_id = payload
        .get("rateLimitsByLimitId")
        .and_then(Value::as_object);
    let snapshot = payload
        .get("rateLimits")
        .filter(|value| value.is_object())
        .or_else(|| rate_limits_by_id.and_then(|limits| limits.get("codex")))
        .or_else(|| rate_limits_by_id.and_then(|limits| limits.values().next()))
        .unwrap_or(&Value::Null);
    let reached = snapshot
        .get("rateLimitReachedType")
        .cloned()
        .unwrap_or(Value::Null);
    let additional = rate_limits_by_id
        .map(|limits| {
            limits
                .iter()
                .filter(|(id, _)| {
                    Some(id.as_str()) != snapshot.get("limitId").and_then(Value::as_str)
                })
                .map(|(id, value)| {
                    let label = value.get("limitName").cloned().unwrap_or(Value::Null);
                    json!({
                        "metered_feature": id,
                        "limit_name": label,
                        "rate_limit": normalize_rate_limit_snapshot(value),
                    })
                })
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let credits = snapshot.get("credits").map(|credits| {
        json!({
            "has_credits": credits.get("hasCredits"),
            "unlimited": credits.get("unlimited"),
            "balance": credits.get("balance"),
        })
    });
    let spend_control = snapshot.get("individualLimit").map(|limit| {
        json!({
            "individual_limit": {
                "used": limit.get("used"),
                "limit": limit.get("limit"),
                "remaining_percent": limit.get("remainingPercent"),
                "unit": limit.get("unit"),
                "reset_at": limit.get("resetsAt"),
            }
        })
    });
    let reset_credits = payload
        .get("rateLimitResetCredits")
        .map(|credits| json!({ "available_count": credits.get("availableCount") }));

    json!({
        "connected": true,
        "plan_type": snapshot.get("planType").filter(|value| !value.is_null()).or(account_plan_type),
        "rate_limit": normalize_rate_limit_snapshot(snapshot),
        "credits": credits,
        "spend_control": spend_control,
        "additional_rate_limits": additional,
        "rate_limit_reset_credits": reset_credits,
        "rate_limit_reached_type": reached,
        "ordinary_usage_allowed": payload.get("ordinaryUsageAllowed"),
        "checked_at": unix_now(),
    })
}

fn normalize_rate_limit_snapshot(snapshot: &Value) -> Value {
    let reached = snapshot
        .get("rateLimitReachedType")
        .cloned()
        .unwrap_or(Value::Null);
    json!({
        "limit_reached": !reached.is_null(),
        "primary_window": normalize_rate_limit_window(snapshot.get("primary")),
        "secondary_window": normalize_rate_limit_window(snapshot.get("secondary")),
    })
}

fn normalize_rate_limit_window(window: Option<&Value>) -> Value {
    let Some(window) = window.filter(|window| !window.is_null()) else {
        return Value::Null;
    };
    let window_minutes = window.get("windowDurationMins").and_then(Value::as_i64);
    let reset_at = window.get("resetsAt").and_then(Value::as_i64);
    let reset_after_seconds = reset_at.map(|reset_at| (reset_at - unix_now() as i64).max(0));
    json!({
        "used_percent": window.get("usedPercent"),
        "window_minutes": window_minutes,
        "limit_window_seconds": window_minutes.map(|minutes| minutes.saturating_mul(60)),
        "reset_at": reset_at,
        "reset_after_seconds": reset_after_seconds,
    })
}

pub async fn disconnect(
    State(st): State<std::sync::Arc<AppState>>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let mut config = st.config.lock().unwrap();
    let previous = config.clone();
    if let Some(provider) = config
        .providers
        .iter_mut()
        .find(|provider| provider.id == PROVIDER_ID)
    {
        provider.models.clear();
    }
    let updated = config.clone();
    drop(config);
    if crate::save_config(&updated).is_err() {
        *st.config.lock().unwrap() = previous;
        return Err(error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "CrewBot could not update provider settings.",
        ));
    }
    if remove_credentials().is_err() {
        let rollback_result = crate::save_config(&previous);
        *st.config.lock().unwrap() = previous;
        if rollback_result.is_err() {
            return Err(error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "CrewBot could not remove the saved ChatGPT sign-in or restore provider settings.",
            ));
        }
        return Err(error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "CrewBot could not remove the saved ChatGPT sign-in.",
        ));
    }
    Ok(Json(json!({ "connected": false })))
}

pub async fn fetch_models() -> Result<Vec<String>, String> {
    let token = access_token().await?;
    let response = reqwest::Client::new()
        .get(format!("{BASE_URL}/models"))
        .bearer_auth(token)
        .timeout(Duration::from_secs(25))
        .send()
        .await
        .map_err(|_| "CrewBot could not retrieve the ChatGPT model list.".to_string())?;
    let status = response.status();
    if !status.is_success() {
        return Err(format!(
            "ChatGPT model list request failed (HTTP {}).",
            status.as_u16()
        ));
    }
    let body: Value = response
        .json()
        .await
        .map_err(|_| "ChatGPT returned an unreadable model list.".to_string())?;
    let mut seen = std::collections::HashSet::new();
    let models = body
        .get("models")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|model| model.get("visibility").and_then(Value::as_str) == Some("list"))
        .filter_map(|model| {
            model
                .get("slug")
                .and_then(Value::as_str)
                .filter(|slug| seen.insert((*slug).to_string()))
                .map(str::to_string)
        })
        .collect::<Vec<_>>();
    Ok(models.into_iter().take(300).collect())
}

pub async fn access_token() -> Result<String, String> {
    let credentials = load_credentials()
        .map_err(|_| "CrewBot could not read the saved ChatGPT sign-in.".to_string())?
        .ok_or_else(|| "Connect a ChatGPT account in Providers & Agents first.".to_string())?;
    if credentials.expires_at > unix_now().saturating_add(60) {
        return Ok(credentials.access_token);
    }
    let _guard = refresh_lock().lock().await;
    let credentials = load_credentials()
        .map_err(|_| "CrewBot could not read the saved ChatGPT sign-in.".to_string())?
        .ok_or_else(|| "Connect a ChatGPT account in Providers & Agents first.".to_string())?;
    if credentials.expires_at > unix_now().saturating_add(60) {
        return Ok(credentials.access_token);
    }
    if !credentials.scopes.iter().any(|scope| scope == DIRECT_SCOPE) {
        return Err("The saved ChatGPT sign-in does not include plan-based model access. Reconnect it in Providers & Agents.".into());
    }
    let response = reqwest::Client::new()
        .post(TOKEN_URL)
        .timeout(Duration::from_secs(25))
        .form(&[
            ("grant_type", "refresh_token"),
            ("client_id", credentials.client_id.as_str()),
            ("refresh_token", credentials.refresh_token.as_str()),
            ("resource", RESOURCE),
        ])
        .send()
        .await
        .map_err(|_| {
            "CrewBot could not refresh the ChatGPT sign-in. Reconnect it in Providers & Agents."
                .to_string()
        })?;
    let status = response.status();
    if !status.is_success() {
        return Err(format!(
            "ChatGPT sign-in expired (HTTP {}). Reconnect it in Providers & Agents.",
            status.as_u16()
        ));
    }
    let tokens = response
        .json::<TokenReply>()
        .await
        .map_err(|_| "ChatGPT returned an unreadable token-refresh response.".to_string())?;
    if tokens.access_token.is_empty() {
        return Err(
            "ChatGPT did not return an access token. Reconnect it in Providers & Agents.".into(),
        );
    }
    let refreshed = Credentials {
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token.unwrap_or(credentials.refresh_token),
        expires_at: unix_now().saturating_add(tokens.expires_in),
        scopes: tokens
            .scope
            .map(|scope| scope.split_whitespace().map(str::to_string).collect())
            .unwrap_or(credentials.scopes.clone()),
        ..credentials
    };
    if !refreshed.scopes.iter().any(|scope| scope == DIRECT_SCOPE) {
        return Err("ChatGPT no longer permits plan-based model access. Reconnect the account in Providers & Agents.".into());
    }
    save_credentials(&refreshed)
        .map_err(|_| "CrewBot could not safely save the refreshed ChatGPT sign-in.".to_string())?;
    Ok(refreshed.access_token)
}

fn save_provider(st: &std::sync::Arc<AppState>, models: Vec<String>) -> Result<(), String> {
    let (updated, previous) = {
        let mut config = st.config.lock().unwrap();
        let previous = config.clone();
        if let Some(provider) = config
            .providers
            .iter_mut()
            .find(|provider| provider.id == PROVIDER_ID)
        {
            provider.name = PROVIDER_NAME.into();
            provider.base_url = BASE_URL.into();
            provider.api_key.clear();
            provider.models = models;
        } else {
            config.providers.push(Provider {
                id: PROVIDER_ID.into(),
                name: PROVIDER_NAME.into(),
                base_url: BASE_URL.into(),
                api_key: String::new(),
                models,
            });
        }
        (config.clone(), previous)
    };
    if crate::save_config(&updated).is_err() {
        *st.config.lock().unwrap() = previous;
        return Err("CrewBot could not save the ChatGPT provider. Try connecting again.".into());
    }
    Ok(())
}

fn mark_failed(state: &str, message: &str) {
    if let Some(attempt) = attempts().lock().unwrap().get_mut(state) {
        attempt.state = AttemptState::Failed;
        attempt.verifier.clear();
        attempt.nonce.clear();
        attempt.error = Some(message.to_string());
    }
}

fn callback_page(success: bool) -> Response {
    let (title, message) = if success {
        ("ChatGPT connected", "Return to CrewBot to choose a model.")
    } else {
        (
            "ChatGPT sign-in not completed",
            "Return to CrewBot and check the connection status, then try again if needed.",
        )
    };
    Html(format!(
        "<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>{title}</title><body style=\"font:16px system-ui;max-width:34rem;margin:12vh auto;padding:1.5rem;color:#18181b\"><h1>{title}</h1><p>{message}</p></body></html>"
    ))
    .into_response()
}

fn load_credentials() -> std::io::Result<Option<Credentials>> {
    let path = credentials_path();
    match fs::read(&path) {
        Ok(bytes) => serde_json::from_slice(&bytes)
            .map(Some)
            .map_err(|error| std::io::Error::new(std::io::ErrorKind::InvalidData, error)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

fn save_credentials(credentials: &Credentials) -> std::io::Result<()> {
    let bytes = serde_json::to_vec(credentials)
        .map_err(|error| std::io::Error::new(std::io::ErrorKind::InvalidData, error))?;
    atomic_secret_write(&credentials_path(), &bytes)
}

fn remove_credentials() -> std::io::Result<()> {
    match fs::remove_file(credentials_path()) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error),
    }
}

fn load_or_create_host_id() -> std::io::Result<String> {
    let path = host_id_path();
    if let Ok(value) = fs::read_to_string(&path) {
        if value.trim().starts_with("urn:uuid:") {
            return Ok(value.trim().to_string());
        }
    }
    let value = format!("urn:uuid:{}", uuid::Uuid::new_v4());
    atomic_secret_write(&path, value.as_bytes())?;
    Ok(value)
}

fn atomic_secret_write(path: &FsPath, bytes: &[u8]) -> std::io::Result<()> {
    let parent = path.parent().unwrap_or_else(|| FsPath::new("."));
    fs::create_dir_all(parent)?;
    let temp = parent.join(format!(
        ".{}.{}.tmp",
        path.file_name().unwrap_or_default().to_string_lossy(),
        uuid::Uuid::new_v4().simple()
    ));
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(&temp)?;
    let result = (|| {
        file.write_all(bytes)?;
        file.sync_all()?;
        fs::rename(&temp, path)?;
        #[cfg(unix)]
        fs::set_permissions(path, fs::Permissions::from_mode(0o600))?;
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result
}

#[cfg(unix)]
use std::os::unix::fs::PermissionsExt;

fn credentials_path() -> PathBuf {
    crate::db::config_dir().join("chatgpt-plan.json")
}

fn host_id_path() -> PathBuf {
    crate::db::config_dir().join("chatgpt-host-id")
}

fn unix_now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

fn error(status: StatusCode, message: &str) -> (StatusCode, Json<Value>) {
    (status, Json(json!({ "error": message })))
}
