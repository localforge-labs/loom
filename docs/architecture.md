# Architecture

## Components

CrewBot is distributed as one desktop application. The React/Vite interface is built into static assets, embedded by the Rust binary, and shown in a Tauri window. The same binary starts a local Axum HTTP service for the interface and local website.

```mermaid
flowchart LR
    UI[React interface] -->|HTTP and SSE| AX[Axum service on 127.0.0.1]
    TAURI[Tauri desktop window] --> UI
    AX --> CFG[config.json]
    AX --> DB[(SQLite chat database)]
    AX -->|Compatible chat API requests| PROVIDER[Configured model provider]
    MCP[MCP client] -->|Streamable HTTP /mcp| AX
    MCP -->|stdio: crewbot mcp| SERVER[CrewBot MCP process]
    SERVER --> CFG
```

### Main source areas

| Path | Responsibility |
| --- | --- |
| `src/main.rs` | Desktop and headless Axum startup, shared app state, local routes, static asset serving, and the MCP HTTP mount. |
| `src/routes.rs` | Settings, providers, agents, conversations, file picker, chat streaming, team orchestration, and validated screen-action retries. |
| `src/screen_capture.rs` | Native screen-session lifecycle, frame retention, permission handling, cursor/keyboard dispatch, and coordinate conversion. |
| `src/db.rs` | SQLite schema initialization, conversations, messages, team settings, and agent memories. |
| `src/auth.rs` | Account session calls and the currently unimplemented cloud-sync endpoint. |
| `src/integrations.rs` | GitHub connection, authorization, and repository listing. |
| `src/provider_oauth.rs` | Browser sign-in for the supported provider preset. |
| `src/skills.rs` | Built-in and installed skill loading, validation, persistence, and reset. |
| `src/local_access.rs` | Per-Agent local file and command tools with disk-wide paths, risk gates, and basic OS details. |
| `src/mcp.rs` | MCP server capabilities, tools, resources, stdio transport, and HTTP transport configuration. |
| `src/gui.rs` | Tauri desktop window startup and main-window link interception. |
| `src/server.rs` | Headless server options, Basic Authentication, and stable server identity. |
| `src/browser.rs` | Same-window browser child webview, browser API, Agent tools, and user handoffs. |
| `ui/src/` | React pages, chat UI, typed local API client, and shared UI elements. |

The app currently builds as one Cargo package and one UI package. `ui/dist` is embedded into the Rust binary, so a UI source change requires rebuilding the app binary to ship it.

## Request flow

1. The desktop window or a local browser loads the React interface.
2. React calls the Axum routes for settings, providers, agents, skills, and conversations.
3. Axum reads or updates the local JSON configuration and SQLite database.
4. For a chat turn, Axum constructs the provider request and streams events to the UI using Server-Sent Events (SSE).
5. Team turns may run several agents, route work, and have a selected lead combine results.

### Desktop-control request path

Screen control is a bounded continuation loop inside the chat route. Each action is checked against the frame sequence and declared coordinate space before the native adapter dispatches it. After an action, the route requires explicit verification against the exact newer frame before it will accept another action or a success claim. The following screen call can include both that verification and the next action in one provider round; CrewBot checks the verification before dispatching input. An uncertain verification gets one bounded re-check, using the newest available capture sample or the current post-action frame, while all input remains blocked. A missing post-action sample reports the capture state, sequence, and error where available, then stops input. Megathread tool-round narration is hidden from the user; only a final answer, question, handoff, or error is shown.

```mermaid
flowchart LR
    FRAME[Current screen frame] --> MODEL[Configured model]
    MODEL -->|step, goal, try number| ROUTE[Axum tool loop]
    ROUTE -->|check grant, frame, intent, retry| ADAPTER[Native screen adapter]
    ADAPTER -->|pointer or keyboard input| OS[Desktop and compositor]
    OS -->|captured sample| CAPTURE[Bounded local capture]
    CAPTURE --> FRAME
    MODEL -->|GUI launch command| LOCAL[Per-Agent Local Access]
    LOCAL -->|normal user shell| OS
```

The screen tool handles visible window controls and interaction in already-open apps. When a user asks to operate a visible app, browser tab, or file-manager view and screen control is active, Megathread prefers the normal mouse and keyboard. Local Access is for app launches and direct file, process, or data operations, or when visible control is unavailable or a direct operation is clearer. Minimize, maximize, restore, focus, and switch are ordinary navigation actions; closing potentially unsaved work remains approval-gated. Opening an app is a separate Local Access shell action. CrewBot currently has no installed-app catalog, so the model must resolve a friendly app name to an executable or known desktop-entry ID. GUI launches return process activity immediately and do not wait for the selected capture to change; a process check is not proof that a new window appeared, particularly when the app delegates to an existing instance. A launch therefore cannot silently complete until the window is visually verified. When windows overlap, input can only reach visible, uncovered pixels; focus a target through its exposed area before interacting. A visually recognized control behind another window is still physically occluded and cannot be clicked there. See [Screen sessions](screen-sessions.md) for retries, multi-display limits, launch verification, and approval boundaries.

