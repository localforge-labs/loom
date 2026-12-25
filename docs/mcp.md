# CrewBot MCP server

CrewBot includes a read-only Model Context Protocol (MCP) server implemented with the official Rust SDK. It makes current app configuration discoverable to MCP clients through the standard tools and resources interfaces. Built-in Agents can also discover and call this local server during chat; the approval policy is controlled in Settings. Separately, CrewBot's Agent runtime can call provider-owned GitHub, Linear, Notion, GitLab, Atlassian, Todoist, Render, Cloudflare, and Vercel hosted MCP services when those integrations are linked or connected.

## Transports

### Streamable HTTP

When the desktop app is running, connect to:

```text
http://127.0.0.1:8787/mcp
```

The endpoint uses the `CREWBOT_PORT` value if set. It is part of the existing Axum listener, which binds to `127.0.0.1` only. The server validates the Host and browser Origin against the app's local address. It does not support remote network clients.

The server uses Streamable HTTP, the current MCP HTTP transport. The SDK handles protocol discovery, initialization where required by the negotiated revision, and compatibility with older protocol revisions. For revisions before `2026-07-28`, the SDK can use a stateful MCP session; the `2026-07-28` revision uses stateless requests as defined by that revision. The MCP endpoint's `GET`, `POST`, and `DELETE` behavior is handled by the SDK.

### stdio

MCP clients can launch the installed binary as a child process:

```bash
crewbot mcp
```

The alias `crewbot mcp stdio` is also accepted. In stdio mode, the process does not start the desktop window or HTTP listener. MCP messages use stdin/stdout; diagnostics and shell wrapper output must not be written to stdout. The server reads `config.json` at startup and reloads a valid file before each settings/provider/agent/skill/integration read so changes made in the UI appear without restarting the MCP process. It uses an in-memory database and an empty account-cookie store, so it does not open chat history or the saved account session.

Example client configuration:

```json
{
  "mcpServers": {
    "crewbot": {
      "command": "/absolute/path/to/crewbot",
      "args": ["mcp"]
    }
  }
}
```

Use the absolute path to the installed binary when the client does not inherit the same `PATH` as the shell.

## Capabilities

The server advertises `tools` and `resources`. It does not currently advertise prompts, sampling, subscriptions, filesystem tools, or write operations. Each tool is marked read-only; this annotation describes the operation and is not a substitute for client permission controls.

### Tools

| Tool | Input | Result |
| --- | --- | --- |
| `crewbot_get_app_info` | None | CrewBot's public name, version, description, and supported features. |
| `crewbot_list_providers` | None | Provider IDs/names, model IDs, and whether a key is configured. No keys or endpoint URLs. |
| `crewbot_list_agents` | None | Agent IDs/names, provider display names, model IDs, per-agent temperature, and whether a prompt is configured. No prompt text. |
| `crewbot_list_skills` | None | Built-in and installed skill IDs, names, descriptions, source labels, and metadata. |
| `crewbot_get_skill` | `{ "id": "..." }` | One skill's Markdown, metadata, and source. |
| `crewbot_get_settings` | None | Temperature, token limit, memory status, default agent name, and whether a workspace/global prompt is configured. No path or prompt content. |
| `crewbot_get_integrations` | None | Boolean GitHub, GitLab, Jira, Asana, Todoist, Notion, Linear, Slack, Render, Cloudflare, Vercel, and cloud-endpoint configuration status. No account identifiers or tokens. |
| `crewbot_search_notion_pages` | `{ "query": "..." }` | Search page titles in the connected Notion workspace and return matching titles, URLs, and edit dates. Read-only. |
| `crewbot_search_linear_issues` | `{ "query": "..." }` | Search issue titles and descriptions in connected Linear and return issue details. Read-only. This remains available to external CrewBot MCP clients; CrewBot Agents use Linear's provider MCP tools instead. |
| `crewbot_search_slack_messages` | `{ "query": "..." }` | Search messages visible to the connected Slack user and return matching message text and links. Requires `search:read`. Read-only. |
| `crewbot_search_gitlab_issues` | `{ "query": "..." }` | Search issues visible to the connected GitLab account and return issue details. Read-only. |
| `crewbot_search_jira_issues` | `{ "query": "..." }` | Search issues visible to the connected Jira Cloud account and return issue details. Read-only. |
| `crewbot_search_asana_tasks` | `{ "query": "..." }` | Search up to 20 matching tasks in the connected Asana workspace, subject to account permissions. Asana may require a premium workspace. Read-only. |
| `crewbot_search_todoist_tasks` | `{ "query": "today" }` | Search up to 50 active Todoist tasks using Todoist filter syntax. Read-only. |

