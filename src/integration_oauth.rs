//! Browser based OAuth linking for service-hosted MCP endpoints.

use crate::{AppState, Config};
use axum::{
    extract::{Path, Query, State},
    http::{header, HeaderValue, StatusCode},
    response::{Html, IntoResponse, Response},
    Json,
};
use rmcp::transport::auth::{
    default_oauth_http_client, AuthError, AuthorizationManager, AuthorizationRequest,
    AuthorizationSession, CredentialStore, OAuthClientConfig, OAuthHttpClient,
    OAuthHttpClientError, OAuthHttpClientFuture, OAuthHttpRequest, StoredCredentials,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex, OnceLock},
    time::{Duration, Instant},
};

const LOGIN_TIMEOUT: Duration = Duration::from_secs(300);
const GOOGLE_WORKSPACE_CLIENT_ID: &str =
    "398403584556-r1fij69ommgtm8r5gj8sce9mqrvgk4ih.apps.googleusercontent.com";
const GOOGLE_OAUTH_BROKER_TOKEN_URL: &str = "https://google-oauth-broker.acerctl.workers.dev/token";
const GOOGLE_OAUTH_BROKER_HEALTH_URL: &str =
    "https://google-oauth-broker.acerctl.workers.dev/healthz";
const GOOGLE_WORKSPACE_SERVICES: &[&str] = &[
    "gmail",
    "google_calendar",
    "google_drive",
    "google_docs",
    "google_sheets",
    "google_slides",
    "google_chat",
    "google_tasks",
    "google_people",
];

/// One additional OAuth account attached to a service. The first account is
/// kept in `Config::integration_oauth` for compatibility with existing CrewBot
/// installs; these entries hold all later accounts.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IntegrationOAuthAccount {
    pub id: String,
    pub account: String,
    #[serde(default)]
    pub profile: Option<crate::integrations::IntegrationProfile>,
    pub credentials: Value,
}

#[derive(Clone, Serialize)]
struct IntegrationOAuthAccountSummary {
    id: String,
    account: String,
    profile: Option<crate::integrations::IntegrationProfile>,
}

/// Owner-provided app credentials for services that require an OAuth app
/// registration instead of supporting public-client registration.
#[derive(Clone, Default, Serialize, Deserialize)]
pub struct OAuthClientRegistration {
    pub client_id: String,
    pub client_secret: String,
}

impl std::fmt::Debug for OAuthClientRegistration {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("OAuthClientRegistration")
            .field("client_id", &self.client_id)
            .field("client_secret", &"[redacted]")
            .finish()
    }
}

fn loopback_redirect_uri() -> String {
    let port = crate::db::env_var("CREWBOT_PORT")
        .and_then(|value| value.parse::<u16>().ok())
        .unwrap_or(8787);
    format!("http://127.0.0.1:{port}/api/integrations/oauth/callback")
}

fn requires_registered_client(service: &str) -> bool {
    matches!(
        service,
        "asana"
            | "slack"
            | "gmail"
            | "google_calendar"
            | "google_drive"
            | "google_docs"
            | "google_sheets"
            | "google_slides"
            | "google_chat"
            | "google_tasks"
            | "google_people"
            | "hubspot"
    )
}

fn is_google_workspace_service(service: &str) -> bool {
    GOOGLE_WORKSPACE_SERVICES.contains(&service)
}

fn google_workspace_client() -> OAuthClientRegistration {
    OAuthClientRegistration {
        client_id: GOOGLE_WORKSPACE_CLIENT_ID.to_string(),
        client_secret: String::new(),
    }
}

fn client_for_service(config: &Config, service: &str) -> Option<OAuthClientRegistration> {
    if is_google_workspace_service(service) {
        Some(google_workspace_client())
    } else {
        config.integration_oauth_clients.get(service).cloned()
    }
}

struct GoogleWorkspaceOAuthHttpClient {
    default_client: Arc<dyn OAuthHttpClient>,
    broker_client: reqwest::Client,
}

impl GoogleWorkspaceOAuthHttpClient {
    fn new() -> Result<Self, AuthError> {
        let default_client: Arc<dyn OAuthHttpClient> = Arc::new(default_oauth_http_client()?);
        let broker_client = reqwest::Client::builder()
            .user_agent(concat!("CrewBot/", env!("CARGO_PKG_VERSION")))
            .timeout(Duration::from_secs(30))
            .build()
            .map_err(|error| AuthError::InternalError(error.to_string()))?;
        Ok(Self {
            default_client,
            broker_client,
        })
    }
}

impl OAuthHttpClient for GoogleWorkspaceOAuthHttpClient {
    fn execute(&self, request: OAuthHttpRequest) -> OAuthHttpClientFuture<'_> {
        let uri = request.request.uri().clone();
        if uri.scheme_str() == Some("https")
            && uri.host() == Some("oauth2.googleapis.com")
            && uri.path() == "/token"
        {
            let broker_client = self.broker_client.clone();
            let body = request.request.body().clone();
            let timeout = request.timeout;
            return Box::pin(async move {
                let mut builder = broker_client
                    .post(GOOGLE_OAUTH_BROKER_TOKEN_URL)
                    .header(
                        reqwest::header::CONTENT_TYPE,
                        "application/x-www-form-urlencoded",
                    )
                    .header(reqwest::header::ACCEPT, "application/json")
                    .body(body);
                if let Some(timeout) = timeout {
                    builder = builder.timeout(timeout);
                }
                let upstream = builder.send().await?;
                let status = oauth2::http::StatusCode::from_u16(upstream.status().as_u16())
                    .map_err(|error| Box::new(error) as OAuthHttpClientError)?;
                let body = upstream.bytes().await?;
                oauth2::http::Response::builder()
                    .status(status)
                    .header(
                        oauth2::http::header::CONTENT_TYPE,
                        "application/json; charset=utf-8",
                    )
                    .body(body.to_vec())
                    .map_err(|error| Box::new(error) as OAuthHttpClientError)
            });
        }

