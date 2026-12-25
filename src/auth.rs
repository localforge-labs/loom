//! Cloud account status endpoints. Sign-in and account management are handled
//! by the account service configured for this build.

use crate::{db, routes::ApiError, AppState};
use axum::{
    extract::{Path, State},
    http::StatusCode,
    Json,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::sync::Arc;
use std::time::{Duration, Instant};
use std::{fs, io::BufReader, path::PathBuf};

pub(crate) const NEON_AUTH_URL: &str =
    "https://ep-lucky-union-biycx2no.neonauth.c-5.ap-southeast-1.aws.neon.tech/neondb/auth";

fn cookie_path() -> PathBuf {
    let config_dir = db::config_dir();
    let current = config_dir.join("account-session-cookies.json");
    let previous = config_dir.join("neon-session-cookies.json");
    if !current.exists() && previous.exists() {
        if let Err(error) = fs::rename(&previous, &current) {
            eprintln!(
                "Could not rename the previous account session file {} to {}: {error}",
                previous.display(),
                current.display()
            );
            return previous;
        }
    }
    current
}

pub fn load_cookie_store() -> anyhow::Result<Arc<reqwest_cookie_store::CookieStoreMutex>> {
    let store = match fs::File::open(cookie_path()) {
        // The `CookieStore::load_json` compatibility method reads the old
        // line-oriented format. The session file is standard cookie-store
        // JSON (an array), so use the matching serde module instead.
        Ok(file) => cookie_store::serde::json::load(BufReader::new(file))
            .map_err(|error| anyhow::anyhow!(error.to_string()))?,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            cookie_store::CookieStore::default()
        }
        Err(error) => return Err(error.into()),
    };
    Ok(Arc::new(reqwest_cookie_store::CookieStoreMutex::new(store)))
}

