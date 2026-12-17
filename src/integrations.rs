use crate::{routes::ApiError, AppState, Config};
use axum::{extract::State, http::StatusCode, Json};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::Arc;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct GitHubIntegration {
    #[serde(default)]
    pub token: String,
    #[serde(default)]
    pub login: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct GitHubOAuth {
    #[serde(default)]
    pub client_id: String,
    #[serde(default)]
    pub client_secret: String,
}

#[derive(Deserialize)]
pub struct GitHubConnectInput {
    token: String,
}

#[derive(Deserialize)]
pub struct GitHubCodeInput {
    code: String,
}

fn response(status: StatusCode, message: &str) -> ApiError {
    ApiError(status, message.to_string())
}

async fn github_request(token: &str, path: &str) -> Result<Value, ApiError> {
    let result = reqwest::Client::new()
        .get(format!("https://api.github.com{path}"))
        .bearer_auth(token)
        .header(reqwest::header::USER_AGENT, "Loom")
        .header(reqwest::header::ACCEPT, "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
        .send()
        .await
        .map_err(|_| {
            response(
                StatusCode::BAD_GATEWAY,
                "Could not reach GitHub. Check the network and try again.",
            )
        })?;

    let status = result.status();
    if !status.is_success() {
        let (code, message) = match status {
            StatusCode::UNAUTHORIZED => (
                StatusCode::UNAUTHORIZED,
                "GitHub rejected this token. Check it and try again.",
            ),
            StatusCode::FORBIDDEN => (
                StatusCode::FORBIDDEN,
                "GitHub denied this request. Check the token permissions or rate limit.",
            ),
            _ => (
                StatusCode::BAD_GATEWAY,
                "GitHub could not complete this request.",
            ),
        };
        return Err(response(code, message));
    }
    result.json::<Value>().await.map_err(|_| {
        response(
            StatusCode::BAD_GATEWAY,
            "GitHub returned an unreadable response.",
        )
    })
}

fn save_config(config: &Config) -> Result<(), ApiError> {
    crate::save_config(config).map_err(|_| {
        response(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not save the integration settings.",
        )
    })
}

pub async fn github_status(State(st): State<Arc<AppState>>) -> Json<Value> {
    let github = st.config.lock().unwrap().github.clone();
    Json(json!({
        "connected": !github.token.is_empty(),
        "login": if github.token.is_empty() { None } else { Some(github.login) },
    }))
}

pub async fn github_oauth_start() -> Json<Value> {
    let client_id = crate::db::env_var("LOOM_GITHUB_CLIENT_ID")
        .filter(|v| !v.is_empty())
        .or_else(|| crate::load_config().github_oauth.client_id.into())
        .unwrap_or_default();
    Json(json!({ "configured": !client_id.is_empty(), "client_id": client_id }))
}

pub async fn github_oauth_exchange(
    State(st): State<Arc<AppState>>,
    Json(input): Json<GitHubCodeInput>,
) -> Result<Json<Value>, ApiError> {
    let oauth = crate::load_config().github_oauth;
    let client_id = crate::db::env_var("LOOM_GITHUB_CLIENT_ID")
        .filter(|v| !v.is_empty())
        .unwrap_or(oauth.client_id);
    let client_secret = crate::db::env_var("LOOM_GITHUB_CLIENT_SECRET")
        .filter(|v| !v.is_empty())
        .unwrap_or(oauth.client_secret);
    if client_id.is_empty() || client_secret.is_empty() {
        return Err(response(
            StatusCode::SERVICE_UNAVAILABLE,
            "GitHub OAuth is not configured for this build.",
        ));
    }
    let result = reqwest::Client::new()
        .post("https://github.com/login/oauth/access_token")
        .header(reqwest::header::ACCEPT, "application/json")
        .json(
            &json!({ "client_id": client_id, "client_secret": client_secret, "code": input.code }),
        )
        .send()
        .await
        .map_err(|_| {
            response(
                StatusCode::BAD_GATEWAY,
                "Could not reach GitHub to finish authorization.",
            )
        })?;
    let body: Value = result.json().await.map_err(|_| {
        response(
            StatusCode::BAD_GATEWAY,
            "GitHub returned an unreadable authorization response.",
        )
    })?;
    let token = body
        .get("access_token")
        .and_then(Value::as_str)
        .ok_or_else(|| {
            response(
                StatusCode::UNAUTHORIZED,
                body.get("error_description")
                    .and_then(Value::as_str)
                    .unwrap_or("GitHub authorization could not be completed."),
            )
        })?;
    let user = github_request(token, "/user").await?;
    let login = user
        .get("login")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            response(
                StatusCode::BAD_GATEWAY,
                "GitHub did not return an account name.",
            )
        })?
        .to_string();
    let (updated, previous) = {
        let mut config = st.config.lock().unwrap();
        let previous = config.github.clone();
        config.github = GitHubIntegration {
            token: token.to_string(),
            login: login.clone(),
        };
        (config.clone(), previous)
    };
    if let Err(error) = save_config(&updated) {
        st.config.lock().unwrap().github = previous;
        return Err(error);
    }
    Ok(Json(json!({ "connected": true, "login": login })))
}