        let host = uri.host().unwrap_or_default();
        let allowed_google_host = uri.scheme_str() == Some("https")
            && (host == "accounts.google.com" || host.ends_with(".googleapis.com"));
        if allowed_google_host {
            self.default_client.execute(request)
        } else {
            Box::pin(async {
                Err(Box::new(std::io::Error::other(
                    "Google OAuth requested an unapproved endpoint.",
                )) as OAuthHttpClientError)
            })
        }
    }
}

async fn authorization_manager(
    resource: &'static str,
    service: &str,
) -> Result<AuthorizationManager, AuthError> {
    if is_google_workspace_service(service) {
        let client = Arc::new(GoogleWorkspaceOAuthHttpClient::new()?);
        AuthorizationManager::new_with_oauth_http_client(resource, client).await
    } else {
        AuthorizationManager::new(resource).await
    }
}

async fn google_oauth_broker_ready() -> bool {
    let Ok(client) = reqwest::Client::builder()
        .user_agent(concat!("CrewBot/", env!("CARGO_PKG_VERSION")))
        .timeout(Duration::from_secs(3))
        .build()
    else {
        return false;
    };
    let Ok(response) = client.get(GOOGLE_OAUTH_BROKER_HEALTH_URL).send().await else {
        return false;
    };
    if !response.status().is_success() {
        return false;
    }
    response
        .json::<Value>()
        .await
        .ok()
        .and_then(|value| value.get("ready").and_then(Value::as_bool))
        .unwrap_or(false)
}

fn requires_client_metadata_url(service: &str) -> bool {
    service == "vercel"
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum AttemptState {
    Pending,
    Exchanging,
    Connected,
    Failed,
    Expired,
}

struct Attempt {
    service: String,
    account_id: Option<String>,
    state: String,
    session: Arc<AuthorizationSession>,
    created_at: Instant,
    status: AttemptState,
    message: Option<String>,
}

static ATTEMPTS: OnceLock<Mutex<HashMap<String, Attempt>>> = OnceLock::new();

fn attempts() -> &'static Mutex<HashMap<String, Attempt>> {
    ATTEMPTS.get_or_init(|| Mutex::new(HashMap::new()))
}

/// The integrations whose service-hosted MCP endpoints support OAuth metadata
/// and public-client registration. The service owns the authorization screen.
pub(crate) fn endpoint(service: &str) -> Option<&'static str> {
    match service {
        "linear" => Some("https://mcp.linear.app/mcp"),
        "notion" => Some("https://mcp.notion.com/mcp"),
        "gitlab" => Some("https://gitlab.com/api/v4/mcp"),
        "jira" => Some("https://mcp.atlassian.com/v2/mcp"),
        "asana" => Some("https://mcp.asana.com/v2/mcp"),
        "slack" => Some("https://mcp.slack.com/mcp"),
        "todoist" => Some("https://ai.todoist.net/mcp"),
        "cloudflare" => Some("https://mcp.cloudflare.com/mcp"),
        "vercel" => Some("https://mcp.vercel.com"),
        "gmail" => Some("https://gmailmcp.googleapis.com/mcp/v1self"),
        "google_calendar" => Some("https://calendarmcp.googleapis.com/mcp/v1self"),
        "google_drive" => Some("https://drivemcp.googleapis.com/mcp/v1self"),
        "google_docs" => Some("https://docsmcp.googleapis.com/mcp/v1self"),
        "google_sheets" => Some("https://sheetsmcp.googleapis.com/mcp/v1self"),
        "google_slides" => Some("https://slidesmcp.googleapis.com/mcp/v1self"),
        "google_chat" => Some("https://chatmcp.googleapis.com/mcp/v1self"),
        "google_tasks" => Some("https://tasksmcp.googleapis.com/mcp/v1self"),
        "google_people" => Some("https://people.googleapis.com/mcp/v1"),
        "hubspot" => Some("https://mcp.hubspot.com"),
        _ => None,
    }
}

pub(crate) fn is_oauth_connected(config: &Config, service: &str) -> bool {
    config
        .integration_oauth
        .get(service)
        .is_some_and(credentials_have_token)
        || config
            .integration_oauth_accounts
            .get(service)
            .is_some_and(|accounts| {
                accounts
                    .values()
                    .any(|account| credentials_have_token(&account.credentials))
            })
}

fn credentials_have_token(credentials: &Value) -> bool {
    credentials.get("token_response").is_some_and(|tokens| {
        tokens
            .get("access_token")
            .and_then(Value::as_str)
            .is_some_and(|token| !token.is_empty())
            || tokens
                .get("refresh_token")
                .and_then(Value::as_str)
                .is_some_and(|token| !token.is_empty())
    })
}

pub(crate) fn oauth_account_ids(config: &Config, service: &str) -> Vec<String> {
    let mut ids = Vec::new();
    if config
        .integration_oauth
        .get(service)
        .is_some_and(credentials_have_token)
    {
        ids.push("default".to_string());
    }
    if let Some(accounts) = config.integration_oauth_accounts.get(service) {
        ids.extend(
            accounts
                .values()
                .filter(|account| credentials_have_token(&account.credentials))
                .map(|account| account.id.clone()),
        );
    }
    ids
}

pub(crate) fn oauth_account_label(
    config: &Config,
    service: &str,
    account_id: &str,
) -> Option<String> {
    if account_id == "default" {
        return Some(service_account(config, service));
    }
    config
        .integration_oauth_accounts
        .get(service)
        .and_then(|accounts| accounts.get(account_id))
        .map(|account| account.account.clone())
}

fn service_account(config: &Config, service: &str) -> String {
    match service {
        "notion" => config.notion.workspace.clone(),
        "linear" => config.linear.account.clone(),
        "gitlab" => config.gitlab.account.clone(),
        "jira" => config.jira.account.clone(),
        "asana" => config.asana.account.clone(),
        "slack" => config.slack.workspace.clone(),
        "todoist" => config.todoist.account.clone(),
        _ => format!("{} account", display_service(service)),
    }
}