fn save_cookie_store(st: &AppState) -> Result<(), ApiError> {
    use std::io::Write;
    let path = cookie_path();
    fs::create_dir_all(db::config_dir())
        .map_err(|e| auth_error(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    let temp = path.with_extension("json.tmp");
    let mut file = fs::OpenOptions::new()
        .create(true)
        .truncate(true)
        .write(true)
        .open(&temp)
        .map_err(|e| auth_error(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    let store = st.auth_cookie_store.lock().map_err(|_| {
        auth_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "The session store is unavailable.",
        )
    })?;
    cookie_store::serde::json::save(&store, &mut file)
        .map_err(|e| auth_error(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    file.flush()
        .map_err(|e| auth_error(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&temp, fs::Permissions::from_mode(0o600))
            .map_err(|e| auth_error(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    }
    fs::rename(temp, path)
        .map_err(|e| auth_error(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    Ok(())
}

#[derive(Deserialize)]
pub struct SignInInput {
    email: String,
    password: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    image: Option<String>,
}

#[derive(Deserialize)]
pub struct ProfileUpdateInput {
    name: String,
    image: String,
}

fn auth_error(status: StatusCode, message: impl Into<String>) -> ApiError {
    ApiError(status, message.into())
}

pub struct ExternalOAuthHandoff {
    pub verifier: Option<String>,
    pub expires_at: Instant,
    pub expected_account_id: Option<String>,
}

#[derive(Deserialize)]
pub struct OAuthHandoffInput {
    state: String,
}

#[derive(Deserialize)]
pub struct OAuthHandoffCompleteInput {
    state: String,
    verifier: String,
}

fn valid_handoff_state(state: &str) -> bool {
    state.len() == 36
        && state
            .chars()
            .all(|character| character.is_ascii_hexdigit() || character == '-')
}

fn valid_profile_image(image: &str) -> bool {
    image.len() <= 120_000
        && (image.starts_with("data:image/")
            || reqwest::Url::parse(image).is_ok_and(|url| url.scheme() == "https"))
}

pub async fn begin_external_oauth_handoff(
    State(st): State<Arc<AppState>>,
    Json(input): Json<OAuthHandoffInput>,
) -> Result<Json<Value>, ApiError> {
    if !valid_handoff_state(&input.state) {
        return Err(auth_error(
            StatusCode::BAD_REQUEST,
            "Google sign-in could not start. Please try again.",
        ));
    }
    let now = Instant::now();
    let mut handoffs = st.pending_auth_handoffs.lock().map_err(|_| {
        auth_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Google sign-in is temporarily unavailable.",
        )
    })?;
    handoffs.retain(|_, handoff| handoff.expires_at > now);
    if handoffs.len() >= 8 {
        return Err(auth_error(
            StatusCode::TOO_MANY_REQUESTS,
            "Too many Google sign-in attempts are waiting. Please try again shortly.",
        ));
    }
    handoffs.insert(
        input.state,
        ExternalOAuthHandoff {
            verifier: None,
            expires_at: now + Duration::from_secs(300),
            expected_account_id: None,
        },
    );
    Ok(Json(json!({ "ok": true })))
}

pub async fn start_external_google_oauth(
    State(st): State<Arc<AppState>>,
    Json(input): Json<OAuthHandoffInput>,
) -> Result<Json<Value>, ApiError> {
    if !valid_handoff_state(&input.state) {
        return Err(auth_error(
            StatusCode::BAD_REQUEST,
            "Google sign-in could not start. Please try again.",
        ));
    }
    let now = Instant::now();
    let handoff_exists = st
        .pending_auth_handoffs
        .lock()
        .map_err(|_| {
            auth_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Google sign-in is temporarily unavailable.",
            )
        })?
        .get(&input.state)
        .is_some_and(|handoff| handoff.expires_at > now);
    if !handoff_exists {
        return Err(auth_error(
            StatusCode::NOT_FOUND,
            "Google sign-in expired. Please try again.",
        ));
    }

    let origin = crate::server::app_origin();
    let callback_url = format!("{origin}/#/auth/google-callback?state={}", input.state);
    let response = st
        .auth_client
        .post(format!("{NEON_AUTH_URL}/sign-in/social"))
        .header("Origin", crate::server::neon_auth_origin())
        .json(&json!({
            "provider": "google",
            "callbackURL": callback_url,
            "disableRedirect": true,
        }))
        .send()
        .await
        .map_err(|_| {
            auth_error(
                StatusCode::BAD_GATEWAY,
                "Could not reach the account service to start Google sign-in.",
            )
        })?;
    let status = response.status();
    let data: Value = response.json().await.unwrap_or(Value::Null);
    if !status.is_success() || data.get("error").is_some() {
        let message = data
            .get("message")
            .and_then(Value::as_str)
            .or_else(|| data.get("error").and_then(Value::as_str))
            .unwrap_or("Google sign-in could not start. Please try again.");
        return Err(auth_error(StatusCode::BAD_GATEWAY, message));
    }
    let Some(url) = data.get("url").and_then(Value::as_str) else {
        return Err(auth_error(
            StatusCode::BAD_GATEWAY,
            "Google sign-in did not return a browser link.",
        ));
    };
    save_cookie_store(&st)?;
    Ok(Json(json!({ "url": url })))
}

pub async fn start_external_google_link(
    State(st): State<Arc<AppState>>,
    Json(input): Json<OAuthHandoffInput>,
) -> Result<Json<Value>, ApiError> {
    if !valid_handoff_state(&input.state) {
        return Err(auth_error(
            StatusCode::BAD_REQUEST,
            "Google linking could not start. Please try again.",
        ));
    }
    let account = current_account(&st).await?;
    let Some(account_id) = account.get("id").and_then(Value::as_str) else {
        return Err(auth_error(
            StatusCode::UNAUTHORIZED,
            "Sign in with your existing CrewBot account before connecting Google.",
        ));
    };
    if account
        .get("linked_providers")
        .and_then(Value::as_array)
        .is_some_and(|providers| providers.iter().any(|provider| provider == "google"))
    {
        return Err(auth_error(
            StatusCode::CONFLICT,
            "Google is already connected to this CrewBot account.",
        ));
    }

    let now = Instant::now();
    {
        let mut handoffs = st.pending_auth_handoffs.lock().map_err(|_| {
            auth_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Google linking is temporarily unavailable.",
            )
        })?;
        handoffs.retain(|_, handoff| handoff.expires_at > now);
        if handoffs.len() >= 8 {
            return Err(auth_error(
                StatusCode::TOO_MANY_REQUESTS,
                "Too many Google sign-in attempts are waiting. Please try again shortly.",
            ));
        }
        handoffs.insert(
            input.state.clone(),
            ExternalOAuthHandoff {
                verifier: None,
                expires_at: now + Duration::from_secs(300),
                expected_account_id: Some(account_id.to_string()),
            },
        );
    }

    let origin = crate::server::app_origin();
    let callback_url = format!(
        "{origin}/#/auth/google-callback?state={}&mode=link",
        input.state
    );
    let response = st
        .auth_client
        .post(format!("{NEON_AUTH_URL}/link-social"))
        .header("Origin", crate::server::neon_auth_origin())
        .json(&json!({
            "provider": "google",
            "callbackURL": callback_url,
            "errorCallbackURL": callback_url,
            "disableRedirect": true,
        }))
        .send()
        .await
        .map_err(|_| {
            auth_error(
                StatusCode::BAD_GATEWAY,
                "Could not reach the account service to connect Google.",
            )
        })?;
    let status = response.status();
    let data: Value = response.json().await.unwrap_or(Value::Null);
    if !status.is_success() || data.get("error").is_some() {
        let message = data
            .get("message")
            .and_then(Value::as_str)
            .or_else(|| data.get("error").and_then(Value::as_str))
            .unwrap_or("Google linking could not start. Please try again.");
        return Err(auth_error(StatusCode::BAD_GATEWAY, message));
    }
    let Some(url) = data.get("url").and_then(Value::as_str) else {
        return Err(auth_error(
            StatusCode::BAD_GATEWAY,
            "Google linking did not return a browser link.",
        ));
    };
    save_cookie_store(&st)?;
    Ok(Json(json!({ "url": url })))
}

pub async fn complete_external_oauth_handoff(
    State(st): State<Arc<AppState>>,
    Json(input): Json<OAuthHandoffCompleteInput>,
) -> Result<Json<Value>, ApiError> {
    if !valid_handoff_state(&input.state)
        || input.verifier.is_empty()
        || input.verifier.len() > 4096
        || !input
            .verifier
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || "-_.+=/".contains(character))
    {
        return Err(auth_error(
            StatusCode::BAD_REQUEST,
            "Google sign-in could not be confirmed. Return to CrewBot and try again.",
        ));
    }
    let now = Instant::now();
    let mut handoffs = st.pending_auth_handoffs.lock().map_err(|_| {
        auth_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Google sign-in is temporarily unavailable.",
        )
    })?;
    let Some(handoff) = handoffs.get_mut(&input.state) else {
        return Err(auth_error(
            StatusCode::NOT_FOUND,
            "Google sign-in expired. Return to CrewBot and try again.",
        ));
    };
    if handoff.expires_at <= now {
        handoffs.remove(&input.state);
        return Err(auth_error(
            StatusCode::GONE,
            "Google sign-in expired. Return to CrewBot and try again.",
        ));
    }
    if handoff.verifier.is_some() {
        return Err(auth_error(
            StatusCode::CONFLICT,
            "Google sign-in was already received. Return to CrewBot to continue.",
        ));
    }
    handoff.verifier = Some(input.verifier);
    Ok(Json(json!({ "ok": true })))
}

pub async fn poll_external_oauth_handoff(
    State(st): State<Arc<AppState>>,
    Path(state): Path<String>,
) -> Result<Json<Value>, ApiError> {
    if !valid_handoff_state(&state) {
        return Err(auth_error(
            StatusCode::BAD_REQUEST,
            "Google sign-in could not be confirmed. Please try again.",
        ));
    }
    let (verifier, expected_account_id) = {
        let now = Instant::now();
        let mut handoffs = st.pending_auth_handoffs.lock().map_err(|_| {
            auth_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Google sign-in is temporarily unavailable.",
            )
        })?;
        if handoffs
            .get(&state)
            .is_some_and(|handoff| handoff.expires_at <= now)
        {
            handoffs.remove(&state);
            return Ok(Json(json!({ "status": "expired" })));
        }
        let Some(handoff) = handoffs.get_mut(&state) else {
            return Ok(Json(json!({ "status": "expired" })));
        };
        let Some(verifier) = handoff.verifier.take() else {
            return Ok(Json(json!({ "status": "pending" })));
        };
        let expected_account_id = handoff.expected_account_id.clone();
        handoffs.remove(&state);
        (verifier, expected_account_id)
    };

    let mut session_url =
        reqwest::Url::parse(&format!("{NEON_AUTH_URL}/get-session")).map_err(|_| {
            auth_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "The account service URL is invalid.",
            )
        })?;
    session_url
        .query_pairs_mut()
        .append_pair("neon_auth_session_verifier", &verifier);
    let response = st
        .auth_client
        .get(session_url)
        .header("Origin", crate::server::neon_auth_origin())
        .send()
        .await
        .map_err(|_| {
            auth_error(
                StatusCode::BAD_GATEWAY,
                "Could not confirm Google sign-in with the account service.",
            )
        })?;
    let status = response.status();
    let data: Value = response.json().await.unwrap_or(Value::Null);
    if !status.is_success() || data.get("error").is_some() {
        let message = data
            .get("message")
            .and_then(Value::as_str)
            .or_else(|| data.get("error").and_then(Value::as_str))
            .unwrap_or("Google sign-in could not be confirmed. Please try again.");
        return Err(auth_error(StatusCode::BAD_GATEWAY, message));
    }
    let account = current_account(&st).await?;
    if account.is_null() {
        return Err(auth_error(
            StatusCode::UNAUTHORIZED,
            "CrewBot could not confirm the Google account session. Please try again.",
        ));
    }
    if let Some(expected_account_id) = expected_account_id {
        if account.get("id").and_then(Value::as_str) != Some(expected_account_id.as_str()) {
            return Err(auth_error(
                StatusCode::UNAUTHORIZED,
                "Google was not connected to the CrewBot account that started this request.",
            ));
        }
        let google_is_connected = account
            .get("linked_providers")
            .and_then(Value::as_array)
            .is_some_and(|providers| providers.iter().any(|provider| provider == "google"));
        if !google_is_connected {
            return Err(auth_error(
                StatusCode::BAD_GATEWAY,
                "The account service could not confirm that Google was connected.",
            ));
        }
    }
    save_cookie_store(&st)?;
    Ok(Json(json!({ "status": "completed", "account": account })))
}

pub async fn cancel_external_oauth_handoff(
    State(st): State<Arc<AppState>>,
    Path(state): Path<String>,
) -> Result<Json<Value>, ApiError> {
    if let Ok(mut handoffs) = st.pending_auth_handoffs.lock() {
        handoffs.remove(&state);
    }
    Ok(Json(json!({ "ok": true })))
}

async fn current_account(st: &AppState) -> Result<Value, ApiError> {
    let response = st
        .auth_client
        .get(format!("{NEON_AUTH_URL}/get-session"))
        .header("Origin", crate::server::neon_auth_origin())
        .send()
        .await
        .map_err(|_| {
            auth_error(
                StatusCode::BAD_GATEWAY,
                "Could not reach the account service.",
            )
        })?;
    if !response.status().is_success() {
        return Err(auth_error(
            StatusCode::BAD_GATEWAY,
            "The account service could not check the sign-in session.",
        ));
    }
    let data: Value = response.json().await.map_err(|_| {
        auth_error(
            StatusCode::BAD_GATEWAY,
            "The account service returned an unreadable response.",
        )
    })?;
    let Some(user) = data.get("user").filter(|u| u.is_object()) else {
        return Ok(Value::Null);
    };
    let linked_providers = linked_provider_ids(st).await;
    Ok(json!({
        "id": user.get("id").and_then(Value::as_str).unwrap_or_default(),
        "email": user.get("email").and_then(Value::as_str).unwrap_or_default(),
        "email_verified": user.get("emailVerified").and_then(Value::as_bool).unwrap_or(false),
        "name": user.get("name").and_then(Value::as_str).unwrap_or_default(),
        "image": user.get("image").and_then(Value::as_str),
        "created_at": 0,
        "profile_sync_available": true,
        "auth_source": "crewbot",
        "linked_providers": linked_providers,
    }))
}

async fn linked_provider_ids(st: &AppState) -> Vec<String> {
    let Ok(response) = st
        .auth_client
        .get(format!("{NEON_AUTH_URL}/list-accounts"))
        .header("Origin", crate::server::neon_auth_origin())
        .send()
        .await
    else {
        return Vec::new();
    };
    if !response.status().is_success() {
        return Vec::new();
    }
    response
        .json::<Value>()
        .await
        .ok()
        .and_then(|accounts| accounts.as_array().cloned())
        .unwrap_or_default()
        .iter()
        .filter_map(|account| {
            account
                .get("providerId")
                .or_else(|| account.get("provider_id"))
                .and_then(Value::as_str)
                .map(str::to_string)
        })
        .collect()
}

pub async fn session(State(st): State<Arc<AppState>>) -> Result<Json<Value>, ApiError> {
    Ok(Json(json!({ "account": current_account(&st).await? })))
}

pub async fn data_api_token(State(st): State<Arc<AppState>>) -> Result<Json<Value>, ApiError> {
    let response = st
        .auth_client
        .get(format!("{NEON_AUTH_URL}/token"))
        .header("Origin", crate::server::neon_auth_origin())
        .send()
        .await
        .map_err(|_| {
            auth_error(
                StatusCode::BAD_GATEWAY,
                "Could not get a short-lived account token.",
            )
        })?;
    if !response.status().is_success() {
        return Err(auth_error(
            StatusCode::UNAUTHORIZED,
            "Sign in to your CrewBot account before syncing server links.",
        ));
    }
    let data: Value = response.json().await.map_err(|_| {
        auth_error(
            StatusCode::BAD_GATEWAY,
            "The account service returned an unreadable token response.",
        )
    })?;
    let Some(token) = data.get("token").and_then(Value::as_str) else {
        return Err(auth_error(
            StatusCode::UNAUTHORIZED,
            "Sign in to your CrewBot account before syncing server links.",
        ));
    };
    Ok(Json(json!({ "token": token })))
}

pub async fn update_profile(
    State(st): State<Arc<AppState>>,
    Json(input): Json<ProfileUpdateInput>,
) -> Result<Json<Value>, ApiError> {
    let name = input.name.trim();
    if name.is_empty() || name.chars().count() > 80 || !valid_profile_image(&input.image) {
        return Err(auth_error(
            StatusCode::BAD_REQUEST,
            "Enter a name under 80 characters and choose a valid profile image.",
        ));
    }
    let response = st
        .auth_client
        .post(format!("{NEON_AUTH_URL}/update-user"))
        .header("Origin", crate::server::neon_auth_origin())
        .json(&json!({ "name": name, "image": input.image }))
        .send()
        .await
        .map_err(|_| {
            auth_error(
                StatusCode::BAD_GATEWAY,
                "Could not reach the account service to save your profile.",
            )
        })?;
    let status = response.status();
    let data: Value = response.json().await.unwrap_or(Value::Null);
    if !status.is_success() || data.get("error").is_some() {
        let message = data
            .get("message")
            .and_then(Value::as_str)
            .or_else(|| data.get("error").and_then(Value::as_str))
            .unwrap_or("Your CrewBot profile could not be saved.");
        return Err(auth_error(StatusCode::BAD_GATEWAY, message));
    }
    let account = current_account(&st).await?;
    if account.is_null() {
        return Err(auth_error(
            StatusCode::UNAUTHORIZED,
            "Your CrewBot session ended before the profile could be confirmed.",
        ));
    }
    save_cookie_store(&st)?;
    Ok(Json(json!({ "account": account })))
}

pub async fn sign_in(
    State(st): State<Arc<AppState>>,
    Json(input): Json<SignInInput>,
) -> Result<Json<Value>, ApiError> {
    let email = input.email.trim();
    if !email.contains('@') || input.password.is_empty() {
        return Err(auth_error(
            StatusCode::BAD_REQUEST,
            "Enter a valid email and password.",
        ));
    }
    complete_auth(&st, "sign-in/email", email, &input.password, None, None).await
}

pub async fn sign_up(
    State(st): State<Arc<AppState>>,
    Json(input): Json<SignInInput>,
) -> Result<Json<Value>, ApiError> {
    let email = input.email.trim();
    if !email.contains('@') || input.password.len() < 8 {
        return Err(auth_error(
            StatusCode::BAD_REQUEST,
            "Enter a valid email and a password with at least 8 characters.",
        ));
    }
    if input
        .image
        .as_deref()
        .is_some_and(|image| !valid_profile_image(image))
    {
        return Err(auth_error(
            StatusCode::BAD_REQUEST,
            "Choose a valid image for your CrewBot profile.",
        ));
    }
    let name = if input.name.trim().is_empty() {
        email.split('@').next().unwrap_or("User")
    } else {
        input.name.trim()
    };
    complete_auth(
        &st,
        "sign-up/email",
        email,
        &input.password,
        Some(name),
        input.image.as_deref(),
    )
    .await
}

async fn complete_auth(
    st: &AppState,
    endpoint: &str,
    email: &str,
    password: &str,
    name: Option<&str>,
    image: Option<&str>,
) -> Result<Json<Value>, ApiError> {
    let mut body = json!({ "email": email, "password": password });
    if let Some(name) = name {
        body["name"] = json!(name);
    }
    if let Some(image) = image {
        body["image"] = json!(image);
    }
    let response = st
        .auth_client
        .post(format!("{NEON_AUTH_URL}/{endpoint}"))
        .header("Origin", crate::server::neon_auth_origin())
        .json(&body)
        .send()
        .await
        .map_err(|_| {
            auth_error(
                StatusCode::BAD_GATEWAY,
                "Could not reach the account service.",
            )
        })?;
    let status = response.status();
    let body: Value = response.json().await.unwrap_or(Value::Null);
    if !status.is_success() || body.get("error").is_some() {
        let message = body
            .get("message")
            .and_then(Value::as_str)
            .or_else(|| body.get("error").and_then(Value::as_str))
            .unwrap_or("Sign-in failed. Check your email and password.");
        return Err(auth_error(StatusCode::UNAUTHORIZED, message));
    }
    let account = current_account(&st).await?;
    if account.is_null() {
        return Err(auth_error(
            StatusCode::UNAUTHORIZED,
            "Sign-in did not create a session. Please try again.",
        ));
    }
    save_cookie_store(&st)?;
    Ok(Json(json!({ "account": account })))
}

pub async fn sign_out(State(st): State<Arc<AppState>>) -> Result<Json<Value>, ApiError> {
    let response = st
        .auth_client
        .post(format!("{NEON_AUTH_URL}/sign-out"))
        .header("Origin", crate::server::neon_auth_origin())
        .send()
        .await
        .map_err(|_| {
            auth_error(
                StatusCode::BAD_GATEWAY,
                "Could not reach the account service.",
            )
        })?;
    if !response.status().is_success() {
        return Err(auth_error(
            StatusCode::BAD_GATEWAY,
            "The account service could not end the session.",
        ));
    }
    save_cookie_store(&st)?;
    Ok(Json(json!({ "ok": true })))
}

fn cloud_info() -> Value {
    let url = db::env_var("CREWBOT_CLOUD_URL")
        .map(|u| u.trim().trim_end_matches('/').to_string())
        .filter(|u| !u.is_empty());
    match url {
        Some(url) => json!({
            "configured": true,
            "status": "idle",
            "url": url,
            "message": "A cloud endpoint is configured, but sync is not implemented yet.",
        }),
        None => json!({
            "configured": false,
            "status": "not_configured",
            "url": Value::Null,
            "message": "Cloud saving is not connected yet.",
        }),
    }
}

pub async fn cloud_status() -> Json<Value> {
    Json(cloud_info())
}

pub async fn cloud_sync() -> Result<Json<Value>, ApiError> {
    Err(ApiError(
        StatusCode::NOT_IMPLEMENTED,
        "cloud save is not implemented yet".into(),
    ))
}

pub async fn server_info(State(st): State<Arc<AppState>>) -> Result<Json<Value>, ApiError> {
    let instance_id = crate::server::instance_id()
        .map_err(|error| auth_error(StatusCode::INTERNAL_SERVER_ERROR, error.to_string()))?;
    let account = current_account(&st).await?;
    let account_id = account
        .get("id")
        .filter(|value| value.is_string())
        .cloned()
        .unwrap_or(Value::Null);
    let public_url = std::env::var("CREWBOT_PUBLIC_URL").ok();

    Ok(Json(json!({
        "instance_id": instance_id,
        "name": crate::server::server_name(),
        "headless": crate::server::is_headless(),
        "public_url": public_url,
        "account_id": account_id,
        "app_version": env!("CARGO_PKG_VERSION"),
    })))
}
