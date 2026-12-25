use crate::{routes::ApiError, AppState, Config};
use axum::{
    extract::{Path, State},
    http::StatusCode,
    Json,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::Arc;

/// One Agent-facing action envelope for the integrations that use their
/// official REST APIs. GitHub and Linear are routed through their own MCPs.
#[derive(Debug, Clone, Deserialize, schemars::JsonSchema)]
pub struct IntegrationActionInput {
    /// One of notion, slack, gitlab, jira, asana, or todoist.
    pub service: String,
    /// Service action, such as create_issue, update_task, or post_message.
    pub action: String,
    #[serde(default)]
    pub id: Option<String>,
    /// Service-specific parent, project, or channel identifier.
    #[serde(default)]
    pub container_id: Option<String>,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub content: Option<String>,
    #[serde(default)]
    pub due_date: Option<String>,
    #[serde(default)]
    pub priority: Option<u8>,
    #[serde(default)]
    pub thread_id: Option<String>,
    #[serde(default)]
    pub issue_type: Option<String>,
    #[serde(default)]
    pub transition_id: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct GitHubIntegration {
    #[serde(default)]
    pub token: String,
    #[serde(default)]
    pub login: String,
    #[serde(default)]
    pub connection_method: String,
}

/// Public identity details returned by a provider. Credentials are deliberately
/// kept out of this structure and out of status responses.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct IntegrationProfile {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub email: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub avatar_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub workspace_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub workspace_name: Option<String>,
}

fn profile_field(value: &Value, key: &str) -> Option<String> {
    value
        .get(key)
        .and_then(|value| {
            value
                .as_str()
                .map(str::to_string)
                .or_else(|| value.as_i64().map(|number| number.to_string()))
        })
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
}

fn profile_from_fields(
    id: Option<String>,
    name: Option<String>,
    email: Option<String>,
    avatar_url: Option<String>,
) -> IntegrationProfile {
    let avatar_url = avatar_url.filter(|url| {
        reqwest::Url::parse(url)
            .ok()
            .is_some_and(|parsed| parsed.scheme() == "https" && parsed.host_str().is_some())
    });
    IntegrationProfile {
        id,
        name,
        email,
        avatar_url,
        workspace_id: None,
        workspace_name: None,
    }
}

fn restore_profile(config: &mut Config, service: &str, profile: Option<IntegrationProfile>) {
    if let Some(profile) = profile {
        config
            .integration_profiles
            .insert(service.to_string(), profile);
    } else {
        config.integration_profiles.remove(service);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct GitHubOAuth {
    #[serde(default)]
    pub client_id: String,
    #[serde(default)]
    pub client_secret: String,
}

/// Locally stored credentials for integrations that use the official service APIs.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct NotionIntegration {
    #[serde(default)]
    pub token: String,
    #[serde(default)]
    pub workspace: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct LinearIntegration {
    #[serde(default)]
    pub token: String,
    #[serde(default)]
    pub account: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SlackIntegration {
    #[serde(default)]
    pub token: String,
    #[serde(default)]
    pub workspace: String,
    #[serde(default)]
    pub user: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct GitLabIntegration {
    #[serde(default)]
    pub token: String,
    #[serde(default)]
    pub account: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct JiraIntegration {
    #[serde(default)]
    pub token: String,
    #[serde(default)]
    pub email: String,
    #[serde(default)]
    pub site: String,
    #[serde(default)]
    pub account: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct AsanaIntegration {
    #[serde(default)]
    pub token: String,
    #[serde(default)]
    pub workspace_gid: String,
    #[serde(default)]
    pub account: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct TodoistIntegration {
    #[serde(default)]
    pub token: String,
    #[serde(default)]
    pub account: String,
}

/// API-token connection for Render's official hosted MCP server.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct RenderIntegration {
    #[serde(default)]
    pub token: String,
}

/// API-token connection for Cloudflare's official hosted MCP server.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct CloudflareIntegration {
    #[serde(default)]
    pub token: String,
}

#[derive(Deserialize)]
pub struct JiraConnectInput {
    token: String,
    email: String,
    site: String,
}

#[derive(Deserialize)]
pub struct AsanaConnectInput {
    token: String,
    workspace_gid: String,
}

#[derive(Deserialize)]
pub struct IntegrationTokenInput {
    token: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
pub struct IntegrationSearchInput {
    /// Words to search for in the connected service.
    pub query: String,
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
        .header(reqwest::header::USER_AGENT, "CrewBot")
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
    let config = st.config.lock().unwrap();
    let github = config.github.clone();
    let connection_method = if github.token.is_empty() {
        "none"
    } else if github.connection_method == "oauth" {
        "oauth"
    } else {
        "token"
    };
    Json(json!({
        "connected": !github.token.is_empty(),
        "login": if github.token.is_empty() { None } else { Some(github.login) },
        "connection_method": connection_method,
        "profile": config.integration_profiles.get("github"),
    }))
}

pub async fn github_oauth_start() -> Json<Value> {
    let client_id = crate::db::env_var("CREWBOT_GITHUB_CLIENT_ID")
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
    let client_id = crate::db::env_var("CREWBOT_GITHUB_CLIENT_ID")
        .filter(|v| !v.is_empty())
        .unwrap_or(oauth.client_id);
    let client_secret = crate::db::env_var("CREWBOT_GITHUB_CLIENT_SECRET")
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
    let profile = profile_from_fields(
        profile_field(&user, "id"),
        profile_field(&user, "name").or_else(|| Some(login.clone())),
        profile_field(&user, "email"),
        profile_field(&user, "avatar_url"),
    );
    let (updated, previous, previous_profile) = {
        let mut config = st.config.lock().unwrap();
        let previous = config.github.clone();
        let previous_profile = config.integration_profiles.get("github").cloned();
        config.github = GitHubIntegration {
            token: token.to_string(),
            login: login.clone(),
            connection_method: "oauth".to_string(),
        };
        config
            .integration_profiles
            .insert("github".to_string(), profile);
        (config.clone(), previous, previous_profile)
    };
    if let Err(error) = save_config(&updated) {
        let mut config = st.config.lock().unwrap();
        config.github = previous;
        restore_profile(&mut config, "github", previous_profile);
        return Err(error);
    }
    Ok(Json(json!({ "connected": true, "login": login })))
}

pub async fn github_device_start() -> Result<Json<Value>, ApiError> {
    let client_id = crate::db::env_var("CREWBOT_GITHUB_CLIENT_ID")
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
    let client_id = crate::db::env_var("CREWBOT_GITHUB_CLIENT_ID")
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
        let profile = profile_from_fields(
            profile_field(&user, "id"),
            profile_field(&user, "name").or_else(|| Some(login.clone())),
            profile_field(&user, "email"),
            profile_field(&user, "avatar_url"),
        );
        let (updated, previous, previous_profile) = {
            let mut config = st.config.lock().unwrap();
            let previous = config.github.clone();
            let previous_profile = config.integration_profiles.get("github").cloned();
            config.github = GitHubIntegration {
                token: token.into(),
                login: login.clone(),
                connection_method: "oauth".to_string(),
            };
            config
                .integration_profiles
                .insert("github".to_string(), profile);
            (config.clone(), previous, previous_profile)
        };
        if let Err(error) = save_config(&updated) {
            let mut config = st.config.lock().unwrap();
            config.github = previous;
            restore_profile(&mut config, "github", previous_profile);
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
    let profile = profile_from_fields(
        profile_field(&user, "id"),
        profile_field(&user, "name").or_else(|| Some(login.clone())),
        profile_field(&user, "email"),
        profile_field(&user, "avatar_url"),
    );

    let (updated, previous, previous_profile) = {
        let mut config = st.config.lock().unwrap();
        let previous = config.github.clone();
        let previous_profile = config.integration_profiles.get("github").cloned();
        config.github = GitHubIntegration {
            token: token.to_string(),
            login: login.clone(),
            connection_method: "token".to_string(),
        };
        config
            .integration_profiles
            .insert("github".to_string(), profile);
        (config.clone(), previous, previous_profile)
    };
    if let Err(error) = save_config(&updated) {
        let mut config = st.config.lock().unwrap();
        config.github = previous;
        restore_profile(&mut config, "github", previous_profile);
        return Err(error);
    }
    Ok(Json(json!({ "connected": true, "login": login })))
}

pub async fn github_disconnect(State(st): State<Arc<AppState>>) -> Result<Json<Value>, ApiError> {
    let updated = {
        let mut config = st.config.lock().unwrap();
        config.github = GitHubIntegration::default();
        config.integration_profiles.remove("github");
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

fn validated_query(query: &str) -> Result<&str, ApiError> {
    let query = query.trim();
    if query.is_empty() {
        return Err(response(StatusCode::BAD_REQUEST, "Enter a search term."));
    }
    if query.len() > 200 {
        return Err(response(
            StatusCode::BAD_REQUEST,
            "Search terms must be 200 characters or fewer.",
        ));
    }
    Ok(query)
}

fn check_token(token: &str) -> Result<&str, ApiError> {
    let token = token.trim();
    if token.is_empty() || token.len() > 4096 {
        return Err(response(
            StatusCode::BAD_REQUEST,
            "Enter a valid access token.",
        ));
    }
    Ok(token)
}

async fn service_json_error(result: reqwest::Response, service: &str) -> Result<Value, ApiError> {
    let status = result.status();
    if !status.is_success() {
        let code = if status == StatusCode::UNAUTHORIZED {
            StatusCode::UNAUTHORIZED
        } else if status == StatusCode::FORBIDDEN {
            StatusCode::FORBIDDEN
        } else {
            StatusCode::BAD_GATEWAY
        };
        let message = match code {
            StatusCode::UNAUTHORIZED => {
                format!("{service} rejected this token. Check it and try again.")
            }
            StatusCode::FORBIDDEN => {
                format!("{service} denied access. Check the token permissions.")
            }
            _ => format!("{service} could not complete this request."),
        };
        return Err(response(code, &message));
    }
    result.json::<Value>().await.map_err(|_| {
        let message = format!("{service} returned an unreadable response.");
        response(StatusCode::BAD_GATEWAY, &message)
    })
}

async fn notion_request(token: &str, query: &str) -> Result<Value, ApiError> {
    let result = reqwest::Client::new()
        .post("https://api.notion.com/v1/search")
        .bearer_auth(token)
        .header("Notion-Version", "2026-03-11")
        .json(&json!({
            "query": query,
            "page_size": 20,
            "filter": { "property": "object", "value": "page" }
        }))
        .send()
        .await
        .map_err(|_| response(StatusCode::BAD_GATEWAY, "Could not reach Notion."))?;
    service_json_error(result, "Notion").await
}

async fn notion_user(token: &str) -> Result<Value, ApiError> {
    let result = reqwest::Client::new()
        .get("https://api.notion.com/v1/users/me")
        .bearer_auth(token)
        .header("Notion-Version", "2026-03-11")
        .send()
        .await
        .map_err(|_| response(StatusCode::BAD_GATEWAY, "Could not reach Notion."))?;
    service_json_error(result, "Notion").await
}

fn notion_page_title(page: &Value) -> String {
    let rich_text = page.get("title").and_then(Value::as_array).or_else(|| {
        page.get("properties")
            .and_then(Value::as_object)
            .and_then(|properties| {
                properties.values().find_map(|property| {
                    (property.get("type").and_then(Value::as_str) == Some("title"))
                        .then(|| property.get("title").and_then(Value::as_array))
                        .flatten()
                })
            })
    });
    rich_text
        .into_iter()
        .flatten()
        .filter_map(|item| {
            item.get("plain_text")
                .and_then(Value::as_str)
                .or_else(|| item.get("text")?.get("content")?.as_str())
        })
        .collect::<String>()
}

pub async fn notion_status(State(st): State<Arc<AppState>>) -> Json<Value> {
    let config = st.config.lock().unwrap();
    let integration = config.notion.clone();
    let oauth = crate::integration_oauth::is_oauth_connected(&config, "notion");
    let connected = oauth || !integration.token.is_empty();
    let method = if oauth {
        "oauth"
    } else if !integration.token.is_empty() {
        "token"
    } else {
        "none"
    };
    Json(json!({
        "connected": connected,
        "account": if connected { Some(integration.workspace) } else { None },
        "connection_method": method,
        "profile": config.integration_profiles.get("notion"),
    }))
}

pub async fn notion_connect(
    State(st): State<Arc<AppState>>,
    Json(input): Json<IntegrationTokenInput>,
) -> Result<Json<Value>, ApiError> {
    let token = check_token(&input.token)?;
    notion_request(token, "").await?;
    let user = notion_user(token).await.ok();
    let owner = user
        .as_ref()
        .and_then(|user| user.pointer("/bot/owner/user"));
    let profile = profile_from_fields(
        user.as_ref().and_then(|user| profile_field(user, "id")),
        user.as_ref()
            .and_then(|user| profile_field(user, "name"))
            .or_else(|| owner.and_then(|owner| profile_field(owner, "name"))),
        user.as_ref()
            .and_then(|user| user.pointer("/person/email").and_then(Value::as_str))
            .or_else(|| {
                owner.and_then(|owner| owner.pointer("/person/email").and_then(Value::as_str))
            })
            .map(str::to_string),
        user.as_ref()
            .and_then(|user| profile_field(user, "avatar_url")),
    );
    let workspace = user
        .as_ref()
        .and_then(|user| user.pointer("/bot/workspace_name"))
        .and_then(Value::as_str)
        .filter(|name| !name.trim().is_empty())
        .unwrap_or("Connected workspace")
        .to_string();
    let (updated, previous, previous_profile) = {
        let mut config = st.config.lock().unwrap();
        let previous = config.notion.clone();
        let previous_profile = config.integration_profiles.get("notion").cloned();
        config.integration_oauth.remove("notion");
        config.notion = NotionIntegration {
            token: token.to_string(),
            workspace: workspace.clone(),
        };
        config
            .integration_profiles
            .insert("notion".to_string(), profile);
        (config.clone(), previous, previous_profile)
    };
    if let Err(error) = save_config(&updated) {
        let mut config = st.config.lock().unwrap();
        config.notion = previous;
        restore_profile(&mut config, "notion", previous_profile);
        return Err(error);
    }
    Ok(Json(json!({ "connected": true, "account": workspace })))
}

pub async fn notion_disconnect(State(st): State<Arc<AppState>>) -> Result<Json<Value>, ApiError> {
    let updated = {
        let mut config = st.config.lock().unwrap();
        config.integration_oauth.remove("notion");
        config.integration_profiles.remove("notion");
        config.notion = NotionIntegration::default();
        config.clone()
    };
    save_config(&updated)?;
    Ok(Json(json!({ "connected": false })))
}

pub async fn notion_search(
    State(st): State<Arc<AppState>>,
    Json(input): Json<IntegrationSearchInput>,
) -> Result<Json<Value>, ApiError> {
    let query = validated_query(&input.query)?;
    let token = st.config.lock().unwrap().notion.token.clone();
    if token.is_empty() {
        return Err(response(
            StatusCode::UNAUTHORIZED,
            "Connect Notion before searching.",
        ));
    }
    let payload = notion_request(&token, query).await?;
    let results = payload
        .get("results")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .map(|page| {
            json!({
                "id": page.get("id").and_then(Value::as_str),
                "title": notion_page_title(page),
                "url": page.get("url").and_then(Value::as_str),
                "last_edited_time": page.get("last_edited_time").and_then(Value::as_str),
            })
        })
        .collect::<Vec<_>>();
    Ok(Json(json!({ "results": results })))
}

async fn linear_request(token: &str, query: &str) -> Result<Value, ApiError> {
    let result = reqwest::Client::new()
        .post("https://api.linear.app/graphql")
        .header(reqwest::header::AUTHORIZATION, token)
        .json(&json!({ "query": query, "variables": {} }))
        .send()
        .await
        .map_err(|_| response(StatusCode::BAD_GATEWAY, "Could not reach Linear."))?;
    let payload = service_json_error(result, "Linear").await?;
    if payload
        .get("errors")
        .and_then(Value::as_array)
        .is_some_and(|errors| !errors.is_empty())
    {
        return Err(response(
            StatusCode::BAD_GATEWAY,
            "Linear could not complete this request.",
        ));
    }
    Ok(payload)
}

pub async fn linear_status(State(st): State<Arc<AppState>>) -> Json<Value> {
    let config = st.config.lock().unwrap();
    let integration = config.linear.clone();
    let oauth = crate::integration_oauth::is_oauth_connected(&config, "linear");
    let connected = oauth || !integration.token.is_empty();
    let method = if oauth {
        "oauth"
    } else if !integration.token.is_empty() {
        "token"
    } else {
        "none"
    };
    Json(json!({
        "connected": connected,
        "account": if connected { Some(integration.account) } else { None },
        "connection_method": method,
        "profile": config.integration_profiles.get("linear"),
    }))
}

pub async fn linear_connect(
    State(st): State<Arc<AppState>>,
    Json(input): Json<IntegrationTokenInput>,
) -> Result<Json<Value>, ApiError> {
    let token = check_token(&input.token)?;
    let payload = linear_request(token, "query { viewer { id name email avatarUrl } }").await?;
    let viewer = payload.pointer("/data/viewer").unwrap_or(&Value::Null);
    let account = payload
        .pointer("/data/viewer/name")
        .and_then(Value::as_str)
        .or_else(|| {
            payload
                .pointer("/data/viewer/email")
                .and_then(Value::as_str)
        })
        .unwrap_or("Linear account")
        .to_string();
    let profile = profile_from_fields(
        profile_field(viewer, "id"),
        profile_field(viewer, "name"),
        profile_field(viewer, "email"),
        profile_field(viewer, "avatarUrl"),
    );
    let (updated, previous, previous_profile) = {
        let mut config = st.config.lock().unwrap();
        let previous = config.linear.clone();
        let previous_profile = config.integration_profiles.get("linear").cloned();
        config.integration_oauth.remove("linear");
        config.linear = LinearIntegration {
            token: token.to_string(),
            account: account.clone(),
        };
        config
            .integration_profiles
            .insert("linear".to_string(), profile);
        (config.clone(), previous, previous_profile)
    };
    if let Err(error) = save_config(&updated) {
        let mut config = st.config.lock().unwrap();
        config.linear = previous;
        restore_profile(&mut config, "linear", previous_profile);
        return Err(error);
    }
    Ok(Json(json!({ "connected": true, "account": account })))
}

pub async fn linear_disconnect(State(st): State<Arc<AppState>>) -> Result<Json<Value>, ApiError> {
    let updated = {
        let mut config = st.config.lock().unwrap();
        config.integration_oauth.remove("linear");
        config.integration_profiles.remove("linear");
        config.linear = LinearIntegration::default();
        config.clone()
    };
    save_config(&updated)?;
    Ok(Json(json!({ "connected": false })))
}

pub async fn linear_search(
    State(st): State<Arc<AppState>>,
    Json(input): Json<IntegrationSearchInput>,
) -> Result<Json<Value>, ApiError> {
    let query = validated_query(&input.query)?;
    let token = st.config.lock().unwrap().linear.token.clone();
    if token.is_empty() {
        return Err(response(
            StatusCode::UNAUTHORIZED,
            "Connect Linear before searching.",
        ));
    }
    let graphql = r#"query SearchIssues($query: String!) {
      issues(first: 10, filter: { or: [
        { title: { containsIgnoreCase: $query } },
        { description: { containsIgnoreCase: $query } }
      ] }) {
        nodes { identifier title description url priority createdAt updatedAt state { name } assignee { name } team { name } }
      }
    }"#;
    let result = reqwest::Client::new()
        .post("https://api.linear.app/graphql")
        .header(reqwest::header::AUTHORIZATION, &token)
        .json(&json!({ "query": graphql, "variables": { "query": query } }))
        .send()
        .await
        .map_err(|_| response(StatusCode::BAD_GATEWAY, "Could not reach Linear."))?;
    let payload = service_json_error(result, "Linear").await?;
    if payload
        .get("errors")
        .and_then(Value::as_array)
        .is_some_and(|errors| !errors.is_empty())
    {
        return Err(response(
            StatusCode::BAD_GATEWAY,
            "Linear could not complete this search.",
        ));
    }
    let issues = payload
        .pointer("/data/issues/nodes")
        .cloned()
        .unwrap_or_else(|| json!([]));
    Ok(Json(json!({ "issues": issues })))
}

async fn slack_request(token: &str, query: &str) -> Result<Value, ApiError> {
    let result = if query.is_empty() {
        reqwest::Client::new()
            .post("https://slack.com/api/auth.test")
            .bearer_auth(token)
            .send()
            .await
    } else {
        reqwest::Client::new()
            .get("https://slack.com/api/search.messages")
            .bearer_auth(token)
            .query(&[
                ("query", query),
                ("count", "10"),
                ("sort", "timestamp"),
                ("sort_dir", "desc"),
            ])
            .send()
            .await
    }
    .map_err(|_| response(StatusCode::BAD_GATEWAY, "Could not reach Slack."))?;
    let payload = service_json_error(result, "Slack").await?;
    if payload.get("ok").and_then(Value::as_bool) != Some(true) {
        let code = payload
            .get("error")
            .and_then(Value::as_str)
            .unwrap_or("unknown_error");
        let (status, message) = match code {
            "invalid_auth" | "not_authed" => (
                StatusCode::UNAUTHORIZED,
                "Slack rejected this token. Check it and try again.",
            ),
            "missing_scope" | "access_denied" => (
                StatusCode::FORBIDDEN,
                "Slack denied access. Add the search:read permission to this token.",
            ),
            _ => (
                StatusCode::BAD_GATEWAY,
                "Slack could not complete this request.",
            ),
        };
        return Err(response(status, message));
    }
    Ok(payload)
}

pub async fn slack_status(State(st): State<Arc<AppState>>) -> Json<Value> {
    let config = st.config.lock().unwrap();
    let integration = config.slack.clone();
    let oauth = crate::integration_oauth::is_oauth_connected(&config, "slack");
    let connected = oauth || !integration.token.is_empty();
    Json(json!({
        "connected": connected,
        "account": if connected { Some(integration.workspace) } else { None },
        "connection_method": if oauth { "oauth" } else if connected { "token" } else { "none" },
        "profile": config.integration_profiles.get("slack"),
    }))
}

pub async fn slack_connect(
    State(st): State<Arc<AppState>>,
    Json(input): Json<IntegrationTokenInput>,
) -> Result<Json<Value>, ApiError> {
    let token = check_token(&input.token)?;
    let payload = slack_request(token, "").await?;
    let workspace = payload
        .get("team")
        .and_then(Value::as_str)
        .unwrap_or("Slack workspace")
        .to_string();
    let user = payload
        .get("user")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    let profile = profile_from_fields(
        profile_field(&payload, "user_id"),
        (!user.is_empty()).then_some(user.clone()),
        None,
        None,
    );
    let (updated, previous, previous_profile) = {
        let mut config = st.config.lock().unwrap();
        let previous = config.slack.clone();
        let previous_profile = config.integration_profiles.get("slack").cloned();
        config.integration_oauth.remove("slack");
        config.slack = SlackIntegration {
            token: token.to_string(),
            workspace: workspace.clone(),
            user,
        };
        config
            .integration_profiles
            .insert("slack".to_string(), profile);
        (config.clone(), previous, previous_profile)
    };
    if let Err(error) = save_config(&updated) {
        let mut config = st.config.lock().unwrap();
        config.slack = previous;
        restore_profile(&mut config, "slack", previous_profile);
        return Err(error);
    }
    Ok(Json(json!({ "connected": true, "account": workspace })))
}

pub async fn slack_disconnect(State(st): State<Arc<AppState>>) -> Result<Json<Value>, ApiError> {
    let updated = {
        let mut config = st.config.lock().unwrap();
        config.integration_oauth.remove("slack");
        config.integration_profiles.remove("slack");
        config.slack = SlackIntegration::default();
        config.clone()
    };
    save_config(&updated)?;
    Ok(Json(json!({ "connected": false })))
}

pub async fn slack_search(
    State(st): State<Arc<AppState>>,
    Json(input): Json<IntegrationSearchInput>,
) -> Result<Json<Value>, ApiError> {
    let query = validated_query(&input.query)?;
    let token = st.config.lock().unwrap().slack.token.clone();
    if token.is_empty() {
        return Err(response(
            StatusCode::UNAUTHORIZED,
            "Connect Slack before searching.",
        ));
    }
    let payload = slack_request(&token, query).await?;
    let matches = payload
        .pointer("/messages/matches")
        .cloned()
        .unwrap_or_else(|| json!([]));
    Ok(Json(json!({ "messages": matches })))
}

async fn gitlab_request(token: &str, path: &str) -> Result<Value, ApiError> {
    let result = reqwest::Client::new()
        .get(format!("https://gitlab.com/api/v4{path}"))
        .header("PRIVATE-TOKEN", token)
        .header(reqwest::header::ACCEPT, "application/json")
        .send()
        .await
        .map_err(|_| response(StatusCode::BAD_GATEWAY, "Could not reach GitLab."))?;
    service_json_error(result, "GitLab").await
}

pub async fn gitlab_status(State(st): State<Arc<AppState>>) -> Json<Value> {
    let config = st.config.lock().unwrap();
    let integration = config.gitlab.clone();
    let oauth = crate::integration_oauth::is_oauth_connected(&config, "gitlab");
    let connected = oauth || !integration.token.is_empty();
    let method = if oauth {
        "oauth"
    } else if !integration.token.is_empty() {
        "token"
    } else {
        "none"
    };
    Json(json!({
        "connected": connected,
        "account": if connected { Some(integration.account) } else { None },
        "connection_method": method,
        "profile": config.integration_profiles.get("gitlab"),
    }))
}

pub async fn gitlab_connect(
    State(st): State<Arc<AppState>>,
    Json(input): Json<IntegrationTokenInput>,
) -> Result<Json<Value>, ApiError> {
    let token = check_token(&input.token)?;
    let user = gitlab_request(token, "/user").await?;
    let account = user
        .get("username")
        .and_then(Value::as_str)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| {
            response(
                StatusCode::BAD_GATEWAY,
                "GitLab did not return an account name.",
            )
        })?
        .to_string();
    let profile = profile_from_fields(
        profile_field(&user, "id"),
        profile_field(&user, "name").or_else(|| Some(account.clone())),
        profile_field(&user, "public_email"),
        profile_field(&user, "avatar_url"),
    );
    let (updated, previous, previous_profile) = {
        let mut config = st.config.lock().unwrap();
        let previous = config.gitlab.clone();
        let previous_profile = config.integration_profiles.get("gitlab").cloned();
        config.integration_oauth.remove("gitlab");
        config.gitlab = GitLabIntegration {
            token: token.to_string(),
            account: account.clone(),
        };
        config
            .integration_profiles
            .insert("gitlab".to_string(), profile);
        (config.clone(), previous, previous_profile)
    };
    if let Err(error) = save_config(&updated) {
        let mut config = st.config.lock().unwrap();
        config.gitlab = previous;
        restore_profile(&mut config, "gitlab", previous_profile);
        return Err(error);
    }
    Ok(Json(json!({ "connected": true, "account": account })))
}

pub async fn gitlab_disconnect(State(st): State<Arc<AppState>>) -> Result<Json<Value>, ApiError> {
    let updated = {
        let mut config = st.config.lock().unwrap();
        config.integration_oauth.remove("gitlab");
        config.integration_profiles.remove("gitlab");
        config.gitlab = GitLabIntegration::default();
        config.clone()
    };
    save_config(&updated)?;
    Ok(Json(json!({ "connected": false })))
}

pub async fn gitlab_search(
    State(st): State<Arc<AppState>>,
    Json(input): Json<IntegrationSearchInput>,
) -> Result<Json<Value>, ApiError> {
    let query = validated_query(&input.query)?;
    let token = st.config.lock().unwrap().gitlab.token.clone();
    if token.is_empty() {
        return Err(response(
            StatusCode::UNAUTHORIZED,
            "Connect GitLab before searching.",
        ));
    }
    let payload = gitlab_request(
        &token,
        &format!(
            "/search?scope=issues&search={}",
            percent_encode_query(query)
        ),
    )
    .await?;
    let issues = payload.as_array().cloned().unwrap_or_default();
    Ok(Json(json!({ "gitlab_issues": issues })))
}

// Query values are percent-encoded without changing the endpoint's static path.
fn percent_encode_query(value: &str) -> String {
    let mut encoded = String::new();
    for byte in value.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~') {
            encoded.push(byte as char);
        } else {
            use std::fmt::Write;
            let _ = write!(encoded, "%{byte:02X}");
        }
    }
    encoded
}

fn jira_site(site: &str) -> Result<String, ApiError> {
    let site = site.trim().trim_end_matches('/');
    let normalized = if site.starts_with("https://") {
        site.to_string()
    } else {
        format!("https://{site}")
    };
    let url = reqwest::Url::parse(&normalized).map_err(|_| {
        response(
            StatusCode::BAD_REQUEST,
            "Enter a valid Jira Cloud site URL.",
        )
    })?;
    let host = url.host_str().unwrap_or_default().to_ascii_lowercase();
    if url.scheme() != "https"
        || !host.ends_with(".atlassian.net")
        || host.len() <= ".atlassian.net".len()
        || url.path() != "/"
        || url.query().is_some()
        || url.username() != ""
        || url.password().is_some()
    {
        return Err(response(
            StatusCode::BAD_REQUEST,
            "Use an HTTPS Jira Cloud site ending in .atlassian.net.",
        ));
    }
    Ok(format!("https://{host}"))
}

async fn jira_request(
    site: &str,
    email: &str,
    token: &str,
    path: &str,
    body: Option<Value>,
) -> Result<Value, ApiError> {
    let url = format!("{site}/rest/api/3{path}");
    let client = reqwest::Client::new();
    let request = if let Some(body) = body {
        client.post(url).json(&body)
    } else {
        client.get(url)
    };
    let result = request
        .basic_auth(email, Some(token))
        .header(reqwest::header::ACCEPT, "application/json")
        .send()
        .await
        .map_err(|_| response(StatusCode::BAD_GATEWAY, "Could not reach Jira."))?;
    service_json_error(result, "Jira").await
}

pub async fn jira_status(State(st): State<Arc<AppState>>) -> Json<Value> {
    let config = st.config.lock().unwrap();
    let integration = config.jira.clone();
    let oauth = crate::integration_oauth::is_oauth_connected(&config, "jira");
    let connected = oauth || !integration.token.is_empty();
    let method = if oauth {
        "oauth"
    } else if !integration.token.is_empty() {
        "token"
    } else {
        "none"
    };
    Json(json!({
        "connected": connected,
        "account": if connected { Some(integration.account) } else { None },
        "connection_method": method,
        "profile": config.integration_profiles.get("jira"),
    }))
}

pub async fn jira_connect(
    State(st): State<Arc<AppState>>,
    Json(input): Json<JiraConnectInput>,
) -> Result<Json<Value>, ApiError> {
    let token = check_token(&input.token)?;
    let email = input.email.trim();
    if email.is_empty() || email.len() > 320 || !email.contains('@') {
        return Err(response(
            StatusCode::BAD_REQUEST,
            "Enter the Atlassian account email for this API token.",
        ));
    }
    let site = jira_site(&input.site)?;
    let user = jira_request(&site, email, token, "/myself", None).await?;
    let account = user
        .get("displayName")
        .and_then(Value::as_str)
        .or_else(|| user.get("emailAddress").and_then(Value::as_str))
        .unwrap_or("Jira account")
        .to_string();
    let avatar_url = user
        .pointer("/avatarUrls/48x48")
        .and_then(Value::as_str)
        .or_else(|| user.pointer("/avatarUrls/32x32").and_then(Value::as_str))
        .map(str::to_string);
    let profile = profile_from_fields(
        profile_field(&user, "accountId"),
        profile_field(&user, "displayName").or_else(|| Some(account.clone())),
        profile_field(&user, "emailAddress").or_else(|| Some(email.to_string())),
        avatar_url,
    );
    let (updated, previous, previous_profile) = {
        let mut config = st.config.lock().unwrap();
        let previous = config.jira.clone();
        let previous_profile = config.integration_profiles.get("jira").cloned();
        config.integration_oauth.remove("jira");
        config.jira = JiraIntegration {
            token: token.to_string(),
            email: email.to_string(),
            site,
            account: account.clone(),
        };
        config
            .integration_profiles
            .insert("jira".to_string(), profile);
        (config.clone(), previous, previous_profile)
    };
    if let Err(error) = save_config(&updated) {
        let mut config = st.config.lock().unwrap();
        config.jira = previous;
        restore_profile(&mut config, "jira", previous_profile);
        return Err(error);
    }
    Ok(Json(json!({ "connected": true, "account": account })))
}

pub async fn jira_disconnect(State(st): State<Arc<AppState>>) -> Result<Json<Value>, ApiError> {
    let updated = {
        let mut config = st.config.lock().unwrap();
        config.integration_oauth.remove("jira");
        config.integration_profiles.remove("jira");
        config.jira = JiraIntegration::default();
        config.clone()
    };
    save_config(&updated)?;
    Ok(Json(json!({ "connected": false })))
}

pub async fn jira_search(
    State(st): State<Arc<AppState>>,
    Json(input): Json<IntegrationSearchInput>,
) -> Result<Json<Value>, ApiError> {
    let query = validated_query(&input.query)?;
    let integration = st.config.lock().unwrap().jira.clone();
    if integration.token.is_empty() {
        return Err(response(
            StatusCode::UNAUTHORIZED,
            "Connect Jira before searching.",
        ));
    }
    let escaped = query.replace('\\', "\\\\").replace('"', "\\\"");
    let payload = jira_request(
        &integration.site,
        &integration.email,
        &integration.token,
        "/search/jql",
        Some(json!({
            "jql": format!(r#"text ~ "{escaped}" ORDER BY updated DESC"#),
            "maxResults": 10,
            "fields": ["summary", "description", "status", "assignee", "project", "updated"]
        })),
    )
    .await?;
    let issues = payload.get("issues").cloned().unwrap_or_else(|| json!([]));
    let issues = issues.as_array().into_iter().flatten().map(|issue| {
        let fields = issue.get("fields").unwrap_or(&Value::Null);
        let key = issue.get("key").and_then(Value::as_str).unwrap_or_default();
        json!({
            "key": key,
            "summary": fields.get("summary").and_then(Value::as_str).unwrap_or("Untitled issue"),
            "description": fields.get("description").map(|value| value.to_string()),
            "url": format!("{}/browse/{key}", integration.site),
            "status": fields.pointer("/status/name").and_then(Value::as_str),
            "assignee": fields.pointer("/assignee/displayName").and_then(Value::as_str),
            "project": fields.pointer("/project/name").and_then(Value::as_str),
            "updated": fields.get("updated").and_then(Value::as_str),
        })
    }).collect::<Vec<_>>();
    Ok(Json(json!({ "jira_issues": issues })))
}

async fn asana_request(token: &str, url: &str) -> Result<Value, ApiError> {
    let result = reqwest::Client::new()
        .get(url)
        .bearer_auth(token)
        .header(reqwest::header::ACCEPT, "application/json")
        .send()
        .await
        .map_err(|_| response(StatusCode::BAD_GATEWAY, "Could not reach Asana."))?;
    service_json_error(result, "Asana").await
}

pub async fn asana_status(State(st): State<Arc<AppState>>) -> Json<Value> {
    let config = st.config.lock().unwrap();
    let integration = config.asana.clone();
    let oauth = crate::integration_oauth::is_oauth_connected(&config, "asana");
    let connected = oauth || !integration.token.is_empty();
    Json(json!({
        "connected": connected,
        "account": if connected { Some(integration.account) } else { None },
        "connection_method": if oauth { "oauth" } else if connected { "token" } else { "none" },
        "profile": config.integration_profiles.get("asana"),
    }))
}

pub async fn asana_connect(
    State(st): State<Arc<AppState>>,
    Json(input): Json<AsanaConnectInput>,
) -> Result<Json<Value>, ApiError> {
    let token = check_token(&input.token)?;
    let workspace_gid = input.workspace_gid.trim();
    if workspace_gid.is_empty()
        || workspace_gid.len() > 100
        || !workspace_gid
            .chars()
            .all(|character| character.is_ascii_digit())
    {
        return Err(response(
            StatusCode::BAD_REQUEST,
            "Enter a valid Asana workspace ID.",
        ));
    }
    let user = asana_request(
        token,
        "https://app.asana.com/api/1.0/users/me?opt_fields=name,email,photo,workspaces.gid,workspaces.name",
    )
    .await?;
    let data = user.get("data").unwrap_or(&Value::Null);
    let workspace = data
        .get("workspaces")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .find(|workspace| workspace.get("gid").and_then(Value::as_str) == Some(workspace_gid))
        .ok_or_else(|| {
            response(
                StatusCode::FORBIDDEN,
                "That Asana workspace is not available to this account.",
            )
        })?;
    let account = format!(
        "{} · {}",
        data.get("name")
            .and_then(Value::as_str)
            .unwrap_or("Asana account"),
        workspace
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or("Workspace")
    );
    let photo = data.get("photo").unwrap_or(&Value::Null);
    let profile = profile_from_fields(
        profile_field(data, "gid"),
        profile_field(data, "name"),
        profile_field(data, "email"),
        photo
            .get("image_128x128")
            .and_then(Value::as_str)
            .or_else(|| photo.get("image_60x60").and_then(Value::as_str))
            .map(str::to_string),
    );
    let (updated, previous, previous_profile) = {
        let mut config = st.config.lock().unwrap();
        let previous = config.asana.clone();
        let previous_profile = config.integration_profiles.get("asana").cloned();
        config.integration_oauth.remove("asana");
        config.asana = AsanaIntegration {
            token: token.to_string(),
            workspace_gid: workspace_gid.to_string(),
            account: account.clone(),
        };
        config
            .integration_profiles
            .insert("asana".to_string(), profile);
        (config.clone(), previous, previous_profile)
    };
    if let Err(error) = save_config(&updated) {
        let mut config = st.config.lock().unwrap();
        config.asana = previous;
        restore_profile(&mut config, "asana", previous_profile);
        return Err(error);
    }
    Ok(Json(json!({ "connected": true, "account": account })))
}

pub async fn asana_disconnect(State(st): State<Arc<AppState>>) -> Result<Json<Value>, ApiError> {
    let updated = {
        let mut config = st.config.lock().unwrap();
        config.integration_oauth.remove("asana");
        config.integration_profiles.remove("asana");
        config.asana = AsanaIntegration::default();
        config.clone()
    };
    save_config(&updated)?;
    Ok(Json(json!({ "connected": false })))
}

pub async fn asana_search(
    State(st): State<Arc<AppState>>,
    Json(input): Json<IntegrationSearchInput>,
) -> Result<Json<Value>, ApiError> {
    let query = validated_query(&input.query)?;
    let integration = st.config.lock().unwrap().asana.clone();
    if integration.token.is_empty() {
        return Err(response(
            StatusCode::UNAUTHORIZED,
            "Connect Asana before searching.",
        ));
    }
    let url = reqwest::Url::parse(&format!(
        "https://app.asana.com/api/1.0/workspaces/{}/tasks/search",
        integration.workspace_gid
    ))
    .map_err(|_| {
        response(
            StatusCode::BAD_REQUEST,
            "The saved Asana workspace ID is invalid.",
        )
    })?;
    let mut url = url;
    url.query_pairs_mut()
        .append_pair("text", query)
        .append_pair("limit", "20")
        .append_pair(
            "opt_fields",
            "gid,name,notes,permalink_url,due_on,completed,assignee.name,projects.name,modified_at",
        );
    let payload = asana_request(&integration.token, url.as_str()).await?;
    let tasks = payload
        .get("data")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .map(|task| {
            let gid = task.get("gid").and_then(Value::as_str).unwrap_or_default();
            json!({
                "gid": gid,
                "name": task.get("name").and_then(Value::as_str),
                "notes": task.get("notes").and_then(Value::as_str),
                "permalink_url": task.get("permalink_url").and_then(Value::as_str),
                "due_on": task.get("due_on").and_then(Value::as_str),
                "completed": task.get("completed").and_then(Value::as_bool).unwrap_or(false),
                "assignee": task.get("assignee").and_then(|value| value.get("name")).and_then(Value::as_str),
                "projects": task.get("projects").and_then(Value::as_array).map(|projects| {
                    projects.iter().filter_map(|project| project.get("name").and_then(Value::as_str)).collect::<Vec<_>>()
                }).unwrap_or_default(),
            })
        })
        .collect::<Vec<_>>();
    Ok(Json(json!({ "asana_tasks": tasks })))
}

async fn todoist_request(token: &str, url: reqwest::Url) -> Result<Value, ApiError> {
    let result = reqwest::Client::new()
        .get(url)
        .bearer_auth(token)
        .header(reqwest::header::ACCEPT, "application/json")
        .send()
        .await
        .map_err(|_| response(StatusCode::BAD_GATEWAY, "Could not reach Todoist."))?;
    service_json_error(result, "Todoist").await
}

pub async fn todoist_status(State(st): State<Arc<AppState>>) -> Json<Value> {
    let config = st.config.lock().unwrap();
    let integration = config.todoist.clone();
    let oauth = crate::integration_oauth::is_oauth_connected(&config, "todoist");
    let connected = oauth || !integration.token.is_empty();
    let method = if oauth {
        "oauth"
    } else if !integration.token.is_empty() {
        "token"
    } else {
        "none"
    };
    Json(json!({
        "connected": connected,
        "account": if connected { Some(integration.account) } else { None },
        "connection_method": method,
        "profile": config.integration_profiles.get("todoist"),
    }))
}

pub async fn todoist_connect(
    State(st): State<Arc<AppState>>,
    Json(input): Json<IntegrationTokenInput>,
) -> Result<Json<Value>, ApiError> {
    let token = check_token(&input.token)?;
    let url = reqwest::Url::parse("https://api.todoist.com/api/v1/user")
        .expect("static Todoist URL is valid");
    let user = todoist_request(token, url).await?;
    let account = user
        .get("full_name")
        .and_then(Value::as_str)
        .filter(|name| !name.trim().is_empty())
        .unwrap_or("Todoist account")
        .to_string();
    let profile = profile_from_fields(
        profile_field(&user, "id"),
        profile_field(&user, "full_name").or_else(|| Some(account.clone())),
        profile_field(&user, "email"),
        profile_field(&user, "avatar_big").or_else(|| profile_field(&user, "avatar_medium")),
    );
    let (updated, previous, previous_profile) = {
        let mut config = st.config.lock().unwrap();
        let previous = config.todoist.clone();
        let previous_profile = config.integration_profiles.get("todoist").cloned();
        config.integration_oauth.remove("todoist");
        config.todoist = TodoistIntegration {
            token: token.to_string(),
            account: account.clone(),
        };
        config
            .integration_profiles
            .insert("todoist".to_string(), profile);
        (config.clone(), previous, previous_profile)
    };
    if let Err(error) = save_config(&updated) {
        let mut config = st.config.lock().unwrap();
        config.todoist = previous;
        restore_profile(&mut config, "todoist", previous_profile);
        return Err(error);
    }
    Ok(Json(json!({ "connected": true, "account": account })))
}

pub async fn todoist_disconnect(State(st): State<Arc<AppState>>) -> Result<Json<Value>, ApiError> {
    let updated = {
        let mut config = st.config.lock().unwrap();
        config.integration_oauth.remove("todoist");
        config.integration_profiles.remove("todoist");
        config.todoist = TodoistIntegration::default();
        config.clone()
    };
    save_config(&updated)?;
    Ok(Json(json!({ "connected": false })))
}

fn mcp_token_status(config: &Config, service: &str, token: &str) -> Json<Value> {
    let oauth = crate::integration_oauth::is_oauth_connected(config, service);
    let token_connected = !token.trim().is_empty();
    Json(json!({
        "connected": oauth || token_connected,
        "account": if oauth { Some(format!("{} account", service)) } else if token_connected { Some(format!("{} API token", service)) } else { None },
        "connection_method": if oauth { "oauth" } else if token_connected { "token" } else { "none" },
        "profile": config.integration_profiles.get(service),
    }))
}

/// Status for service-hosted MCP integrations that use CrewBot's shared OAuth
/// account store instead of a service-specific REST adapter.
pub async fn remote_mcp_status(
    State(st): State<Arc<AppState>>,
    Path(service): Path<String>,
) -> Result<Json<Value>, ApiError> {
    if crate::integration_oauth::endpoint(&service).is_none() {
        return Err(response(
            StatusCode::NOT_FOUND,
            "Integration was not found.",
        ));
    }
    let config = st.config.lock().unwrap();
    Ok(mcp_token_status(&config, &service, ""))
}

pub async fn remote_mcp_disconnect(
    State(st): State<Arc<AppState>>,
    Path(service): Path<String>,
) -> Result<Json<Value>, ApiError> {
    if crate::integration_oauth::endpoint(&service).is_none() {
        return Err(response(
            StatusCode::NOT_FOUND,
            "Integration was not found.",
        ));
    }
    let (updated, previous_credentials, previous_accounts, previous_profile) = {
        let mut config = st.config.lock().unwrap();
        let previous_credentials = config.integration_oauth.remove(&service);
        let previous_accounts = config.integration_oauth_accounts.remove(&service);
        let previous_profile = config.integration_profiles.remove(&service);
        (
            config.clone(),
            previous_credentials,
            previous_accounts,
            previous_profile,
        )
    };
    if let Err(error) = save_config(&updated) {
        let mut config = st.config.lock().unwrap();
        if let Some(credentials) = previous_credentials {
            config
                .integration_oauth
                .insert(service.clone(), credentials);
        }
        if let Some(accounts) = previous_accounts {
            config
                .integration_oauth_accounts
                .insert(service.clone(), accounts);
        }
        if let Some(profile) = previous_profile {
            config.integration_profiles.insert(service, profile);
        }
        return Err(error);
    }
    Ok(Json(json!({ "connected": false })))
}

pub async fn render_status(State(st): State<Arc<AppState>>) -> Json<Value> {
    let config = st.config.lock().unwrap();
    mcp_token_status(&config, "render", &config.render.token)
}

pub async fn render_connect(
    State(st): State<Arc<AppState>>,
    Json(input): Json<IntegrationTokenInput>,
) -> Result<Json<Value>, ApiError> {
    let token = check_token(&input.token)?;
    crate::mcp::validate_remote_mcp_token(crate::mcp::RemoteMcpProvider::Render, token)
        .await
        .map_err(|message| response(StatusCode::UNAUTHORIZED, &message))?;
    let (updated, previous) = {
        let mut config = st.config.lock().unwrap();
        let previous = config.render.clone();
        config.render.token = token.to_string();
        (config.clone(), previous)
    };
    if let Err(error) = save_config(&updated) {
        st.config.lock().unwrap().render = previous;
        return Err(error);
    }
    Ok(Json(
        json!({ "connected": true, "account": "Render API token", "connection_method": "token" }),
    ))
}

pub async fn render_disconnect(State(st): State<Arc<AppState>>) -> Result<Json<Value>, ApiError> {
    let updated = {
        let mut config = st.config.lock().unwrap();
        config.integration_oauth.remove("render");
        config.integration_profiles.remove("render");
        config.render = RenderIntegration::default();
        config.clone()
    };
    save_config(&updated)?;
    Ok(Json(json!({ "connected": false })))
}

pub async fn cloudflare_status(State(st): State<Arc<AppState>>) -> Json<Value> {
    let config = st.config.lock().unwrap();
    mcp_token_status(&config, "cloudflare", &config.cloudflare.token)
}

pub async fn cloudflare_connect(
    State(st): State<Arc<AppState>>,
    Json(input): Json<IntegrationTokenInput>,
) -> Result<Json<Value>, ApiError> {
    let token = check_token(&input.token)?;
    crate::mcp::validate_remote_mcp_token(crate::mcp::RemoteMcpProvider::Cloudflare, token)
        .await
        .map_err(|message| response(StatusCode::UNAUTHORIZED, &message))?;
    let (updated, previous) = {
        let mut config = st.config.lock().unwrap();
        let previous = config.cloudflare.clone();
        config.cloudflare.token = token.to_string();
        (config.clone(), previous)
    };
    if let Err(error) = save_config(&updated) {
        st.config.lock().unwrap().cloudflare = previous;
        return Err(error);
    }
    Ok(Json(
        json!({ "connected": true, "account": "Cloudflare API token", "connection_method": "token" }),
    ))
}

pub async fn cloudflare_disconnect(
    State(st): State<Arc<AppState>>,
) -> Result<Json<Value>, ApiError> {
    let updated = {
        let mut config = st.config.lock().unwrap();
        config.integration_oauth.remove("cloudflare");
        config.integration_profiles.remove("cloudflare");
        config.cloudflare = CloudflareIntegration::default();
        config.clone()
    };
    save_config(&updated)?;
    Ok(Json(json!({ "connected": false })))
}

pub async fn vercel_status(State(st): State<Arc<AppState>>) -> Json<Value> {
    let config = st.config.lock().unwrap();
    mcp_token_status(&config, "vercel", "")
}

pub async fn vercel_disconnect(State(st): State<Arc<AppState>>) -> Result<Json<Value>, ApiError> {
    let updated = {
        let mut config = st.config.lock().unwrap();
        config.integration_oauth.remove("vercel");
        config.integration_profiles.remove("vercel");
        config.integration_oauth_accounts.remove("vercel");
        config.clone()
    };
    save_config(&updated)?;
    Ok(Json(json!({ "connected": false })))
}

pub async fn todoist_search(
    State(st): State<Arc<AppState>>,
    Json(input): Json<IntegrationSearchInput>,
) -> Result<Json<Value>, ApiError> {
    let query = input.query.trim();
    if query.is_empty() || query.len() > 1024 {
        return Err(response(
            StatusCode::BAD_REQUEST,
            "Enter a Todoist filter between 1 and 1,024 characters.",
        ));
    }
    let integration = st.config.lock().unwrap().todoist.clone();
    if integration.token.is_empty() {
        return Err(response(
            StatusCode::UNAUTHORIZED,
            "Connect Todoist before searching.",
        ));
    }
    let mut url = reqwest::Url::parse("https://api.todoist.com/api/v1/tasks/filter")
        .expect("static Todoist URL is valid");
    url.query_pairs_mut()
        .append_pair("query", query)
        .append_pair("limit", "50");
    let payload = todoist_request(&integration.token, url).await?;
    let tasks = payload
        .get("results")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .map(|task| {
            let id = task.get("id").map(Value::to_string).unwrap_or_default();
            let id = id.trim_matches('"');
            let due = task.get("due").unwrap_or(&Value::Null);
            json!({
                "id": id,
                "content": task.get("content").and_then(Value::as_str),
                "description": task.get("description").and_then(Value::as_str),
                "priority": task.get("priority").and_then(Value::as_i64),
                "due": {
                    "date": due.get("date").and_then(Value::as_str),
                    "string": due.get("string").and_then(Value::as_str),
                    "datetime": due.get("datetime").and_then(Value::as_str),
                },
                "url": format!("https://app.todoist.com/app/task/{id}"),
            })
        })
        .collect::<Vec<_>>();
    Ok(Json(json!({ "todoist_tasks": tasks })))
}

fn action_text<'a>(
    value: &'a Option<String>,
    label: &str,
    max: usize,
) -> Result<&'a str, ApiError> {
    let value = value.as_deref().map(str::trim).unwrap_or_default();
    if value.is_empty() || value.len() > max {
        return Err(response(
            StatusCode::BAD_REQUEST,
            &format!("Enter a {label} between 1 and {max} characters."),
        ));
    }
    Ok(value)
}

fn optional_action_text<'a>(
    value: &'a Option<String>,
    max: usize,
) -> Result<Option<&'a str>, ApiError> {
    let value = value
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty());
    if value.is_some_and(|value| value.len() > max) {
        return Err(response(
            StatusCode::BAD_REQUEST,
            "An integration field is too long.",
        ));
    }
    Ok(value)
}

fn api_url(base: &str, segments: &[&str]) -> Result<reqwest::Url, ApiError> {
    let mut url = reqwest::Url::parse(base)
        .map_err(|_| response(StatusCode::INTERNAL_SERVER_ERROR, "Invalid service URL."))?;
    {
        let mut path = url.path_segments_mut().map_err(|_| {
            response(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Invalid service URL path.",
            )
        })?;
        for segment in segments {
            path.push(segment);
        }
    }
    Ok(url)
}

async fn integration_write_response(
    request: reqwest::RequestBuilder,
    service: &str,
) -> Result<Value, ApiError> {
    let provider_response = request.send().await.map_err(|_| {
        response(
            StatusCode::BAD_GATEWAY,
            &format!("Could not reach {service}."),
        )
    })?;
    let status = provider_response.status();
    let text = provider_response.text().await.unwrap_or_default();
    if !status.is_success() {
        let payload = serde_json::from_str::<Value>(&text).unwrap_or(Value::Null);
        let detail = payload
            .get("message")
            .or_else(|| payload.get("error_description"))
            .or_else(|| payload.get("error"))
            .and_then(Value::as_str)
            .filter(|value| !value.is_empty())
            .unwrap_or("the service rejected the change");
        return Err(response(
            StatusCode::BAD_GATEWAY,
            &format!(
                "{service} returned HTTP {}: {}",
                status.as_u16(),
                detail.chars().take(360).collect::<String>()
            ),
        ));
    }
    if text.trim().is_empty() {
        return Ok(json!({ "ok": true, "service": service, "http_status": status.as_u16() }));
    }
    serde_json::from_str(&text).map_err(|_| {
        response(
            StatusCode::BAD_GATEWAY,
            &format!("{service} returned an unreadable response."),
        )
    })
}

fn slack_action_check(payload: Value) -> Result<Value, ApiError> {
    if payload.get("ok").and_then(Value::as_bool) == Some(false) {
        let code = payload
            .get("error")
            .and_then(Value::as_str)
            .unwrap_or("unknown_error");
        return Err(response(
            StatusCode::BAD_GATEWAY,
            &format!(
                "Slack rejected the change: {}.",
                code.chars().take(160).collect::<String>()
            ),
        ));
    }
    Ok(payload)
}

/// Execute an explicitly allowlisted write against the connected service's
/// official API. This is called only from CrewBot's approval-gated Agent tool.
pub async fn integration_action(
    state: Arc<AppState>,
    input: IntegrationActionInput,
) -> Result<Value, String> {
    let result = integration_action_inner(state, input).await;
    result.map_err(|error| error.1)
}

async fn integration_action_inner(
    state: Arc<AppState>,
    input: IntegrationActionInput,
) -> Result<Value, ApiError> {
    let service = input.service.trim().to_ascii_lowercase();
    let action = input.action.trim().to_ascii_lowercase();
    if !matches!(
        service.as_str(),
        "notion" | "slack" | "gitlab" | "jira" | "asana" | "todoist"
    ) {
        return Err(response(
            StatusCode::BAD_REQUEST,
            "That integration is not supported by this action tool.",
        ));
    }
    let id = optional_action_text(&input.id, 200)?;
    let container_id = optional_action_text(&input.container_id, 300)?;
    let title = optional_action_text(&input.title, 500)?;
    let content_limit = if service == "slack" { 40_000 } else { 12_000 };
    let content = optional_action_text(&input.content, content_limit)?;
    let due_date = optional_action_text(&input.due_date, 80)?;
    if service == "todoist"
        && input
            .priority
            .is_some_and(|priority| !(1..=4).contains(&priority))
    {
        return Err(response(
            StatusCode::BAD_REQUEST,
            "Todoist priority must be between 1 and 4.",
        ));
    }
    let config = state.config.lock().unwrap().clone();

    match service.as_str() {
        "gitlab" => {
            let token = check_token(&config.gitlab.token)?;
            let project = container_id.ok_or_else(|| {
                response(
                    StatusCode::BAD_REQUEST,
                    "GitLab actions need container_id set to the project ID or path.",
                )
            })?;
            let client = reqwest::Client::new();
            let (method, segments, body) = match action.as_str() {
                "create_issue" => {
                    let title = action_text(&input.title, "issue title", 500)?;
                    let mut body = json!({ "title": title });
                    if let Some(content) = content { body["description"] = json!(content); }
                    if let Some(due_date) = due_date { body["due_date"] = json!(due_date); }
                    (reqwest::Method::POST, vec!["projects", project, "issues"], Some(body))
                }
                "update_issue" | "close_issue" | "reopen_issue" | "delete_issue" => {
                    let iid = id.ok_or_else(|| response(StatusCode::BAD_REQUEST, "GitLab issue actions need id set to the issue IID."))?;
                    let mut segments = vec!["projects", project, "issues", iid];
                    let (method, body) = match action.as_str() {
                        "update_issue" => {
                            let mut body = json!({});
                            if let Some(title) = title { body["title"] = json!(title); }
                            if let Some(content) = content { body["description"] = json!(content); }
                            if let Some(due_date) = due_date { body["due_date"] = json!(due_date); }
                            if body.as_object().is_some_and(serde_json::Map::is_empty) {
                                return Err(response(StatusCode::BAD_REQUEST, "Provide title, content, or due_date to update the issue."));
                            }
                            (reqwest::Method::PUT, Some(body))
                        }
                        "close_issue" => (reqwest::Method::PUT, Some(json!({ "state_event": "close" }))),
                        "reopen_issue" => (reqwest::Method::PUT, Some(json!({ "state_event": "reopen" }))),
                        _ => (reqwest::Method::DELETE, None),
                    };
                    segments.shrink_to_fit();
                    (method, segments, body)
                }
                _ => return Err(response(StatusCode::BAD_REQUEST, "GitLab supports create_issue, update_issue, close_issue, reopen_issue, and delete_issue.")),
            };
            let url = api_url("https://gitlab.com/api/v4/", &segments)?;
            let mut request = client
                .request(method, url)
                .header("PRIVATE-TOKEN", token)
                .header(reqwest::header::ACCEPT, "application/json");
            if let Some(body) = body {
                request = request.json(&body);
            }
            integration_write_response(request, "GitLab").await
        }
        "jira" => {
            let token = check_token(&config.jira.token)?;
            if config.jira.site.is_empty() || config.jira.email.is_empty() {
                return Err(response(
                    StatusCode::UNAUTHORIZED,
                    "Connect Jira before making changes.",
                ));
            }
            let client = reqwest::Client::new();
            let (method, path, body) = match action.as_str() {
                "create_issue" => {
                    let project = container_id.ok_or_else(|| {
                        response(
                            StatusCode::BAD_REQUEST,
                            "Jira issue creation needs container_id set to the project key.",
                        )
                    })?;
                    let title = action_text(&input.title, "issue title", 500)?;
                    let mut fields = json!({ "project": { "key": project }, "summary": title, "issuetype": { "name": input.issue_type.as_deref().filter(|value| !value.trim().is_empty()).unwrap_or("Task") } });
                    if let Some(content) = content {
                        fields["description"] = json!({ "type": "doc", "version": 1, "content": [{ "type": "paragraph", "content": [{ "type": "text", "text": content }] }] });
                    }
                    (
                        reqwest::Method::POST,
                        "/issue".to_string(),
                        Some(json!({ "fields": fields })),
                    )
                }
                "update_issue" | "delete_issue" | "transition_issue" => {
                    let key = id.ok_or_else(|| {
                        response(
                            StatusCode::BAD_REQUEST,
                            "Jira actions need id set to the issue key.",
                        )
                    })?;
                    let issue_path = format!("/issue/{}", percent_encode_query(key));
                    let path = if action == "transition_issue" {
                        format!("{issue_path}/transitions")
                    } else {
                        issue_path
                    };
                    let (method, body) = match action.as_str() {
                        "delete_issue" => (reqwest::Method::DELETE, None),
                        "transition_issue" => {
                            let transition =
                                action_text(&input.transition_id, "transition ID", 100)?;
                            (
                                reqwest::Method::POST,
                                Some(json!({ "transition": { "id": transition } })),
                            )
                        }
                        _ => {
                            let mut fields = json!({});
                            if let Some(title) = title {
                                fields["summary"] = json!(title);
                            }
                            if let Some(content) = content {
                                fields["description"] = json!({ "type": "doc", "version": 1, "content": [{ "type": "paragraph", "content": [{ "type": "text", "text": content }] }] });
                            }
                            if fields.as_object().is_some_and(serde_json::Map::is_empty) {
                                return Err(response(
                                    StatusCode::BAD_REQUEST,
                                    "Provide title or content to update the issue.",
                                ));
                            }
                            (reqwest::Method::PUT, Some(json!({ "fields": fields })))
                        }
                    };
                    (method, path, body)
                }
                _ => return Err(response(
                    StatusCode::BAD_REQUEST,
                    "Jira supports create_issue, update_issue, delete_issue, and transition_issue.",
                )),
            };
            let url = format!("{}/rest/api/3{}", jira_site(&config.jira.site)?, path);
            let mut request = client
                .request(method, url)
                .basic_auth(&config.jira.email, Some(token))
                .header(reqwest::header::ACCEPT, "application/json");
            if let Some(body) = body {
                request = request.json(&body);
            }
            integration_write_response(request, "Jira").await
        }
        "asana" => {
            let token = check_token(&config.asana.token)?;
            let workspace = config.asana.workspace_gid.trim();
            if workspace.is_empty() {
                return Err(response(
                    StatusCode::UNAUTHORIZED,
                    "Connect Asana before making changes.",
                ));
            }
            let client = reqwest::Client::new();
            let (method, segments, body) = match action.as_str() {
                "create_task" => {
                    let title = action_text(&input.title, "task name", 500)?;
                    let mut data = json!({ "name": title });
                    if let Some(project) = container_id { data["projects"] = json!([project]); } else { data["workspace"] = json!(workspace); }
                    if let Some(content) = content { data["notes"] = json!(content); }
                    if let Some(due_date) = due_date { data["due_on"] = json!(due_date); }
                    (reqwest::Method::POST, vec!["tasks"], Some(json!({ "data": data })))
                }
                "update_task" | "complete_task" | "reopen_task" | "delete_task" => {
                    let id = id.ok_or_else(|| response(StatusCode::BAD_REQUEST, "Asana task actions need id set to the task GID."))?;
                    let (method, body) = match action.as_str() {
                        "delete_task" => (reqwest::Method::DELETE, None),
                        "complete_task" => (reqwest::Method::PUT, Some(json!({ "data": { "completed": true } }))),
                        "reopen_task" => (reqwest::Method::PUT, Some(json!({ "data": { "completed": false } }))),
                        _ => {
                            let mut data = json!({});
                            if let Some(title) = title { data["name"] = json!(title); }
                            if let Some(content) = content { data["notes"] = json!(content); }
                            if let Some(due_date) = due_date { data["due_on"] = json!(due_date); }
                            if data.as_object().is_some_and(serde_json::Map::is_empty) {
                                return Err(response(StatusCode::BAD_REQUEST, "Provide title, content, or due_date to update the task."));
                            }
                            (reqwest::Method::PUT, Some(json!({ "data": data })))
                        }
                    };
                    (method, vec!["tasks", id], body)
                }
                _ => return Err(response(StatusCode::BAD_REQUEST, "Asana supports create_task, update_task, complete_task, reopen_task, and delete_task.")),
            };
            let url = api_url("https://app.asana.com/api/1.0/", &segments)?;
            let mut request = client
                .request(method, url)
                .bearer_auth(token)
                .header(reqwest::header::ACCEPT, "application/json");
            if let Some(body) = body {
                request = request.json(&body);
            }
            integration_write_response(request, "Asana").await
        }
        "todoist" => {
            let token = check_token(&config.todoist.token)?;
            let client = reqwest::Client::new();
            let (method, segments, body) = match action.as_str() {
                "create_task" => {
                    let title = action_text(&input.title, "task content", 500)?;
                    let mut body = json!({ "content": title });
                    if let Some(project) = container_id { body["project_id"] = json!(project); }
                    if let Some(content) = content { body["description"] = json!(content); }
                    if let Some(due_date) = due_date { body["due_date"] = json!(due_date); }
                    if let Some(priority) = input.priority { body["priority"] = json!(priority); }
                    (reqwest::Method::POST, vec!["tasks"], Some(body))
                }
                "update_task" | "complete_task" | "reopen_task" | "delete_task" => {
                    let id = id.ok_or_else(|| response(StatusCode::BAD_REQUEST, "Todoist task actions need id set to the task ID."))?;
                    let (method, segments, body) = match action.as_str() {
                        "complete_task" => (reqwest::Method::POST, vec!["tasks", id, "close"], None),
                        "reopen_task" => (reqwest::Method::POST, vec!["tasks", id, "reopen"], None),
                        "delete_task" => (reqwest::Method::DELETE, vec!["tasks", id], None),
                        _ => {
                            let mut body = json!({});
                            if let Some(title) = title { body["content"] = json!(title); }
                            if let Some(content) = content { body["description"] = json!(content); }
                            if let Some(due_date) = due_date { body["due_date"] = json!(due_date); }
                            if let Some(priority) = input.priority { body["priority"] = json!(priority); }
                            if body.as_object().is_some_and(serde_json::Map::is_empty) {
                                return Err(response(StatusCode::BAD_REQUEST, "Provide title, content, due_date, or priority to update the task."));
                            }
                            (reqwest::Method::POST, vec!["tasks", id], Some(body))
                        }
                    };
                    (method, segments, body)
                }
                _ => return Err(response(StatusCode::BAD_REQUEST, "Todoist supports create_task, update_task, complete_task, reopen_task, and delete_task.")),
            };
            let url = api_url("https://api.todoist.com/api/v1/", &segments)?;
            let mut request = client
                .request(method, url)
                .bearer_auth(token)
                .header(reqwest::header::ACCEPT, "application/json");
            if let Some(body) = body {
                request = request.json(&body);
            }
            integration_write_response(request, "Todoist").await
        }
        "slack" => {
            let token = check_token(&config.slack.token)?;
            let client = reqwest::Client::new();
            let (method, endpoint, mut body) = match action.as_str() {
                "post_message" => {
                    let channel = container_id.ok_or_else(|| {
                        response(
                            StatusCode::BAD_REQUEST,
                            "Slack messages need container_id set to the channel ID.",
                        )
                    })?;
                    let content = action_text(&input.content, "message", 40_000)?;
                    let mut body = json!({ "channel": channel, "text": content });
                    if let Some(thread) = input
                        .thread_id
                        .as_deref()
                        .filter(|value| !value.trim().is_empty())
                    {
                        body["thread_ts"] = json!(thread);
                    }
                    (
                        reqwest::Method::POST,
                        "https://slack.com/api/chat.postMessage",
                        body,
                    )
                }
                "update_message" | "delete_message" => {
                    let channel = container_id.ok_or_else(|| {
                        response(
                            StatusCode::BAD_REQUEST,
                            "Slack message actions need container_id set to the channel ID.",
                        )
                    })?;
                    let ts = id.ok_or_else(|| {
                        response(
                            StatusCode::BAD_REQUEST,
                            "Slack message actions need id set to the message timestamp.",
                        )
                    })?;
                    let mut body = json!({ "channel": channel, "ts": ts });
                    if action == "update_message" {
                        body["text"] = json!(action_text(&input.content, "message", 40_000)?);
                    }
                    (
                        reqwest::Method::POST,
                        if action == "update_message" {
                            "https://slack.com/api/chat.update"
                        } else {
                            "https://slack.com/api/chat.delete"
                        },
                        body,
                    )
                }
                _ => {
                    return Err(response(
                        StatusCode::BAD_REQUEST,
                        "Slack supports post_message, update_message, and delete_message.",
                    ))
                }
            };
            body.as_object_mut()
                .expect("Slack action body is an object")
                .retain(|_, value| !value.is_null());
            let result = integration_write_response(
                client
                    .request(method, endpoint)
                    .bearer_auth(token)
                    .json(&body),
                "Slack",
            )
            .await?;
            slack_action_check(result)
        }
        "notion" => {
            let token = check_token(&config.notion.token)?;
            let client = reqwest::Client::new();
            let (method, url, body) = match action.as_str() {
                "create_page" => {
                    let parent = container_id.ok_or_else(|| {
                        response(
                            StatusCode::BAD_REQUEST,
                            "Notion page creation needs container_id set to a parent page ID.",
                        )
                    })?;
                    let title = action_text(&input.title, "page title", 200)?;
                    let mut body = json!({ "parent": { "page_id": parent }, "properties": { "title": { "title": [{ "text": { "content": title } }] } } });
                    if let Some(content) = content {
                        body["children"] = json!(notion_paragraph_blocks(&content));
                    }
                    (
                        reqwest::Method::POST,
                        "https://api.notion.com/v1/pages".to_string(),
                        Some(body),
                    )
                }
                "update_page" | "append_content" | "archive_page" => {
                    let id = id.ok_or_else(|| {
                        response(
                            StatusCode::BAD_REQUEST,
                            "Notion page actions need id set to the page ID.",
                        )
                    })?;
                    let page_url =
                        api_url("https://api.notion.com/v1/", &["pages", id])?.to_string();
                    match action.as_str() {
                        "update_page" => {
                            let title = action_text(&input.title, "page title", 200)?;
                            (
                                reqwest::Method::PATCH,
                                page_url,
                                Some(
                                    json!({ "properties": { "title": { "title": [{ "text": { "content": title } }] } } }),
                                ),
                            )
                        }
                        "append_content" => {
                            let content = action_text(&input.content, "page content", 12_000)?;
                            let blocks = notion_paragraph_blocks(&content);
                            let url =
                                api_url("https://api.notion.com/v1/", &["blocks", id, "children"])?
                                    .to_string();
                            (
                                reqwest::Method::PATCH,
                                url,
                                Some(json!({ "children": blocks })),
                            )
                        }
                        _ => (
                            reqwest::Method::PATCH,
                            page_url,
                            Some(json!({ "in_trash": true })),
                        ),
                    }
                }
                _ => return Err(response(
                    StatusCode::BAD_REQUEST,
                    "Notion supports create_page, update_page, append_content, and archive_page.",
                )),
            };
            let mut request = client
                .request(method, url)
                .bearer_auth(token)
                .header("Notion-Version", "2026-12-01")
                .header(reqwest::header::ACCEPT, "application/json");
            if let Some(body) = body {
                request = request.json(&body);
            }
            integration_write_response(request, "Notion").await
        }
        _ => unreachable!(),
    }
}

fn notion_paragraph_blocks(value: &str) -> Vec<Value> {
    value
        .chars()
        .collect::<Vec<_>>()
        .chunks(2000)
        .map(|chunk| {
            let text = chunk.iter().collect::<String>();
            json!({
                "object": "block",
                "type": "paragraph",
                "paragraph": {
                    "rich_text": [{ "type": "text", "text": { "content": text } }]
                }
            })
        })
        .collect()
}