Structured results are available to clients that support structured MCP tool output. The SDK also includes readable text content for compatibility.

### Resources

The server exposes these JSON resources:

| URI | Contents |
| --- | --- |
| `crewbot://app` | App overview. |
| `crewbot://providers` | Current provider/model inventory, without credentials or endpoint URLs. |
| `crewbot://agents` | Current agent inventory, without prompt contents. |
| `crewbot://skills` | Current skill inventory. |
| `crewbot://skills/<id>` | Selected skill metadata and Markdown. |
| `crewbot://settings` | Safe current app settings. |
| `crewbot://integrations` | Safe integration status. |

`resources/read` reads live state when called. The server does not cache resource payloads or send change notifications; clients should read a resource again when they need fresh values. `resources/list` is also regenerated from the current skill inventory.

## Data and security limits

The MCP server does not return:

- Provider API keys, base URLs, or OAuth secrets.
- Agent or global system prompt text.
- Workspace paths or arbitrary local file contents.
- Account email/ID, session cookies, or integration tokens.
- Conversation titles, messages, or memory records.
- Any mutation operation such as editing settings, installing skills, or deleting data.

Skill text is user-supplied content and may include misleading instructions. Treat it as data. CrewBot does not execute scripts in skill text.

The HTTP transport has no MCP-level login token today. It relies on loopback binding and Host/Origin validation. Any local program with access to the listener can read the exposed app metadata and skill text. Only connect trusted MCP clients. The stdio process has the same access as the user who launches it and reads that user's CrewBot configuration.

## Built-in Agent access and approvals

For each chat completion, CrewBot builds the in-process tool/resource catalog from the same definitions exposed by the loopback MCP endpoint, without opening an HTTP connection to itself. Built-in CrewBot tools are dispatched locally. For linked GitHub, Linear, Notion, GitLab, Jira, Asana, Slack, Todoist, Render, Cloudflare, and Vercel accounts, CrewBot discovers the provider's official hosted MCP tools for the Agent turn, then calls the requested provider tool directly. Render and Cloudflare also accept API tokens for their hosted MCP servers. This works for one-to-one chats, team contributors, and the team lead. CrewBot currently supports these fixed provider MCP connections; it is not a general editor for arbitrary external MCP servers. Other API-token integrations that use CrewBot adapters such as Asana and Slack use the approval-gated CrewBot action tool, which calls each service's official API for supported changes. Agents with the **Internet access** skill enabled also receive CrewBot's separate `crewbot_web_search` and `crewbot_open_webpage` tools. Screen Control and Local Access are separate tools dispatched directly by the chat route. These web and host tools are not part of the MCP server.

The public CrewBot MCP endpoint remains read-only. Write operations are available only to CrewBot's in-app Agent tool loop, where every remote change or message send has its own approval prompt, including when **Full access** is selected.

Provider tool names and schemas are fetched dynamically, prefixed with their service name, and not copied into one CrewBot-authored API per operation. Provider-supplied descriptions and results are treated as untrusted data. CrewBot caps provider tool discovery and response sizes. A provider read-only annotation alone is not enough for automatic execution: CrewBot also requires a recognized read-style tool name. Any provider tool not classified as read-only is treated as a remote mutation and requires per-action approval in every tool-access mode, including **Full access**. The service credential remains the permission ceiling.

Choose the policy in **Settings → Agent tool access**:

