# Accounts and integrations

## Account sign-in

Sign-up, sign-in, sign-out, and session checks are handled by the configured account service. The app keeps its session cookies locally in `account-session-cookies.json` under the configuration directory and sets owner-only Unix permissions when saving them. Account identities are not stored in the chat database. Existing installs rename the earlier `neon-session-cookies.json` file when the CrewBot file does not yet exist.

The app's current account endpoints are described in [HTTP API](http-api.md). Chat history and provider configuration remain on the local computer.

## Connected CrewBot servers

Headless servers signed in to the same account appear in **Account → Connected CrewBot servers** when `CREWBOT_PUBLIC_URL` is configured. CrewBot registers the persistent server identity and refreshes its last-seen time every minute. The account directory stores only the server name, URL, app version, and last-seen time. It does not sync chats, provider keys, settings, or the headless server's Basic Authentication token. Opening a listed URL still requires that server's own token.

If Google sign-in reports that an account is not linked, sign in with the method originally used for that CrewBot account, then choose **Connect Google** under **Account → Sign-in methods**. Use the same email address for both methods. CrewBot links the provider only after you are signed in to the existing account.

## GitHub

Connect GitHub with a personal access token from **Settings → Integrations → GitHub**. CrewBot verifies the token and stores it in the owner-only local config file; it never returns the credential through the MCP interface. A fine-grained token can be limited to selected repositories. Grant repository **Metadata: read** to list repositories. For repository actions through GitHub's provider MCP server, also grant **Contents: read/write** and **Pull requests: read/write** as needed. The token's grants are the upper bound on what CrewBot can do.

CrewBot uses GitHub's official hosted MCP server for Agent tools. It discovers that server's available tools when an Agent turn starts and calls the selected provider tool directly. Read-only operations follow the configured tool-access policy. Any tool that can change remote data or send information asks for approval before the call, including when Full Access is selected. CrewBot does not offer a local Git clone, shell, or arbitrary `git push` interface through this integration. Repository listing in Settings is a separate GitHub API view.

## Linear

Use **Link Linear account** from **Settings → Integrations → Linear** to authorize CrewBot through Linear's hosted MCP service. CrewBot stores the OAuth access and refresh credentials locally and discovers Linear's tools for each Agent turn. Any remote change or information-sending tool requires per-action approval. An API key remains available as a fallback; that path also powers the Integrations search view.

## GitLab and Jira

Both services can be linked with OAuth through their hosted MCP servers, or connected with API tokens. OAuth uses the service's own MCP tools; token connections use CrewBot's search and approved action routes. Credentials stay in CrewBot's owner-only local config and are not returned to Agents.

- **GitLab:** OAuth uses GitLab's hosted MCP connection. The personal access token fallback needs `api` and `read_user` scopes; CrewBot limits token-based actions to creating, editing, closing, reopening, and deleting issues.
- **Jira Cloud:** OAuth uses Atlassian's hosted MCP connection. The API token fallback needs the Atlassian account email, a site ending in `.atlassian.net`, and an Atlassian API token. Both paths are limited by the connected account's project permissions.

Agents use `crewbot_search_gitlab_issues` and `crewbot_search_jira_issues` for search and `crewbot_integration_action` for the listed changes. CrewBot asks for approval before every write, even with Full Access enabled. Results and issues open in the source service.

## Asana and Todoist

Both services support account linking through their hosted MCP services, with API tokens still available as a fallback. Todoist can link directly. Asana requires a client ID and secret from an Asana MCP app; CrewBot shows the exact redirect URL to register. Credentials remain in CrewBot's owner-only local config file and are not returned through MCP.

