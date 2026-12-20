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

/// Locally stored credentials for integrations that only read content.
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

#[derive(Deserialize)]
pub struct JiraConnectInput {
    token: String,
    email: String,
    site: String,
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
    let integration = st.config.lock().unwrap().notion.clone();
    Json(json!({
        "connected": !integration.token.is_empty(),
        "account": if integration.token.is_empty() { None } else { Some(integration.workspace) },
    }))
}

pub async fn notion_connect(
    State(st): State<Arc<AppState>>,
    Json(input): Json<IntegrationTokenInput>,
) -> Result<Json<Value>, ApiError> {
    let token = check_token(&input.token)?;
    notion_request(token, "").await?;
    let workspace = "Connected workspace".to_string();
    let (updated, previous) = {
        let mut config = st.config.lock().unwrap();
        let previous = config.notion.clone();
        config.notion = NotionIntegration {
            token: token.to_string(),
            workspace: workspace.clone(),
        };
        (config.clone(), previous)
    };
    if let Err(error) = save_config(&updated) {
        st.config.lock().unwrap().notion = previous;
        return Err(error);
    }
    Ok(Json(json!({ "connected": true, "account": workspace })))
}

pub async fn notion_disconnect(State(st): State<Arc<AppState>>) -> Result<Json<Value>, ApiError> {
    let updated = {
        let mut config = st.config.lock().unwrap();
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
    let integration = st.config.lock().unwrap().linear.clone();
    Json(json!({
        "connected": !integration.token.is_empty(),
        "account": if integration.token.is_empty() { None } else { Some(integration.account) },
    }))
}

pub async fn linear_connect(
    State(st): State<Arc<AppState>>,
    Json(input): Json<IntegrationTokenInput>,
) -> Result<Json<Value>, ApiError> {
    let token = check_token(&input.token)?;
    let payload = linear_request(token, "query { viewer { name email } }").await?;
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
    let (updated, previous) = {
        let mut config = st.config.lock().unwrap();
        let previous = config.linear.clone();
        config.linear = LinearIntegration {
            token: token.to_string(),
            account: account.clone(),
        };
        (config.clone(), previous)
    };
    if let Err(error) = save_config(&updated) {
        st.config.lock().unwrap().linear = previous;
        return Err(error);
    }
    Ok(Json(json!({ "connected": true, "account": account })))
}

pub async fn linear_disconnect(State(st): State<Arc<AppState>>) -> Result<Json<Value>, ApiError> {
    let updated = {
        let mut config = st.config.lock().unwrap();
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
    let integration = st.config.lock().unwrap().slack.clone();
    Json(json!({
        "connected": !integration.token.is_empty(),
        "account": if integration.token.is_empty() { None } else { Some(integration.workspace) },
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
    let (updated, previous) = {
        let mut config = st.config.lock().unwrap();
        let previous = config.slack.clone();
        config.slack = SlackIntegration {
            token: token.to_string(),
            workspace: workspace.clone(),
            user,
        };
        (config.clone(), previous)
    };
    if let Err(error) = save_config(&updated) {
        st.config.lock().unwrap().slack = previous;
        return Err(error);
    }
    Ok(Json(json!({ "connected": true, "account": workspace })))
}

pub async fn slack_disconnect(State(st): State<Arc<AppState>>) -> Result<Json<Value>, ApiError> {
    let updated = {
        let mut config = st.config.lock().unwrap();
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
    let integration = st.config.lock().unwrap().gitlab.clone();
    Json(json!({
        "connected": !integration.token.is_empty(),
        "account": if integration.token.is_empty() { None } else { Some(integration.account) },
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
    let (updated, previous) = {
        let mut config = st.config.lock().unwrap();
        let previous = config.gitlab.clone();
        config.gitlab = GitLabIntegration {
            token: token.to_string(),
            account: account.clone(),
        };
        (config.clone(), previous)
    };
    if let Err(error) = save_config(&updated) {
        st.config.lock().unwrap().gitlab = previous;
        return Err(error);
    }
    Ok(Json(json!({ "connected": true, "account": account })))
}

pub async fn gitlab_disconnect(State(st): State<Arc<AppState>>) -> Result<Json<Value>, ApiError> {
    let updated = {
        let mut config = st.config.lock().unwrap();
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
    let integration = st.config.lock().unwrap().jira.clone();
    Json(json!({
        "connected": !integration.token.is_empty(),
        "account": if integration.token.is_empty() { None } else { Some(integration.account) },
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
    let (updated, previous) = {
        let mut config = st.config.lock().unwrap();
        let previous = config.jira.clone();
        config.jira = JiraIntegration {
            token: token.to_string(),
            email: email.to_string(),
            site,
            account: account.clone(),
        };
        (config.clone(), previous)
    };
    if let Err(error) = save_config(&updated) {
        st.config.lock().unwrap().jira = previous;
        return Err(error);
    }
    Ok(Json(json!({ "connected": true, "account": account })))
}

pub async fn jira_disconnect(State(st): State<Arc<AppState>>) -> Result<Json<Value>, ApiError> {
    let updated = {
        let mut config = st.config.lock().unwrap();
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