fn account_summaries(config: &Config, service: &str) -> Vec<IntegrationOAuthAccountSummary> {
    let mut summaries = Vec::new();
    if config
        .integration_oauth
        .get(service)
        .is_some_and(credentials_have_token)
    {
        summaries.push(IntegrationOAuthAccountSummary {
            id: "default".to_string(),
            account: service_account(config, service),
            profile: config.integration_profiles.get(service).cloned(),
        });
    }
    if let Some(accounts) = config.integration_oauth_accounts.get(service) {
        summaries.extend(
            accounts
                .values()
                .filter(|account| credentials_have_token(&account.credentials))
                .map(|account| IntegrationOAuthAccountSummary {
                    id: account.id.clone(),
                    account: account.account.clone(),
                    profile: account.profile.clone(),
                }),
        );
    }
    summaries.sort_by(|left, right| match (left.id.as_str(), right.id.as_str()) {
        ("default", "default") => std::cmp::Ordering::Equal,
        ("default", _) => std::cmp::Ordering::Less,
        (_, "default") => std::cmp::Ordering::Greater,
        _ => left.id.cmp(&right.id),
    });

    // The old UI exposed a prefix of CrewBot's random internal connection ID as
    // though it were an ID supplied by Linear. Give profile-less connections
    // neutral labels and reserve any already assigned numbers first.
    let prefix = format!("{} connection ", display_service(service));
    let mut used_numbers = summaries
        .iter()
        .filter_map(|summary| summary.account.strip_prefix(&prefix)?.parse::<usize>().ok())
        .collect::<std::collections::BTreeSet<_>>();
    for summary in &mut summaries {
        if let Some(identity) = summary
            .profile
            .as_ref()
            .and_then(|profile| profile_account_label(service, profile))
        {
            summary.account = identity;
            continue;
        }
        let old_generic_label = summary.account == format!("{} account", display_service(service))
            || summary
                .account
                .starts_with(&format!("{} account · ", display_service(service)));
        if !old_generic_label && summary.account.starts_with(&prefix) {
            continue;
        }
        let mut number = 1;
        while used_numbers.contains(&number) {
            number += 1;
        }
        used_numbers.insert(number);
        summary.account = format!("{prefix}{number}");
    }
    summaries
}

fn profile_account_label(
    service: &str,
    profile: &crate::integrations::IntegrationProfile,
) -> Option<String> {
    let identity = profile
        .name
        .as_deref()
        .or(profile.email.as_deref())
        .filter(|identity| !identity.trim().is_empty());
    if service == "linear" {
        if let Some(workspace) = profile
            .workspace_name
            .as_deref()
            .filter(|workspace| !workspace.trim().is_empty())
        {
            return Some(match identity {
                Some(identity) if !identity.eq_ignore_ascii_case(workspace) => {
                    format!("{identity} · {workspace}")
                }
                _ => workspace.to_string(),
            });
        }
    }
    identity.map(str::to_string)
}

/// The user ID can identify the same person across more than one workspace.
/// Use the hosted MCP's workspace ID to decide whether this is a duplicate.
fn same_linear_account(
    left: &crate::integrations::IntegrationProfile,
    right: &crate::integrations::IntegrationProfile,
) -> Option<bool> {
    Some(left.workspace_id.as_deref()? == right.workspace_id.as_deref()?)
}

fn remove_new_oauth_account(
    state: &Arc<AppState>,
    service: &str,
    account_id: &str,
) -> Result<(), String> {
    let mut config = state.config.lock().unwrap();
    if let Some(accounts) = config.integration_oauth_accounts.get_mut(service) {
        accounts.remove(account_id);
        if accounts.is_empty() {
            config.integration_oauth_accounts.remove(service);
        }
    }
    crate::save_config(&config)
        .map_err(|error| format!("Could not safely discard the attempted account: {error}"))
}

async fn linear_account_is_already_linked(
    state: Arc<AppState>,
    account_id: &str,
    profile: &crate::integrations::IntegrationProfile,
) -> Result<bool, String> {
    if profile.workspace_id.is_none() {
        return Err("Linear did not return a workspace ID, so CrewBot could not safely check for a duplicate. The existing links were kept.".to_string());
    }

    let existing = {
        let config = state.config.lock().unwrap();
        account_summaries(&config, "linear")
            .into_iter()
            .filter(|account| account.id != account_id)
            .map(|account| (account.id, account.profile))
            .collect::<Vec<_>>()
    };

    for (existing_id, cached_profile) in existing {
        let existing_profile = if cached_profile
            .as_ref()
            .is_some_and(|profile| profile.workspace_id.is_some())
        {
            cached_profile.expect("profile was checked above")
        } else {
            let existing_token = access_token_for_account(state.clone(), "linear", &existing_id)
                .await
                .map_err(|_| {
                    "CrewBot could not verify an existing Linear connection. The new account was not added; retry after the connection is available.".to_string()
                })?;
            crate::mcp::linear_account_profile(&existing_token)
                .await
                .ok_or_else(|| {
                    "Linear did not return profile details for an existing connection, so CrewBot could not safely check for a duplicate. The new account was not added.".to_string()
                })?
        };

        let same = same_linear_account(profile, &existing_profile).ok_or_else(|| {
            "Linear did not return enough account identity information to distinguish this workspace. The new account was not added.".to_string()
        })?;

        // Backfill profiles on older rows so users can distinguish their
        // linked workspaces in the integration page.
        let mut config = state.config.lock().unwrap();
        if existing_id == "default" {
            let label = profile_account_label("linear", &existing_profile)
                .unwrap_or_else(|| "Linear account".to_string());
            set_service_account(
                &mut config,
                "linear",
                &label,
                Some(existing_profile.clone()),
            );
        } else if let Some(existing) = config
            .integration_oauth_accounts
            .get_mut("linear")
            .and_then(|accounts| accounts.get_mut(&existing_id))
        {
            existing.account = profile_account_label("linear", &existing_profile)
                .unwrap_or_else(|| "Linear account".to_string());
            existing.profile = Some(existing_profile);
        }
        crate::save_config(&config).map_err(|_| {
            "CrewBot could not save the Linear account details. The new account was not added."
                .to_string()
        })?;

        if same {
            return Ok(true);
        }
    }
    Ok(false)
}

