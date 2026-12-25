# Chats and teams

## Conversations

Conversations are stored in the local SQLite database and remain available after the app restarts. A conversation remembers its title, selected model/Agent context, workspace metadata, timestamps, and messages. The UI supports search, rename, delete, and Markdown export.

Web links in replies leave the chat instead of replacing it. **Settings → Links** chooses the system browser (the default) or the CrewBot Browser tab in the same window. The Browser tab stays visually separate from chat and workspace pages. Both `http` and `https` links use this path; CrewBot sign-in handoffs keep their stricter system-browser allowlist.

Agents can use the built-in **Browser Control** skill to open public pages, inspect visible text and controls, and operate the shared Browser tab. In the desktop app, the Browser tab also permits loopback previews on this computer (`localhost`, `127.0.0.1`, and `::1`); CrewBot's own service port and private LAN addresses remain blocked. The skill can be disabled for each Agent. Balanced and Manual approval modes ask before browser actions; an approval card can grant Browser Control on the current site for one reply. Full access follows the enabled skill setting. When a user must sign in, verify identity, approve a payment, or handle another sensitive step, the Agent requests a handoff. CrewBot shows a page preview in that chat and waits for **Done**, **Completed**, **Skip**, or **Deny** before the Agent continues.

In a direct chat, one Agent answers. In a team chat, up to four Agents contribute and a selected lead combines their answers. Team settings include a roster, lead, instructions, icon, and a chat-only memory option.

![CrewBot team setup](team.png)

## Routing and handoffs

Team routing can assign a task to named Agents, request contributions from several Agents, or hand off a focused task to one teammate. The server checks requested profiles against the current conversation roster and records team-run membership separately from the message text. A teammate handoff is one hop: the receiving Agent gets the bounded task and shared conversation context, then returns its contribution to the caller for synthesis. It does not receive another team-routing tool, so handoffs cannot recurse. The lead then merges the available contributions. See [Team routing notes](team-routing.md) for the routing rules and design history.

When the server assigns Agents, CrewBot shows a centered status row after the user's message. Agent names open their chats, and the Team Routing Skill link opens the guidance associated with that assignment.

Provider tool-call support varies. Team routing uses the provider's compatible tool-call format when available and includes fallback handling for incomplete or malformed routing requests. This routing behavior is not a general-purpose app tool system.

## Memory and runtime context

Persistent Agent memory is stored separately from chat history. The app can keep Agent-level memory and conversation-scoped memory; team chats can be configured to use only their conversation memory. Team responses also receive the latest completed team exchange as shared, speaker-labeled context, while the router can select older relevant exchanges. Turning off the global memory setting prevents memory maintenance for future turns; it does not delete existing database records.

For each built-in chat request, the backend adds a scoped runtime context and builds the live tool/resource catalog from the same definitions used by the built-in MCP server, without calling its own HTTP endpoint. Agents can query safe app summaries and skills during the turn; the backend enforces the selected MCP approval policy and runs the call through the local MCP protocol. Unless the Agent has Local Access enabled, this does not give Agents shell or arbitrary file access; it never gives chat-history, credential, or arbitrary external-server access. Agents with the built-in Internet access skill can also call CrewBot’s separate read-only public web tools for search and page reading. In Balanced and Manual modes, eligible capabilities can be granted for one Agent reply from the approval card; grants expire after that reply and are not saved. Configure **Balanced**, **Manual**, or **Full access** in Settings. See [MCP server](mcp.md) for exact behavior and limits.

## Attachments

The composer accepts up to eight selected files per message. The backend reads up to 120,000 characters from each attached file and adds that content to the user message. The model does not browse the selected folder. Attachment paths and names are stored as message metadata; the attached text is part of the message sent to the model provider.

## Streaming events

`POST /api/chat` and `POST /api/team-chat` stream JSON events using SSE. Common event types include `start`, `delta`, `reasoning`, team contribution events, handoff/routing status, MCP approval/activity events, `done`, and `error`. Event payloads may contain conversation IDs, message IDs, agent IDs/names, streamed text, and usage details when provided by the upstream endpoint. An approval request is answered with `POST /api/mcp/approvals/{id}` and `{ "approved": true|false }`.

For request routes and stream usage, see [HTTP API](http-api.md).