Megathread opens websites, Gmail, and links with the operating system's default browser unless the latest request names another browser. CrewBot Browser tools are offered to Megathread only when the user explicitly requests CrewBot Browser or the in-app browser; other Agents follow their Browser Control setting. Screen actions must pass an explicit check against the exact newer frame before CrewBot allows another screen action or a success claim. After a dispatched action, the next screen call can combine verification with its next action, avoiding an extra provider round; uncertain checks still block input. Compound requests keep a compact checklist of goals and dependencies, continue remaining independent work after a blocked step, and report incomplete outcomes instead of skipping them. For example, filling an address bar is not navigation until Enter is pressed and the destination page is verified. File-manager deletion requires checking the current path and then confirming the target is absent from its parent; deletion remains approval-gated. Tool-round narration is suppressed, and the response bubble stays hidden until a final answer, question, handoff, or error. Routine successful Megathread work can finish silently only after the action's success is verified. A working status pill is shown while the model or a tool is active. The configured model still interprets natural-language tasks, so this is quiet UI and fewer unnecessary replies, not a local no-model planner.

## Link handling

The desktop window only navigates within the loopback UI. A web link, a `target="_blank"` request, or any other attempt to leave the app is stopped before the page changes. For a normal web or `mailto:` link, CrewBot reads **Settings → Links** and either hands the URL to the operating system's default browser or opens it in the distinct CrewBot Browser tab at the far right of the topbar. The browser tab keeps a separate profile and has Back, Forward, Reload, Open in default browser, and Close controls. Its child webview has no Tauri command permissions, so page content cannot call CrewBot's local API. Non-web schemes such as `file:` and `javascript:` are not opened this way.

Agents may receive Browser Control tools when that skill is enabled for the Agent. Browser actions use the same visible tab, so the user can watch and take over. In Balanced or Manual approval mode, browser actions ask before running; an approval can grant access to the current site for one Agent reply. Full access follows the skill toggle. For sign-in, identity checks, CAPTCHA, payment approval, or other sensitive steps, the Agent calls `crewbot_browser_request_user`. CrewBot puts a readable page preview and action buttons in the active chat, then pauses the Agent until the user chooses Done, Completed, Skip, or Deny. Page contents are treated as untrusted data.

The **Local Access** skill is available only in desktop mode. It is enabled by default when Megathread is first set up, can be switched off in its details, and remains an explicit per-Agent opt-in for other Agents. Its fixed tools are added by the chat route, not MCP. Tools run with the user's normal account permissions. Paths may be absolute, start with `~`, or be relative to the conversation's starting folder, and commands run in a host shell. Reads and writes are size-limited; commands have a 120-second runtime limit and capped output. For Megathread, ordinary commands, reads, listings, new-file writes, and managed process operations run without a separate per-call prompt in every approval mode. Overwrites, deletions, sensitive paths, package changes, remote mutations, process input, and other recognized high-impact actions still require approval. Other Agents continue to follow the selected approval policy. This capability does not control the desktop or the camera and microphone.

Desktop mode binds to IPv4 loopback (`127.0.0.1`) at port `8787` by default. `CREWBOT_PORT` changes that port. `crewbot serve` opts into headless network mode and requires a 32-character server token. Configure `CREWBOT_PUBLIC_URL` for OAuth callbacks and MCP Host/Origin checks.

## Runtime context and MCP

Built-in chats receive a scoped runtime context string and, when available, a live catalog of the app's own MCP tools and resources. The in-process chat builds the catalog directly from the same tool router and resource definitions as the MCP endpoint, avoiding a loopback handshake before each provider request. Requested MCP operations still use the MCP protocol. The MCP catalog excludes API keys, account tokens, chat database contents, and arbitrary filesystem access. The Local Access and screen-control tools described above are separate, per-Agent capabilities dispatched by the chat route.

The MCP server exposes live, read-only app metadata through standard MCP tools and resources:

- Streamable HTTP shares the running app's in-memory configuration.
- A stdio server process reloads valid `config.json` contents before each configuration read; it uses an in-memory database and does not open saved chat history or account cookies.
- Resource reads are generated when requested; the server does not keep a cached copy of the resource payloads.
- The MCP endpoint does not expose chat transcripts, filesystem browsing, credentials, or mutation tools.

The built-in chat flow calls only CrewBot's own MCP server, not arbitrary remote MCP servers. Settings controls whether each call is automatic or requires approval. Temporary reply-scoped grants are offered by the approval card and do not change saved settings. See [MCP server](mcp.md) for the policy and security boundary.

## Persistence and trust boundaries

- `config.json` holds provider and GitHub credentials, agent profiles, global settings, and skill metadata/instructions.
- `chats.db` holds conversation history, team run metadata, and memory records.
- The account service manages account identities. Its cookie/session data is stored separately from the chat database. A row-level secured account directory stores only headless server names, URLs, versions, and last-seen timestamps.
- Provider requests are sent to the configured provider endpoint. Attached file contents are included only when the user selects files for a message.
- Skill files are instructions and metadata. Imported scripts are not executed by CrewBot.
- In desktop mode, the HTTP API relies on the local loopback listener. In headless mode, all routes except the minimal `/healthz` response require HTTP Basic Authentication. Basic Authentication does not encrypt traffic, so internet access must go through a trusted HTTPS proxy.

## Deployment model

CrewBot remains a single Rust service with an embedded React interface. It can run in a Tauri desktop window or without a GUI as a headless server; both modes keep independent local configuration and SQLite history. `Dockerfile` and `compose.yaml` provide a container path with persistent config and data volumes. A signed-in headless server registers its public link in the account directory, and other installs on that account list it under Account. The directory does not sync the server's data or credentials.