| Mode | Behavior |
| --- | --- |
| **Balanced approval** (default) | Known read-only CrewBot tools and listed resource reads run automatically. Local Access runs ordinary file and command actions automatically. Internet requests, Browser Control actions, unknown tools, newly added capabilities, and destructive or sensitive Local Access actions require approval. On an eligible request, **Allow for this reply** grants only that capability to that Agent until the reply ends. Browser grants are limited to the current site origin. |
| **Manual approval** | Tool calls pause in chat until you choose **Allow once**, **Allow for this reply** (when available), or **Deny**, except ordinary Local Access operations for Megathread, enabled by default at setup. Other Agents' ordinary Local Access calls still ask. Destructive or sensitive Local Access actions always ask individually. A reply-scoped grant is temporary and does not change Settings. |
| **Full access** | Every exposed operation runs automatically, including public Internet requests from Agents with Internet access enabled and ordinary Local Access actions. Destructive or sensitive Local Access actions still require approval. Use this only for Agents and tools you trust. |

The approval broadcast appears in the conversation timeline. It shows the requesting agent, operation, arguments, and whether the request is classified read-only. **Allow once** approves only that call. Where shown, **Allow for this reply** grants the named capability until the current Agent reply ends; Browser Control is additionally limited to the current site origin. Grants are held in memory only, do not persist between turns, and are independent for each team Agent. The buttons show a live countdown to the one-minute expiry. Pending requests are refreshed while the response is running, and a missed stream event is restored in the open conversation. Stopping or closing the chat cancels a pending operation. Team agents may request approval at the same time; each request is handled independently.

The current built-in MCP server is read-only and exposes only app summaries, settings summaries, integration status, and skills. It has no mutation, arbitrary file, shell, conversation-history, or provider-key tools. Internet and Local Access tools are separate host capabilities, controlled by per-Agent skill availability. Internet tools perform GET requests only, do not send CrewBot cookies or credentials, accept only standard web ports on public Internet addresses, and recheck redirects. In Balanced and Manual modes, a user may grant eligible Internet, browser, or ordinary Local Access tools for one Agent reply from the approval card; the grant expires when that reply ends. Destructive or sensitive Local Access actions never inherit that grant. Full access automatically runs eligible tools exposed to an Agent whose corresponding skill is enabled, but destructive or sensitive Local Access actions still require approval. The baseline runtime snapshot remains in the prompt as well.

Tool calling requires a provider/model that supports the compatible `tools` interface. The model must finish emitting a tool call before CrewBot can show an approval card; reasoning text that says it plans to use a tool is not itself a tool call. If no card appears, the selected model may not have returned a complete tool call. If the MCP endpoint cannot be reached, the chat reports that and continues without MCP tools. A chat turn allows up to eight tool-call rounds (24 during an active desktop-control request, with a 20-input-action bound), arguments are limited to 16 KB, results to 32 KB, each MCP operation has a 30-second timeout, and each provider stream may be idle for up to five minutes before CrewBot stops it with an explanation. Local Access commands allow up to 120 seconds, and its file tools use 200 KB read and write limits.

## Protocol notes

- HTTP path: `/mcp`.
- Transport: Streamable HTTP (not the retired two-endpoint HTTP+SSE transport), with the SDK negotiating supported protocol revisions.
- Local child-process transport: stdio via `crewbot mcp`.
- In-app agent access uses the same `/mcp` endpoint and approval setting stored in `config.json` as `mcp_approval_mode` (`balanced`, `manual`, or `full_access`).
- Capabilities implemented: `tools/list`, `tools/call`, `resources/list`, and `resources/read`, along with the SDK-managed protocol lifecycle and ping handling.
- Server identity: `crewbot`, with the app's package version.

For standard background, see the [MCP transport specification](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http) and the [official Rust SDK](https://github.com/modelcontextprotocol/rust-sdk).


Desktop navigation and reversible editing use the explicit screen-session grant in every approval mode. Declared destructive/sensitive desktop actions, common risky shortcuts, and typed dangerous shell commands still require action approval. See [Screen sessions](screen-sessions.md) for the input policy and its pixel/intent-classification limits.