pub async fn github_device_start() -> Result<Json<Value>, ApiError> {
    let client_id = crate::db::env_var("LOOM_GITHUB_CLIENT_ID")
        .filter(|v| !v.is_empty())
        .or_else(|| {
            let value = crate::load_config().github_oauth.client_id;
            if value.is_empty() {
                None
            } else {
                Some(value)
            }
        })
        .ok_or_else(|| {
            response(
                StatusCode::SERVICE_UNAVAILABLE,
                "GitHub OAuth is not configured for this build.",
            )
        })?;
    let result = reqwest::Client::new()
        .post("https://github.com/login/device/code")
        .header(reqwest::header::ACCEPT, "application/json")
        .form(&[
            ("client_id", client_id.as_str()),
            ("scope", "read:user repo"),
        ])
        .send()
        .await
        .map_err(|_| {
            response(
                StatusCode::BAD_GATEWAY,
                "Could not reach GitHub to start authorization.",
            )
        })?;
    let body: Value = result.json().await.map_err(|_| {
        response(
            StatusCode::BAD_GATEWAY,
            "GitHub returned an unreadable device authorization response.",
        )
    })?;
    if body.get("device_code").is_none() {
        return Err(response(
            StatusCode::BAD_GATEWAY,
            body.get("error_description")
                .and_then(Value::as_str)
                .unwrap_or("GitHub could not start authorization."),
        ));
    }
    Ok(Json(body))
}

#[derive(Deserialize)]
pub struct DevicePollInput {
    device_code: String,
}