fn next_connection_label(
    config: &Config,
    service: &str,
    excluded_account_id: Option<&str>,
    profile: Option<&crate::integrations::IntegrationProfile>,
) -> String {
    if let Some(profile) = profile {
        if let Some(label) = profile_account_label(service, profile) {
            return label;
        }
    }
    let prefix = format!("{} connection ", display_service(service));
    let used = account_summaries(config, service)
        .into_iter()
        .filter(|account| Some(account.id.as_str()) != excluded_account_id)
        .filter_map(|account| account.account.strip_prefix(&prefix)?.parse::<usize>().ok())
        .collect::<std::collections::BTreeSet<_>>();
    let mut number = 1;
    while used.contains(&number) {
        number += 1;
    }
    format!("{prefix}{number}")
}

#[derive(Clone)]
struct ConfigCredentialStore {
    state: Arc<AppState>,
    service: String,
    account_id: Option<String>,
}

impl ConfigCredentialStore {
    fn new(state: Arc<AppState>, service: &str, account_id: Option<String>) -> Self {
        Self {
            state,
            service: service.to_string(),
            account_id,
        }
    }
}

#[async_trait::async_trait]
impl CredentialStore for ConfigCredentialStore {
    async fn load(&self) -> Result<Option<StoredCredentials>, AuthError> {
        let config = self
            .state
            .config
            .lock()
            .map_err(|error| AuthError::CredentialStoreError(error.to_string()))?;
        let value = if let Some(account_id) = &self.account_id {
            config
                .integration_oauth_accounts
                .get(&self.service)
                .and_then(|accounts| accounts.get(account_id))
                .map(|account| account.credentials.clone())
        } else {
            config.integration_oauth.get(&self.service).cloned()
        };
        value
            .map(serde_json::from_value)
            .transpose()
            .map_err(|error| AuthError::CredentialStoreError(error.to_string()))
    }

    async fn save(&self, credentials: StoredCredentials) -> Result<(), AuthError> {
        let value = serde_json::to_value(credentials)
            .map_err(|error| AuthError::CredentialStoreError(error.to_string()))?;
        let mut config = self
            .state
            .config
            .lock()
            .map_err(|error| AuthError::CredentialStoreError(error.to_string()))?;
        if let Some(account_id) = &self.account_id {
            let accounts = config
                .integration_oauth_accounts
                .entry(self.service.clone())
                .or_default();
            let account =
                accounts
                    .entry(account_id.clone())
                    .or_insert_with(|| IntegrationOAuthAccount {
                        id: account_id.clone(),
                        account: format!("{} account", display_service(&self.service)),
                        profile: None,
                        credentials: Value::Null,
                    });
            account.credentials = value;
        } else {
            config.integration_oauth.insert(self.service.clone(), value);
        }
        crate::save_config(&config)
            .map_err(|error| AuthError::CredentialStoreError(error.to_string()))
    }

    async fn clear(&self) -> Result<(), AuthError> {
        let mut config = self
            .state
            .config
            .lock()
            .map_err(|error| AuthError::CredentialStoreError(error.to_string()))?;
        if let Some(account_id) = &self.account_id {
            if let Some(accounts) = config.integration_oauth_accounts.get_mut(&self.service) {
                accounts.remove(account_id);
                if accounts.is_empty() {
                    config.integration_oauth_accounts.remove(&self.service);
                }
            }
        } else {
            config.integration_oauth.remove(&self.service);
            config.integration_profiles.remove(&self.service);
        }
        crate::save_config(&config)
            .map_err(|error| AuthError::CredentialStoreError(error.to_string()))
    }
}

pub(crate) async fn access_token_for_account(
    state: Arc<AppState>,
    service: &str,
    account_id: &str,
) -> Result<String, String> {
    let Some(resource) = endpoint(service) else {
        return Err("OAuth linking is not supported for this integration.".to_string());
    };
    let (stored, registered_client) = {
        let config = state.config.lock().unwrap();
        (
            if account_id == "default" {
                config.integration_oauth.get(service).cloned()
            } else {
                config
                    .integration_oauth_accounts
                    .get(service)
                    .and_then(|accounts| accounts.get(account_id))
                    .map(|account| account.credentials.clone())
            },
            client_for_service(&config, service),
        )
    };
    let Some(stored) = stored else {
        return Err("No OAuth connection is stored for this integration.".to_string());
    };
    if let Some(registered_client) = registered_client.as_ref() {
        let stored_client_id = stored
            .get("client_id")
            .and_then(Value::as_str)
            .unwrap_or_default();
        if registered_client.client_id != stored_client_id {
            return Err(format!("Reconnect {service}; its OAuth app changed."));
        }
    }
    if token_is_fresh(&stored) {
        if let Some(token) = stored
            .pointer("/token_response/access_token")
            .and_then(Value::as_str)
            .filter(|token| !token.is_empty())
        {
            return Ok(token.to_string());
        }
    }

    let mut manager = authorization_manager(resource, service)
        .await
        .map_err(|error| format!("Could not refresh the {service} connection: {error}"))?;
    manager.set_credential_store(ConfigCredentialStore::new(
        state,
        service,
        (account_id != "default").then(|| account_id.to_string()),
    ));
    let initialized = manager
        .initialize_from_store()
        .await
        .map_err(|error| format!("Could not refresh the {service} connection: {error}"))?;
    if !initialized {
        return Err(format!("Reconnect {service} to continue."));
    }
    if let Some(registered_client) = registered_client {
        let scopes = stored
            .get("granted_scopes")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .map(str::to_owned)
            .collect::<Vec<_>>();
        let client_config =
            OAuthClientConfig::new(registered_client.client_id, loopback_redirect_uri())
                .with_scopes(scopes);
        let client_config = if is_google_workspace_service(service) {
            client_config
        } else {
            client_config.with_client_secret(registered_client.client_secret)
        };
        manager
            .configure_client(client_config)
            .map_err(|error| format!("Could not refresh the {service} connection: {error}"))?;
    }
    manager
        .get_access_token()
        .await
        .map_err(|error| format!("Could not refresh the {service} connection: {error}"))
}

