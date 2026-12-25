# Local HTTP API

The app serves the React interface and JSON API from the same Axum service. The default address is `http://127.0.0.1:8787`; set `CREWBOT_PORT` to change it. It binds to loopback only. JSON errors use `{ "error": "..." }`.

## Routes

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/healthz` | Minimal readiness response (`ok`), also available without server-token authentication. |
| `GET` | `/api/ping` | Health response (`crewbot`). |
| `GET` | `/api/server/info` | Server name, stable instance ID, headless status, public URL, and signed-in account ID. |
| `GET` | `/api/auth/token` | Returns a short-lived account token for the signed-in user's server-directory requests. Protected by the headless server token when server mode is enabled. |
| `GET` | `/api/state` | Initial UI state: providers, agents, settings, home and data directory. This includes configured prompts and local paths. |
| `POST` | `/api/settings` | Update global generation settings, workspace, default agent, memory toggle, and MCP approval mode. |
| `GET` | `/api/mcp/approvals` | List currently pending tool approvals, including MCP, Internet access, Browser Control, and Local Access requests whose stream event may have been missed. Each request includes `expires_at_ms` (Unix time in milliseconds) and, when an action always needs approval, `danger_reason`. |
| `POST` | `/api/mcp/approvals/{id}` | Approve or deny one pending tool call. JSON body: `{ "approved": true|false, "allow_for_task": true|false, "confirmed": true|false }`. `allow_for_task` is optional and grants only an eligible capability for the current Agent reply. `confirmed` completes the second step for a Megathread action. Pending decisions expire after one minute. |
| `GET`, `POST` | `/api/skills` | List installed and built-in skills or install a Markdown skill. |
| `PATCH`, `DELETE` | `/api/skills/{id}` | Save an override for the built-in skill or remove an installed skill. |
| `GET`, `POST` | `/api/providers` | List or create provider configurations. Keys are never included in responses; `has_key` is returned. |
| `POST` | `/api/providers/probe` | Probe a provider model-list endpoint without saving it. |
| `GET` | `/api/providers/chatgpt/status` | Read the connected ChatGPT plan account status. |
| `GET` | `/api/providers/chatgpt/usage` | Read ChatGPT plan usage windows, remaining quota percentages, reset details, and reported credits or spend controls through Codex App Server's `account/rateLimits/read` RPC. CrewBot uses `CREWBOT_CODEX_CLI` when set, otherwise `codex` on `PATH`, then the OpenBot-managed Codex runtime on Linux when present. The runtime must be signed in to the ChatGPT plan account. |
| `POST`, `GET`, `DELETE` | `/api/providers/chatgpt/oauth`, `/api/providers/chatgpt/oauth/{id}`, `/api/providers/chatgpt` | Start or poll ChatGPT plan sign-in, or disconnect the account. |
| `POST` | `/api/providers/oauth` | Start provider browser authorization. |
| `GET`, `DELETE` | `/api/providers/oauth/{id}` | Read or cancel an authorization attempt. |
| `GET` | `/api/providers/callback` | Loopback callback for the authorization flow. |
| `PATCH`, `DELETE` | `/api/providers/{id}` | Edit or remove a provider. Removing it also removes its agents. |
| `POST` | `/api/providers/{id}/models` | Fetch and save model IDs for a provider. |
| `GET`, `POST` | `/api/agents` | List or create agent profiles. |
| `PATCH`, `DELETE` | `/api/agents/{id}` | Edit or delete an Agent. Deleting it also removes its one-to-one chat and drops it from team rosters; existing team histories remain. |
| `GET`, `POST` | `/api/conversations` | Search/list conversations or create a conversation. Query `q` searches titles and message text. |
| `GET`, `PATCH`, `DELETE` | `/api/conversations/{id}` | Read, update, or delete one conversation. The read response includes messages and, for team chats, team settings. |
| `POST` | `/api/conversations/{id}/clear` | Clear a one-to-one Agent chat while keeping its conversation and setup. Send `{"keep_shared_memory":true}` to preserve CrewBot's shared memory note (the default); `false` also clears that note for all Agents. Local files stay on disk. |
| `DELETE` | `/api/conversations/{id}/messages/{mid}` | Delete one message. |
| `POST` | `/api/chat` | Submit a direct-agent turn and receive SSE events. |
| `POST` | `/api/team-chat` | Submit a team turn and receive SSE events. |
| `GET` | `/api/browser/state` | Read the current CrewBot Browser tab state. |
| `POST` | `/api/browser/open`, `/api/browser/navigate` | Open or navigate the visible Browser tab to a public HTTP(S) page or a loopback preview on this computer (`localhost`, `127.0.0.1`, or `::1`). CrewBot's own service port and private LAN addresses remain blocked. |
| `POST` | `/api/browser/layout`, `/api/browser/history`, `/api/browser/close`, `/api/browser/open-external` | Position or hide the desktop child webview, navigate history, close the tab, or open its current page in the system browser. |
| `GET` | `/api/browser/preview` | Read a short visible-text preview of the current page for a user handoff. |
| `GET` | `/api/browser/handoffs` | List pending Agent browser handoffs, which expire after one minute. |
| `POST` | `/api/browser/handoffs/{id}` | Resolve a browser handoff with `{ "action": "done|completed|skip|deny", "note": "optional" }`. |
| `GET` | `/api/account/cloud` | Report cloud endpoint configuration status. |
| `POST` | `/api/account/cloud/sync` | Placeholder; returns `501 Not Implemented`. |
| `GET` | `/api/auth/session` | Check the current account session. |
| `POST` | `/api/auth/sign-in` | Sign in with account credentials. |
| `POST` | `/api/auth/sign-up` | Create an account. |
| `POST` | `/api/auth/sign-out` | End the account session. |
| `GET`, `POST`, `DELETE` | `/api/integrations/github` | Check status, connect, or disconnect GitHub. |
| `GET`, `POST` | `/api/integrations/github/oauth` | Read OAuth configuration or exchange an authorization code. |
| `GET`, `POST` | `/api/integrations/github/device` | Start or poll device authorization. |
| `GET` | `/api/integrations/github/repos` | List repositories for the connected account. |
| `GET`, `POST`, `DELETE` | `/api/integrations/asana` | Check status, connect with a token and `workspace_gid`, or disconnect Asana. |
| `POST` | `/api/integrations/asana/search` | Search tasks in the connected Asana workspace with `{ "query": "..." }`. |
| `GET`, `POST`, `DELETE` | `/api/integrations/todoist` | Check connection status, connect with a token, or disconnect Todoist. |
| `POST` | `/api/integrations/todoist/search` | Search with a Todoist filter expression in `{ "query": "..." }`. |
| `GET`, `POST`, `DELETE` | `/api/integrations/render` | Check status, connect a Render API key, or disconnect the token connection. |
| `GET`, `POST`, `DELETE` | `/api/integrations/cloudflare` | Check status, connect a Cloudflare API token, or disconnect the token connection. OAuth accounts use the shared OAuth routes below. |
| `GET`, `DELETE` | `/api/integrations/vercel` | Check Vercel OAuth status or disconnect its tokenless OAuth connection. |
| `POST` | `/api/integrations/oauth` | Start hosted MCP OAuth linking for `linear`, `notion`, `gitlab`, `jira`, `asana`, `slack`, `todoist`, `cloudflare`, or `vercel`; accepts `{ "service": "...", "add_account": true }` to add another account without replacing existing links, then returns an authorization URL and attempt ID. Vercel requires a saved HTTPS Client ID Metadata Document URL. |
| `GET` | `/api/integrations/oauth/accounts/{service}` | List linked OAuth accounts for one supported integration. Returns account labels and provider-returned profile fields when available, never credentials. |
| `DELETE` | `/api/integrations/oauth/accounts/{service}/{account_id}` | Disconnect one OAuth account while retaining the other linked accounts for that integration. |
| `GET`, `POST` | `/api/integrations/oauth/config/{service}` | Read or save custom OAuth setup for `asana` or `slack`, or read/save Vercel's public Client ID Metadata Document URL. Secret fields are never returned. |
| `GET` | `/api/integrations/oauth/callback` | Loopback OAuth callback used by the service authorization flow. |
| `GET`, `DELETE` | `/api/integrations/oauth/{id}` | Poll OAuth link status or cancel a pending attempt. |
| `GET` | `/api/fs/home` | Return home, data, and current working-directory metadata for the file picker. |
| `GET` | `/api/fs/list` | List a local directory. Optional query `path`. |
| `GET` | `/api/fs/read` | Read a text file. Requires query `path`; optional `max_bytes` is capped at 2 MB. |
| `GET`, `POST` | `/api/local-access/processes` | List managed background jobs, or start one with `{ "command": "...", "cwd": "optional path", "label": "optional label", "owner_agent_id": "optional enabled Agent ID" }`. Desktop mode only; process start requires a same-origin CrewBot UI request. |
| `GET` | `/api/local-access/processes/{id}` | Read a job's retained output. Optional `offset` and `max_bytes` query values retrieve incremental output. |
| `POST` | `/api/local-access/processes/{id}/stop` | Stop one managed job. Optional query `force=true` skips graceful termination. Desktop mode and same-origin CrewBot UI request required. |
| `POST` | `/api/local-access/processes/stop-all` | Stop all managed jobs. Desktop mode and same-origin CrewBot UI request required. |
| `GET` | `/api/export/{id}` | Export a conversation as Markdown. |
| `GET`, `POST`, `DELETE` | `/mcp` | MCP Streamable HTTP endpoint. POST carries JSON-RPC messages; GET and DELETE behavior follows the negotiated MCP transport/session mode. See [MCP server](mcp.md). |

Integration status responses may include a `profile` object with provider-returned `id`, `name`, `email`, and HTTPS `avatar_url` fields. The object contains public account identity only; it never contains credentials. Hosted MCP OAuth services may not expose a profile endpoint; CrewBot keeps those MCP-scoped credentials away from unrelated provider REST APIs and may omit `profile`.

## Settings payload

Managed processes are available only in desktop mode. Local Access tools in chat remain per-Agent opt-in; an Agent can inspect and stop only its own jobs. The Terminal drawer can inspect all jobs and start jobs for the user or for an Agent with Local Access enabled.

`POST /api/settings` accepts a JSON object with any subset of:

```json
{
  "temperature": 0.7,
  "max_tokens": 4096,
  "system_prompt": "Optional shared instruction",
  "workspace": "/path/to/project",
  "default_agent_id": "agent-id",
  "memory_enabled": true,
  "enter_to_send": true,
  "mcp_approval_mode": "balanced",
  "link_open_mode": "external"
}
```

Temperature is clamped to `0..2`; response tokens are clamped to `64..65536`. Empty prompt/workspace strings clear those settings. An invalid default-agent ID returns a `400` error. `enter_to_send` defaults to `true`: when enabled, Enter sends and Shift+Enter inserts a line break; when disabled, Enter inserts a line break. `link_open_mode` accepts `external` (the default) or `in_app`; it selects the system browser or the CrewBot Browser tab in the desktop app.

## Agent payload

`POST /api/agents` and `PATCH /api/agents/{id}` accept an optional `disabled_skill_ids` array. Each entry is a built-in or installed skill ID that should be left out of that Agent's request context. An omitted field leaves the current list unchanged; an empty array enables every skill that uses the standard availability setting. CrewBot trims, de-duplicates, and limits the list. `GET /api/agents` returns the field for each Agent. These endpoints also accept and return `local_access_enabled`, a separate boolean that defaults to `false` and controls Local Access tools for that Agent.

## Chat streaming

Send JSON to `/api/chat` or `/api/team-chat` with the content, optional conversation ID, selected agent/team IDs, and optional attachment references. The response is `text/event-stream`; each `data:` line contains one JSON event. The UI parses events until the stream ends.

Common event types are `start`, `delta`, `reasoning`, `done`, and `error`. Team events also describe contributions, routing, handoffs, and lead synthesis. MCP-enabled turns may emit `mcp_approval_required`, `mcp_tool_activity`, or `mcp_unavailable`. Respond to an approval request using the route above; each decision request expires after one minute. An eligible request may grant a capability for the current Agent reply when `allow_for_task` is true. Clients can also poll `GET /api/mcp/approvals` to recover pending requests if they miss the stream event. Event payloads are implementation-facing and may grow; clients should branch on `type` and ignore unknown fields.

## Access note

Desktop mode is intended for the local UI and local software on the same computer. It binds to loopback and does not add per-route account authentication. Headless mode is opt-in, requires HTTP Basic Authentication on every route except `/healthz`, and validates the configured public MCP host and origin. Basic Authentication does not encrypt traffic. Put headless CrewBot behind a trusted HTTPS proxy before internet access, or keep it on a trusted private network. See [Headless server](headless-server.md).