pub async fn github_device_poll(
    State(st): State<Arc<AppState>>,
    Json(input): Json<DevicePollInput>,
) -> Result<Json<Value>, ApiError> {
    let oauth = crate::load_config().github_oauth;
    let client_id = crate::db::env_var("LOOM_GITHUB_CLIENT_ID")
        .filter(|v| !v.is_empty())
        .unwrap_or(oauth.client_id);
    let result = reqwest::Client::new()
        .post("https://github.com/login/oauth/access_token")
        .header(reqwest::header::ACCEPT, "application/json")
        .form(&[
            ("client_id", client_id.as_str()),
            ("device_code", input.device_code.as_str()),
            ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
        ])
        .send()
        .await
        .map_err(|_| {
            response(
                StatusCode::BAD_GATEWAY,
                "Could not reach GitHub to check authorization.",
            )
        })?;
    let body: Value = result.json().await.map_err(|_| {
        response(
            StatusCode::BAD_GATEWAY,
            "GitHub returned an unreadable authorization response.",
        )
    })?;
    if let Some(token) = body.get("access_token").and_then(Value::as_str) {
        let user = github_request(token, "/user").await?;
        let login = user
            .get("login")
            .and_then(Value::as_str)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| {
                response(
                    StatusCode::BAD_GATEWAY,
                    "GitHub did not return an account name.",
                )
            })?
            .to_string();
        let (updated, previous) = {
            let mut config = st.config.lock().unwrap();
            let previous = config.github.clone();
            config.github = GitHubIntegration {
                token: token.into(),
                login: login.clone(),
            };
            (config.clone(), previous)
        };
        if let Err(error) = save_config(&updated) {
            st.config.lock().unwrap().github = previous;
            return Err(error);
        }
        return Ok(Json(json!({ "status": "connected", "login": login })));
    }
    let error = body
        .get("error")
        .and_then(Value::as_str)
        .unwrap_or("authorization_pending");
    if error == "slow_down" || error == "authorization_pending" {
        return Ok(Json(
            json!({ "status": error, "interval": body.get("interval") }),
        ));
    }
    Err(response(
        StatusCode::UNAUTHORIZED,
        body.get("error_description")
            .and_then(Value::as_str)
            .unwrap_or("GitHub authorization expired or was denied."),
    ))
}

pub async fn github_connect(
    State(st): State<Arc<AppState>>,
    Json(input): Json<GitHubConnectInput>,
) -> Result<Json<Value>, ApiError> {
    let token = input.token.trim();
    if token.len() < 10 || token.len() > 512 || token.chars().any(char::is_whitespace) {
        return Err(response(
            StatusCode::BAD_REQUEST,
            "Enter a valid GitHub access token.",
        ));
    }

    let user = github_request(token, "/user").await?;
    let login = user
        .get("login")
        .and_then(Value::as_str)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| {
            response(
                StatusCode::BAD_GATEWAY,
                "GitHub did not return an account name.",
            )
        })?
        .to_string();

    let (updated, previous) = {
        let mut config = st.config.lock().unwrap();
        let previous = config.github.clone();
        config.github = GitHubIntegration {
            token: token.to_string(),
            login: login.clone(),
        };
        (config.clone(), previous)
    };
    if let Err(error) = save_config(&updated) {
        st.config.lock().unwrap().github = previous;
        return Err(error);
    }
    Ok(Json(json!({ "connected": true, "login": login })))
}

pub async fn github_disconnect(State(st): State<Arc<AppState>>) -> Result<Json<Value>, ApiError> {
    let updated = {
        let mut config = st.config.lock().unwrap();
        config.github = GitHubIntegration::default();
        config.clone()
    };
    save_config(&updated)?;
    Ok(Json(json!({ "connected": false })))
}

pub async fn github_repositories(State(st): State<Arc<AppState>>) -> Result<Json<Value>, ApiError> {
    let integration = st.config.lock().unwrap().github.clone();
    if integration.token.is_empty() {
        return Err(response(
            StatusCode::UNAUTHORIZED,
            "Connect GitHub to view repositories.",
        ));
    }
    let result = github_request(
        &integration.token,
        "/user/repos?sort=updated&per_page=50&affiliation=owner,collaborator,organization_member",
    )
    .await?;
    let repos = result
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|repo| {
            Some(json!({
                "id": repo.get("id")?.as_i64()?,
                "name": repo.get("name")?.as_str()?,
                "full_name": repo.get("full_name")?.as_str()?,
                "private": repo.get("private").and_then(Value::as_bool).unwrap_or(false),
                "description": repo.get("description").and_then(Value::as_str),
                "url": repo.get("html_url").and_then(Value::as_str),
                "default_branch": repo.get("default_branch").and_then(Value::as_str),
                "updated_at": repo.get("updated_at").and_then(Value::as_str),
            }))
        })
        .collect::<Vec<_>>();
    Ok(Json(json!({ "repositories": repos })))
}