#[derive(Deserialize)]
pub struct ClientConfigInput {
    #[serde(default)]
    client_id: String,
    #[serde(default)]
    client_secret: String,
    #[serde(default)]
    client_metadata_url: Option<String>,
}

pub async fn client_config(
    State(state): State<Arc<AppState>>,
    Path(service): Path<String>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    if is_google_workspace_service(&service) {
        return Ok(Json(json!({
            "configured": google_oauth_broker_ready().await,
            "client_id": "",
            "redirect_uri": "",
            "managed": true,
        })));
    }
    if requires_client_metadata_url(&service) {
        let config = state.config.lock().unwrap();
        let client_metadata_url = config
            .integration_oauth_client_metadata_urls
            .get(&service)
            .cloned()
            .unwrap_or_default();
        return Ok(Json(json!({
            "configured": !client_metadata_url.trim().is_empty(),
            "client_id": "",
            "client_metadata_url": client_metadata_url,
            "redirect_uri": loopback_redirect_uri(),
        })));
    }
    if !requires_registered_client(&service) {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "This integration does not require a custom OAuth app.",
        ));
    }
    let registration = {
        let config = state.config.lock().unwrap();
        config
            .integration_oauth_clients
            .get(&service)
            .cloned()
            .unwrap_or_default()
    };
    Ok(Json(json!({
        "configured": !registration.client_id.trim().is_empty() && !registration.client_secret.is_empty(),
        "client_id": registration.client_id,
        "redirect_uri": loopback_redirect_uri(),
    })))
}

pub async fn save_client_config(
    State(state): State<Arc<AppState>>,
    Path(service): Path<String>,
    Json(input): Json<ClientConfigInput>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    if is_google_workspace_service(&service) {
        return Err(error(
            StatusCode::FORBIDDEN,
            "Google Workspace OAuth is managed by this installation.",
        ));
    }
    if requires_client_metadata_url(&service) {
        let metadata_url = input
            .client_metadata_url
            .unwrap_or_default()
            .trim()
            .to_string();
        let valid_url = reqwest::Url::parse(&metadata_url).ok().is_some_and(|url| {
            url.scheme() == "https"
                && url.host_str().is_some()
                && url.username().is_empty()
                && url.password().is_none()
                && url.fragment().is_none()
        });
        if !valid_url || metadata_url.len() > 2048 {
            return Err(error(
                StatusCode::BAD_REQUEST,
                "Enter the HTTPS URL of your Vercel Client ID Metadata Document.",
            ));
        }
        let (updated, previous) = {
            let mut config = state.config.lock().unwrap();
            let previous = config
                .integration_oauth_client_metadata_urls
                .get(&service)
                .cloned();
            config
                .integration_oauth_client_metadata_urls
                .insert(service.clone(), metadata_url.clone());
            (config.clone(), previous)
        };
        if let Err(save_error) = crate::save_config(&updated) {
            let mut config = state.config.lock().unwrap();
            match previous {
                Some(previous) => {
                    config
                        .integration_oauth_client_metadata_urls
                        .insert(service, previous);
                }
                None => {
                    config
                        .integration_oauth_client_metadata_urls
                        .remove(&service);
                }
            }
            return Err(error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                &save_error.to_string(),
            ));
        }
        return Ok(Json(json!({
            "configured": true,
            "client_id": "",
            "client_metadata_url": metadata_url,
            "redirect_uri": loopback_redirect_uri(),
        })));
    }
    if !requires_registered_client(&service) {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "This integration does not require a custom OAuth app.",
        ));
    }
    let client_id = input.client_id.trim();
    if client_id.is_empty()
        || client_id.len() > 512
        || input.client_secret.is_empty()
        || input.client_secret.len() > 4096
    {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "Enter a valid OAuth client ID and client secret.",
        ));
    }
    let storage_service = service.clone();
    let (updated, previous, previous_oauth) = {
        let mut config = state.config.lock().unwrap();
        let previous = config
            .integration_oauth_clients
            .get(&storage_service)
            .cloned();
        let previous_oauth = config.integration_oauth.get(&service).cloned();
        if previous
            .as_ref()
            .is_some_and(|old| old.client_id != client_id)
        {
            config.integration_oauth.remove(&service);
        }
        config.integration_oauth_clients.insert(
            storage_service.clone(),
            OAuthClientRegistration {
                client_id: client_id.to_string(),
                client_secret: input.client_secret,
            },
        );
        (config.clone(), previous, previous_oauth)
    };
    if let Err(error) = crate::save_config(&updated) {
        let mut config = state.config.lock().unwrap();
        match previous {
            Some(previous) => {
                config
                    .integration_oauth_clients
                    .insert(storage_service.clone(), previous);
            }
            None => {
                config.integration_oauth_clients.remove(&storage_service);
            }
        }
        match previous_oauth {
            Some(previous) => {
                config.integration_oauth.insert(service, previous);
            }
            None => {
                config.integration_oauth.remove(&service);
            }
        }
        return Err(error_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            &error.to_string(),
        ));
    }
    Ok(Json(json!({
        "configured": true,
        "client_id": client_id,
        "redirect_uri": loopback_redirect_uri()
    })))
}

fn token_is_fresh(stored: &Value) -> bool {
    let Some(received_at) = stored.get("token_received_at").and_then(Value::as_u64) else {
        return false;
    };
    let token_response = stored.get("token_response").unwrap_or(&Value::Null);
    let Some(expires_in) = token_response.get("expires_in").and_then(Value::as_u64) else {
        return token_response
            .get("access_token")
            .and_then(Value::as_str)
            .is_some_and(|token| !token.is_empty());
    };
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_secs())
        .unwrap_or(u64::MAX);
    now < received_at.saturating_add(expires_in).saturating_sub(60)
}

