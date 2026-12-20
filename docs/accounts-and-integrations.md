# Accounts and integrations

## Account sign-in

Sign-up, sign-in, sign-out, and session checks are handled by the configured account service. The app keeps its session cookies locally in `account-session-cookies.json` under the configuration directory and sets owner-only Unix permissions when saving them. Account identities are not stored in the chat database. Existing installs rename the earlier `neon-session-cookies.json` file when the Loom file does not yet exist.

The app's current account endpoints are described in [HTTP API](http-api.md). Chat history and provider configuration remain on the local computer.

## Connected Loom servers

Headless servers signed in to the same account appear in **Account → Connected Loom servers** when `LOOM_PUBLIC_URL` is configured. Loom registers the persistent server identity and refreshes its last-seen time every minute. The account directory stores only the server name, URL, app version, and last-seen time. It does not sync chats, provider keys, settings, or the headless server's Basic Authentication token. Opening a listed URL still requires that server's own token.

If Google sign-in reports that an account is not linked, sign in with the method originally used for that Loom account, then choose **Connect Google** under **Account → Sign-in methods**. Use the same email address for both methods. Loom links the provider only after you are signed in to the existing account.

## GitHub

Connect GitHub with a personal access token from **Settings → Integrations → GitHub**. Loom verifies the token and stores it in the owner-only local config file; it never returns the credential through the MCP interface. A fine-grained token can be limited to selected repositories. Grant repository **Metadata: read** to list repositories. For repository actions through GitHub's provider MCP server, also grant **Contents: read/write** and **Pull requests: read/write** as needed. The token's grants are the upper bound on what Loom can do.

Loom uses GitHub's official hosted MCP server for Agent tools. It discovers that server's available tools when an Agent turn starts and calls the selected provider tool directly. Read-only operations follow the configured tool-access policy. Any tool that can change remote data or send information asks for approval before the call, including when Full Access is selected. Loom does not offer a local Git clone, shell, or arbitrary `git push` interface through this integration. Repository listing in Settings is a separate GitHub API view.

## Linear

Connect Linear with an API key from **Settings → Integrations → Linear**. Loom uses that credential for its issue search view and to connect to Linear's official hosted MCP server for Agent tools. The key inherits the access granted to its Linear account. Loom discovers the provider's available tools for each Agent turn; any remote change or information-sending tool requires per-action approval. Disconnecting removes the locally saved key.

## GitLab and Jira

Loom also supports read-only issue search for GitLab and Jira Cloud. Both credentials stay in Loom's local config and are not returned to Agents.

- **GitLab:** Connect a GitLab personal access token with `read_api` and `read_user` scopes. Loom uses `read_user` to verify the account and `read_api` to search issues visible to that account. It does not create, edit, or merge GitLab content.
- **Jira Cloud:** Connect the Atlassian account email, a site ending in `.atlassian.net`, and an Atlassian API token. Loom verifies the account and searches visible issues with Jira's enhanced JQL search endpoint. It does not create or edit issues.

Agents can use the corresponding read-only `loom_search_gitlab_issues` and `loom_search_jira_issues` tools when the integration is connected. Results open in the source service.

## Notion and Slack

Loom currently uses each service's official API for these token-based, read-only search integrations. It does not present a fake browser sign-in flow. A real redirect-and-return OAuth connection for these services is not implemented yet; until that exists, connect with their traditional credentials.

- **Notion:** Create an internal integration with read-content access, then share the pages or parent pages Loom should search with it. Loom searches page titles and returns matching page titles, links, and last-edited dates. See [Notion's search API](https://developers.notion.com/reference/post-search).
- **Slack:** Connect a Slack user token with the `search:read` scope. Loom searches messages visible to that user and returns message text, channel, author, and permalink. See [Slack's `search.messages` method](https://docs.slack.dev/reference/methods/search.messages/).

These two search integrations are exposed to Agents as Loom's read-only MCP tools. Their API search tools do not create, edit, or delete content. `loom_get_integrations` reports connection booleans without account identifiers or credentials.

## Browser authorization

The existing browser sign-in in **Providers** is for the configured hosted inference endpoint only. It is not an account-linking flow for GitHub, GitLab, Jira, Notion, Linear, or Slack. Other compatible inference endpoints use API keys.

## Built-in capabilities

The **Integrations** tab lists GitHub, GitLab, Jira, Notion, Linear, and Slack. Loom's built-in capabilities, including Browser Control, Internet access, Local Access, and MCP tool use, are listed separately under **Skills** and can be enabled for each Agent. Loom's built-in Agent runtime connects directly to GitHub and Linear provider MCP tools when credentials are saved. Notion, Slack, GitLab, and Jira use Loom's read-only API adapters. Loom does not provide a general-purpose editor for arbitrary remote MCP servers.

## Cloud saving

General cloud backup and chat sync are not implemented. `GET /api/account/cloud` reports whether `LOOM_CLOUD_URL` is set; `POST /api/account/cloud/sync` returns HTTP `501 Not Implemented`. The separate connected-server directory stores only server link metadata as described above.