- **Asana:** Create a personal access token, then enter the workspace GID shown in its URL. CrewBot verifies that the workspace belongs to the token's account, searches up to 20 matching tasks, and supports creating, editing, completing, reopening, and deleting tasks. CrewBot can only make changes the connected Asana account is allowed to make. Asana's task-search endpoint may require a premium workspace. See [Asana personal access tokens](https://developers.asana.com/docs/personal-access-token) and [workspace task search](https://developers.asana.com/reference/searchtasksforworkspace).
- **Todoist:** Link the account to use Todoist's hosted MCP tools, or connect an API token. Token search uses filters such as `today`, `overdue`, or `priority 1`, and returns up to 50 matching tasks. See the [Todoist API v1 guide](https://developer.todoist.com/api/v1/).

Agents use `crewbot_search_asana_tasks` and `crewbot_search_todoist_tasks` for search and `crewbot_integration_action` for the listed task changes. CrewBot asks for approval before every write, even with Full Access enabled.

## Notion and Slack

Notion supports OAuth through its hosted MCP service and an internal integration token fallback. Slack supports account linking through its hosted MCP service when you provide the client ID and secret for a registered Slack app. CrewBot shows the callback URL to add to the app; a Slack app must also enable the MCP server and the scopes for the tools you want to use. An app-issued token remains available as a fallback.

- **Notion:** Link your account to use Notion's hosted MCP tools. Alternatively, create an internal integration with read and update content capabilities, then share the pages or parent pages CrewBot should access. See [Notion's MCP guide](https://developers.notion.com/guides/mcp/get-started-with-mcp) and [API quickstart](https://developers.notion.com/guides/notion-api/quick-start).
- **Slack:** Connect a token with `search:read` and `chat:write`. CrewBot searches messages available to the account and supports posting, editing, and deleting messages. Channel membership, message ownership, and workspace policy still apply. See [Slack's `search.messages` method](https://docs.slack.dev/reference/methods/search.messages/) and [chat methods](https://api.slack.com/methods/chat.postMessage).

Agents use each connected hosted MCP server's discovered tools for OAuth links. API-token connections use CrewBot's search and `crewbot_integration_action` tools. CrewBot asks for approval before every write, even with Full Access enabled. `crewbot_get_integrations` reports connection booleans without account identifiers or credentials.

## Render, Cloudflare, and Vercel

These integrations use the services' official hosted MCP servers, so CrewBot discovers each service's tools at the start of an Agent turn rather than maintaining a separate CrewBot tool for every operation. OAuth-linked accounts are available to all configured Agents; CrewBot asks before any remote change or information-sending action.

- **Render:** Enter a Render API key. The key's workspace and permission grants limit access. Render's MCP can manage supported services, deploys, logs, metrics, and databases. See [Render's MCP guide](https://render.com/docs/mcp-server) and [API key guide](https://render.com/docs/api-keys).
- **Cloudflare:** Link through Cloudflare OAuth, or use an API token with only the permissions needed. See [Cloudflare's MCP server guide](https://developers.cloudflare.com/agents/model-context-protocol/cloudflare/servers-for-cloudflare/).
- **Vercel:** Link with OAuth. Vercel requires a public HTTPS Client ID Metadata Document URL hosted by you, with CrewBot's displayed loopback callback URL listed in the document. CrewBot stores the metadata URL, not a client secret. See [Vercel's MCP guide](https://vercel.com/docs/agent-resources/vercel-mcp).

Render and Cloudflare API tokens connect to the same official MCP servers and are stored in CrewBot's owner-only local config. Render currently has one API-key connection; Cloudflare supports multiple OAuth-linked accounts, each of which appears as its own provider-tool set to Agents. Vercel currently uses OAuth only.

## OAuth coverage

CrewBot offers hosted MCP account linking for Linear, Notion, GitLab, Jira Cloud, Asana, Slack, Todoist, Cloudflare, and Vercel. Google Workspace services share CrewBot's managed OAuth connection: a dedicated Cloudflare Worker handles Google token exchanges, while users authorize each service separately and choose its scopes. Google integration tokens are stored in CrewBot's owner-only local config. This connection is separate from the Web OAuth client used for CrewBot sign-in through Neon. Linear, Notion, GitLab, Jira, Todoist, and Cloudflare use their service's OAuth client registration flow. Asana and Slack require an app you register with the service and its client ID and secret in CrewBot's **OAuth app setup**. Vercel uses a public HTTPS Client ID Metadata Document URL. CrewBot displays the callback URL when needed and handles sign-in, token storage, and refresh. GitHub uses its separate device flow when the build has a GitHub OAuth client configured. Render is connected with a Render API key; its published OAuth setup currently names provider-specific registered clients, so CrewBot does not claim or impersonate one. Render and Cloudflare also allow API-token connections; other listed OAuth services may have their own token fallback where shown in CrewBot. Provider permissions are controlled by the linked account, API token grants, and app scopes.

GitLab may display **Unverified Dynamic Application CrewBot** on its consent screen. This is GitLab's label for MCP clients that register automatically; it is not a warning that CrewBot failed verification. A pre-registered OAuth application can display the name configured for that application instead. See [GitLab's MCP OAuth guidance](https://docs.gitlab.com/user/model_context_protocol/mcp_server/) and [GitLab 19.3 release notes](https://docs.gitlab.com/releases/19/gitlab-19-3-released/).

## Connected account details

Integration detail pages show provider-returned name, email, profile photo, and account ID when the service supplies them. Linear's authenticated user details are read through Linear's own hosted MCP `get_user` tool; CrewBot does not send the MCP-scoped token to Linear's separate GraphQL API. Other hosted MCP services may not expose profile details, so CrewBot labels those rows as numbered connections without showing a misleading profile warning. Available profile details stay in CrewBot's local config.

Each hosted MCP integration supports multiple OAuth-linked accounts. Use **Connect another account** from that integration's detail page; each account can be disconnected on its own. Linear documents that reconnecting does not switch workspaces inside an existing auth session, so switch to the other workspace in Linear before starting the second link. CrewBot asks Linear to show consent again, checks the returned workspace/user identity against existing links, and removes the temporary attempt if it is a duplicate or its identity cannot be verified. Existing links are kept. Linear profiles can show the returned user and workspace details; CrewBot uses a numbered connection label when identity fields are unavailable. API-token connections remain a single account per integration. CrewBot keeps each OAuth account's credentials separate and exposes its account-specific MCP tools to every configured Agent, even if general MCP is disabled. Tool descriptions identify the linked account so Agents can choose the right one. Remote writes and messages still go through CrewBot's approval flow, even when an Agent has Full Access.

## Built-in capabilities

The **Integrations** tab lists GitHub, GitLab, Jira, Asana, Todoist, Notion, Linear, Slack, Render, Cloudflare, and Vercel. CrewBot's built-in capabilities, including Browser Control, Internet access, Local Access, and MCP tool use, are listed separately under **Skills** and can be enabled for each Agent. In-app Agents use each service's hosted MCP tools for linked accounts, and the existing GitHub MCP connection. Token-linked integrations that use service-hosted MCP are called directly; integrations with CrewBot API adapters use an allowlisted action tool. CrewBot asks for approval before every remote write or message send. CrewBot does not provide a general-purpose editor for arbitrary remote MCP servers.

## Cloud saving

General cloud backup and chat sync are not implemented. `GET /api/account/cloud` reports whether `CREWBOT_CLOUD_URL` is set; `POST /api/account/cloud/sync` returns HTTP `501 Not Implemented`. The separate connected-server directory stores only server link metadata as described above.