#[derive(Deserialize)]
pub struct StartInput {
    service: String,
    #[serde(default)]
    add_account: bool,
}

pub async fn start(
    State(state): State<Arc<AppState>>,
    Json(input): Json<StartInput>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    if crate::db::env_var("CREWBOT_HEADLESS").as_deref() == Some("1") {
        return Err(error(
            StatusCode::NOT_IMPLEMENTED,
            "Integration browser linking is currently available in the CrewBot desktop app.",
        ));
    }
    let Some(resource) = endpoint(&input.service) else {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "This integration requires its API token or service-specific OAuth app setup.",
        ));
    };

    let id = uuid::Uuid::new_v4().simple().to_string();
    let account_id = input.add_account.then(|| id.clone());
    let redirect_uri = loopback_redirect_uri();
    let store = ConfigCredentialStore::new(state.clone(), &input.service, account_id.clone());
    let (previous, registered_client, client_metadata_url) = {
        let config = state.config.lock().unwrap();
        (
            config
                .integration_oauth
                .get(&input.service)
                .cloned()
                .or_else(|| {
                    config
                        .integration_oauth_accounts
                        .get(&input.service)
                        .and_then(|accounts| accounts.values().next())
                        .map(|account| account.credentials.clone())
                }),
            client_for_service(&config, &input.service),
            config
                .integration_oauth_client_metadata_urls
                .get(&input.service)
                .cloned(),
        )
    };
    if requires_client_metadata_url(&input.service)
        && !client_metadata_url
            .as_deref()
            .is_some_and(|url| !url.trim().is_empty())
    {
        return Err(error(
            StatusCode::PRECONDITION_FAILED,
            "Save the HTTPS Client ID Metadata Document URL before linking Vercel.",
        ));
    }
    if is_google_workspace_service(&input.service) && !google_oauth_broker_ready().await {
        return Err(error(
            StatusCode::PRECONDITION_FAILED,
            "Google Workspace sign-in is not available yet. Check the managed OAuth service and try again.",
        ));
    }
    if requires_registered_client(&input.service)
        && !registered_client.as_ref().is_some_and(|client| {
            !client.client_id.trim().is_empty()
                && (is_google_workspace_service(&input.service) || !client.client_secret.is_empty())
        })
    {
        return Err(error(
            StatusCode::PRECONDITION_FAILED,
            if is_google_workspace_service(&input.service) {
                "The Google Workspace OAuth client is not configured in this installation's backend."
            } else {
                "Save this service's OAuth app credentials before linking the account."
            },
        ));
    }

    let mut manager = authorization_manager(resource, &input.service)
        .await
        .map_err(|error| error_response(StatusCode::BAD_GATEWAY, &error.to_string()))?;
    manager.set_credential_store(store);
    let metadata = manager
        .resolve_metadata()
        .await
        .map_err(|error| error_response(StatusCode::BAD_GATEWAY, &error.to_string()))?;
    manager.set_metadata(metadata.metadata);

    let mut request = AuthorizationRequest::new(&redirect_uri)
        .with_client_name("CrewBot")
        .with_application_type("native");
    // Asana's MCP authorization server rejects any `scope` parameter. Its
    // metadata does not advertise scopes, so the normal metadata-based
    // selection leaves the parameter out; do not import an initial challenge
    // scope for this service.
    if input.service != "asana" {
        request = request.with_initial_scope_selection();
    }
    if input.service == "vercel" {
        request = request.with_client_metadata_url(
            client_metadata_url.expect("Vercel metadata URL was checked above"),
        );
    } else if let Some(client) = registered_client {
        request = request.with_preregistered_client(client.client_id);
        if !is_google_workspace_service(&input.service) {
            request = request.with_client_secret(client.client_secret);
        }
    } else if let Some(existing) = previous
        .and_then(|stored| serde_json::from_value::<StoredCredentials>(stored).ok())
        .filter(|stored| !stored.client_id.is_empty())
    {
        request = request.with_preregistered_client(existing.client_id);
    }
    let session = AuthorizationSession::new(manager, request)
        .await
        .map_err(|(_, error)| error_response(StatusCode::BAD_GATEWAY, &error.to_string()))?;
    let mut parsed = reqwest::Url::parse(&session.auth_url)
        .map_err(|error| error_response(StatusCode::BAD_GATEWAY, &error.to_string()))?;
    // Linear documents `prompt=consent` as the supported way to reopen its
    // workspace authorization flow for multi-workspace connections. Without
    // it, a second OAuth session can silently authorize the same workspace.
    if input.service == "linear"
        && input.add_account
        && !parsed.query_pairs().any(|(key, _)| key == "prompt")
    {
        parsed.query_pairs_mut().append_pair("prompt", "consent");
    }
    let auth_url = parsed.to_string();
    let oauth_state = parsed
        .query_pairs()
        .find(|(key, _)| key == "state")
        .map(|(_, value)| value.into_owned())
        .ok_or_else(|| {
            error_response(
                StatusCode::BAD_GATEWAY,
                "OAuth sign-in did not return a state value.",
            )
        })?;

    let mut pending = attempts().lock().unwrap();
    pending.retain(|_, attempt| attempt.created_at.elapsed() < Duration::from_secs(600));
    pending.insert(
        id.clone(),
        Attempt {
            service: input.service,
            account_id,
            state: oauth_state,
            session: Arc::new(session),
            created_at: Instant::now(),
            status: AttemptState::Pending,
            message: None,
        },
    );
    Ok(Json(json!({
        "id": id,
        "url": auth_url,
        "timeout_seconds": LOGIN_TIMEOUT.as_secs(),
    })))
}

#[derive(Deserialize)]
pub struct CallbackQuery {
    code: Option<String>,
    state: Option<String>,
    iss: Option<String>,
    error: Option<String>,
}

pub async fn callback(
    State(state): State<Arc<AppState>>,
    Query(query): Query<CallbackQuery>,
) -> Response {
    let Some(oauth_state) = query.state.as_deref() else {
        return callback_page(
            "Sign-in could not be completed",
            "Return to CrewBot and try linking again.",
        );
    };
    let (id, service, account_id, session) = {
        let mut pending = attempts().lock().unwrap();
        let Some((id, attempt)) = pending
            .iter_mut()
            .find(|(_, attempt)| attempt.state == oauth_state)
        else {
            return callback_page(
                "Sign-in expired",
                "Return to CrewBot and start linking again.",
            );
        };
        if attempt.created_at.elapsed() >= LOGIN_TIMEOUT {
            attempt.status = AttemptState::Expired;
            attempt.message = Some("OAuth sign-in timed out. Start linking again.".to_string());
            return callback_page(
                "Sign-in expired",
                "Return to CrewBot and start linking again.",
            );
        }
        if attempt.status != AttemptState::Pending {
            return callback_page(
                "Sign-in already processed",
                "Return to CrewBot to check the connection status.",
            );
        }
        if query.error.is_some() {
            attempt.status = AttemptState::Failed;
            attempt.message = Some(format!(
                "{} did not approve this connection.",
                attempt.service
            ));
            return callback_page(
                "Sign-in was not approved",
                "Return to CrewBot and start linking again.",
            );
        }
        let Some(code) = query.code.as_deref().filter(|code| !code.is_empty()) else {
            attempt.status = AttemptState::Failed;
            attempt.message =
                Some("The service returned without an authorization code.".to_string());
            return callback_page(
                "Sign-in could not be completed",
                "Return to CrewBot and start linking again.",
            );
        };
        attempt.status = AttemptState::Exchanging;
        (
            id.clone(),
            attempt.service.clone(),
            attempt.account_id.clone(),
            (attempt.session.clone(), code.to_string()),
        )
    };

    let (session, code) = session;
    let exchanged = session
        .handle_callback_with_issuer(&code, oauth_state, query.iss.as_deref())
        .await;
    let result = match exchanged {
        Ok(_) => session.auth_manager.get_access_token().await,
        Err(error) => Err(error),
    };
    match result {
        Ok(access_token) => {
            // The credential store writes the OAuth token and refresh material
            // before this status becomes visible to the UI.
            // Linear exposes the authenticated user through its hosted MCP
            // tools. Keep the token on that endpoint and never send it to
            // Linear's unrelated REST/GraphQL API.
            let profile = if service == "linear" {
                crate::mcp::linear_account_profile(&access_token).await
            } else {
                None
            };

            // Linear can reuse the current workspace when it authorizes a
            // second OAuth session. Never leave a duplicate row behind, and
            // fail closed if the hosted MCP response cannot prove identity.
            if service == "linear" {
                if let Some(new_account_id) = account_id.as_deref() {
                    let check = match profile.as_ref() {
                        Some(profile) => {
                            linear_account_is_already_linked(
                                state.clone(),
                                new_account_id,
                                profile,
                            )
                            .await
                        }
                        None => Err(
                            "Linear did not return profile details for the new connection, so CrewBot could not safely check for a duplicate. The new account was not added.".to_string(),
                        ),
                    };
                    let rejection = match check {
                        Ok(false) => None,
                        Ok(true) => Some(
                            "This Linear workspace is already linked. Switch to a different workspace in Linear before trying again; the existing connection was kept.".to_string(),
                        ),
                        Err(message) => Some(message),
                    };
                    if let Some(message) = rejection {
                        let failure = match remove_new_oauth_account(&state, &service, new_account_id)
                        {
                            Ok(()) => message,
                            Err(cleanup_error) => format!(
                                "{message} CrewBot could not remove the temporary connection: {cleanup_error}"
                            ),
                        };
                        mark(&id, AttemptState::Failed, Some(failure.clone()));
                        return callback_page("Linear account was not added", &failure);
                    }
                }
            }

            let account = {
                let config = state.config.lock().unwrap();
                next_connection_label(
                    &config,
                    &service,
                    account_id.as_deref().or(Some("default")),
                    profile.as_ref(),
                )
            };
            let save = {
                let mut config = state.config.lock().unwrap();
                if let Some(account_id) = &account_id {
                    let Some(credentials) = config
                        .integration_oauth_accounts
                        .get(&service)
                        .and_then(|accounts| accounts.get(account_id))
                        .map(|account| account.credentials.clone())
                    else {
                        mark(
                            &id,
                            AttemptState::Failed,
                            Some(
                                "CrewBot could not save the connection on this computer."
                                    .to_string(),
                            ),
                        );
                        return callback_page(
                            "Linking could not be completed",
                            "Return to CrewBot to see the reason, then try again.",
                        );
                    };
                    config
                        .integration_oauth_accounts
                        .entry(service.clone())
                        .or_default()
                        .insert(
                            account_id.clone(),
                            IntegrationOAuthAccount {
                                id: account_id.clone(),
                                account: account.clone(),
                                profile: profile.clone(),
                                credentials,
                            },
                        );
                } else {
                    set_service_account(&mut config, &service, &account, profile);
                }
                crate::save_config(&config)
            };
            match save {
                Ok(()) => mark(&id, AttemptState::Connected, None),
                Err(_) => mark(
                    &id,
                    AttemptState::Failed,
                    Some("CrewBot could not save the connection on this computer.".to_string()),
                ),
            }
        }
        Err(error) => mark(
            &id,
            AttemptState::Failed,
            Some(format!(
                "{} sign-in could not be completed: {error}",
                display_service(&service)
            )),
        ),
    }

    let (title, message) = {
        let pending = attempts().lock().unwrap();
        match pending.get(&id).map(|attempt| attempt.status) {
            Some(AttemptState::Connected) => (
                "Account linked",
                "You can close this tab and return to CrewBot.",
            ),
            Some(AttemptState::Failed) => (
                "Linking could not be completed",
                "Return to CrewBot to see the reason, then try again.",
            ),
            _ => (
                "Sign-in could not be completed",
                "Return to CrewBot and try linking again.",
            ),
        }
    };
    callback_page(title, message)
}

fn set_service_account(
    config: &mut Config,
    service: &str,
    account: &str,
    profile: Option<crate::integrations::IntegrationProfile>,
) {
    if let Some(profile) = profile {
        config
            .integration_profiles
            .insert(service.to_string(), profile);
    } else {
        config.integration_profiles.remove(service);
    }
    match service {
        "notion" => config.notion.workspace = account.to_string(),
        "linear" => config.linear.account = account.to_string(),
        "gitlab" => config.gitlab.account = account.to_string(),
        "jira" => config.jira.account = account.to_string(),
        "asana" => config.asana.account = account.to_string(),
        "slack" => config.slack.workspace = account.to_string(),
        "todoist" => config.todoist.account = account.to_string(),
        _ => {}
    }
}

pub async fn accounts(
    State(state): State<Arc<AppState>>,
    Path(service): Path<String>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    if endpoint(&service).is_none() {
        return Err(error(
            StatusCode::NOT_FOUND,
            "OAuth linking is not supported for this integration.",
        ));
    }
    let config = state.config.lock().unwrap();
    Ok(Json(
        json!({ "accounts": account_summaries(&config, &service) }),
    ))
}

pub async fn disconnect_account(
    State(state): State<Arc<AppState>>,
    Path((service, account_id)): Path<(String, String)>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    if endpoint(&service).is_none() {
        return Err(error(
            StatusCode::NOT_FOUND,
            "OAuth linking is not supported for this integration.",
        ));
    }
    if account_id.is_empty() || account_id.len() > 128 {
        return Err(error(StatusCode::BAD_REQUEST, "Invalid account ID."));
    }
    let previous = {
        let mut config = state.config.lock().unwrap();
        let previous = config.clone();
        if account_id == "default" {
            config.integration_oauth.remove(&service);
            config.integration_profiles.remove(&service);
        } else if let Some(accounts) = config.integration_oauth_accounts.get_mut(&service) {
            accounts.remove(&account_id);
            if accounts.is_empty() {
                config.integration_oauth_accounts.remove(&service);
            }
        }
        if let Err(error) = crate::save_config(&config) {
            *config = previous;
            return Err(error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                &error.to_string(),
            ));
        }
        previous
    };
    let _ = previous;
    Ok(Json(json!({ "connected": false })))
}

fn display_service(service: &str) -> &'static str {
    match service {
        "notion" => "Notion",
        "linear" => "Linear",
        "gitlab" => "GitLab",
        "jira" => "Jira",
        "asana" => "Asana",
        "slack" => "Slack",
        "todoist" => "Todoist",
        "render" => "Render",
        "cloudflare" => "Cloudflare",
        "vercel" => "Vercel",
        "gmail" => "Gmail",
        "google_calendar" => "Google Calendar",
        "google_drive" => "Google Drive",
        "google_docs" => "Google Docs",
        "google_sheets" => "Google Sheets",
        "google_slides" => "Google Slides",
        "google_chat" => "Google Chat",
        "google_tasks" => "Google Tasks",
        "google_people" => "Google Contacts",
        "hubspot" => "HubSpot",
        _ => "Service",
    }
}

fn mark(id: &str, status: AttemptState, message: Option<String>) {
    if let Some(attempt) = attempts().lock().unwrap().get_mut(id) {
        attempt.status = status;
        attempt.message = message;
    }
}

pub async fn status(Path(id): Path<String>) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let mut pending = attempts().lock().unwrap();
    let Some(attempt) = pending.get_mut(&id) else {
        return Err(error(StatusCode::NOT_FOUND, "OAuth sign-in was not found."));
    };
    if attempt.status == AttemptState::Pending && attempt.created_at.elapsed() >= LOGIN_TIMEOUT {
        attempt.status = AttemptState::Expired;
        attempt.message = Some("OAuth sign-in timed out. Start linking again.".to_string());
    }
    let status = match attempt.status {
        AttemptState::Pending | AttemptState::Exchanging => "pending",
        AttemptState::Connected => "connected",
        AttemptState::Failed => "failed",
        AttemptState::Expired => "expired",
    };
    let result = json!({ "status": status, "message": attempt.message });
    if attempt.status != AttemptState::Pending && attempt.status != AttemptState::Exchanging {
        pending.remove(&id);
    }
    Ok(Json(result))
}

pub async fn cancel(Path(id): Path<String>) -> Json<Value> {
    attempts().lock().unwrap().remove(&id);
    Json(json!({ "ok": true }))
}

fn error(status: StatusCode, message: &str) -> (StatusCode, Json<Value>) {
    (status, Json(json!({ "error": message })))
}

fn error_response(status: StatusCode, message: &str) -> (StatusCode, Json<Value>) {
    error(status, &format!("Could not start OAuth linking: {message}"))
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn google_workspace_oauth_client_is_managed_and_shared() {
        let config = Config::default();
        for service in GOOGLE_WORKSPACE_SERVICES {
            let client = client_for_service(&config, service).unwrap();
            assert_eq!(client.client_id, GOOGLE_WORKSPACE_CLIENT_ID);
            assert!(client.client_secret.is_empty());
        }
    }

    #[test]
    fn only_known_service_mcp_endpoints_can_start_oauth() {
        assert_eq!(endpoint("linear"), Some("https://mcp.linear.app/mcp"));
        assert_eq!(endpoint("notion"), Some("https://mcp.notion.com/mcp"));
        assert_eq!(endpoint("gitlab"), Some("https://gitlab.com/api/v4/mcp"));
        assert_eq!(endpoint("jira"), Some("https://mcp.atlassian.com/v2/mcp"));
        assert_eq!(endpoint("asana"), Some("https://mcp.asana.com/v2/mcp"));
        assert_eq!(endpoint("slack"), Some("https://mcp.slack.com/mcp"));
        assert_eq!(endpoint("todoist"), Some("https://ai.todoist.net/mcp"));
        assert_eq!(endpoint("untrusted"), None);
    }
}
