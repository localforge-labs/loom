# Skills and files

## Skills

Skills are Markdown instructions loaded into agent context. Built-in skills are embedded from `skills/`; they currently include team routing/orchestration, MCP/integration tool use, Internet access, Browser Control, and Local Access. Users can edit a built-in skill's Markdown override in the app and reset it to the bundled copy. Imported skills are stored in local configuration with their name, description, source, instructions, metadata, and install timestamp.

The current installer accepts instruction text and metadata. Skills are reference guidance appended to agent context; the app does not execute scripts, shell commands, or code included in a skill. Skill contents are still untrusted text and can contain incorrect or unsafe instructions; the model should treat them as reference material subject to the app's system rules. Most built-in and installed skills are enabled by default. **Local Access is different:** it is enabled during Megathread setup by default and can be switched off in its details; for other Agents it remains off until enabled on the skill's detail page. The backend leaves disabled skill guidance out of context and exposes no tools for that capability.

The built-in **Internet access** skill gives an enabled Agent two host tools: `loom_web_search` and `loom_open_webpage`. Search uses DuckDuckGo's public HTML results, and page reading uses unauthenticated HTTP or HTTPS GET requests. Queries and URLs go to the public website being contacted; Loom does not send its cookies, provider keys, or account credentials. Only standard web ports and public Internet addresses are allowed, redirects are rechecked, and each response is limited to 1 MB. Internet tools are read-only and are not exposed by Loom's MCP server. Balanced and Manual approval modes ask before requests; the approval card can grant Internet access only for the current Agent reply. Full access runs requests from enabled Agents without a prompt. Search results and page text are untrusted content.

The built-in **Local Access** skill is enabled for Megathread during setup by default and can be switched off in its details; other Agents must enable it explicitly. It exposes Loom's fixed tools: `loom_local_device_info`, `loom_local_list_directory`, `loom_local_read_file`, `loom_local_write_file`, `loom_local_run_command`, `loom_local_start_process`, `loom_local_list_processes`, `loom_local_process_output`, `loom_local_process_input`, and `loom_local_stop_process`. Device info returns only the OS family, architecture, default shell, and desktop-control status. Paths may be absolute, start with `~` for the user's home folder, or be relative to the conversation's starting folder (the selected project folder when set, otherwise the home folder). Symbolic links are followed, and the tools can reach the whole disk with the user's normal permissions. File reads accept UTF-8 text up to 200 KB, writes accept up to 200 KB and require `overwrite=true` to replace an existing file, and lists cap at 200 entries. File contents are sent to the configured model provider when read.

Commands run in the user's shell with normal account permissions and the inherited environment, from the starting folder or a chosen directory. One-shot commands have a 120-second limit and capped output. `loom_local_run_command` has an optional `desktop_app_launch` flag for commands intended to open a GUI app. Loom starts the command without waiting for a new screen frame, reports launched or matching process activity, and checks an already available newer frame once. A running process does not prove that a new window appeared or is visible, especially when the window opens on another monitor. Local Access does not provide an installed-app catalog: for an unknown friendly app name, check likely executable names with `command -v` before claiming it is unavailable, and run a known executable directly. `cwd` reports the command's working folder, not installed-app information. Managed background processes support dev servers and watchers: they return a process ID, retain the newest 64 KB of logs, accept line input through standard input (not a pseudo-terminal), and stop when Loom closes or after eight hours. Each Agent can list, read, send line input to, and stop only its own jobs; the desktop Terminal drawer can inspect every job and start a process for the user or an enabled Agent. It also detects loopback URLs in the selected process output and offers **Open preview**. Loom allows up to 12 running jobs and retains up to 32 job records. Local Access is not exposed in headless `loom serve` or by Loom's MCP server. For Megathread, ordinary commands, reads, listings, new-file writes, and managed process operations run without a per-call approval in Manual, Balanced, and Full access modes by default after setup. Existing-file overwrites, deletions, sensitive system/credential/browser/Loom paths, package changes, remote mutations, process input, and process stopping still require approval in every mode. Other Agents keep their selected approval behavior. This is a host capability, not a sandbox, and the user can turn it off in Megathread details.

Pixel-based desktop input works only on the captured display and on uncovered pixels. When windows overlap, the model should focus a rear window through an exposed area and refresh the screen before interacting. Covered or off-display controls cannot be targeted semantically.

The optional `ui_interactions` metadata associates a skill with known host interaction identifiers for documentation and navigation. It does not emit prompts, grant capabilities, or authorize tool calls. Loom's application code owns each component and enforces its actions. See [Interactive prompts](interactive-prompts.md) for the inventory and the rules for external skills.

For Megathread, web pages, Gmail, and URLs open through the operating system's default browser (`xdg-open` on Linux, `open` on macOS, or `explorer.exe` on Windows), unless the user names a browser. Loom Browser is used only when the latest request explicitly asks for the in-app Loom Browser. Successful routine work can finish silently; the pet shows a working indicator while a request is active and reserves its reply bubble for a final answer, question, handoff, or error.

Limits enforced by the backend include:

- Up to 64 installed skills.
- Skill name up to 80 characters and description up to 500 characters.
- Up to 16 KiB of instruction text per installed skill.
- Up to 24 KiB for an edited built-in Markdown file.
- Up to 8 KiB of metadata and 64 KiB of installed instruction text in total.

The MCP `loom_list_skills` tool returns the live catalog. `loom_get_skill` and `loom://skills/<id>` return the selected skill's Markdown and metadata. No skill content is executed by the MCP server.

## File picker and attachments

The UI uses local file-picker APIs to list directories and read selected files. The selected workspace path is metadata; the built-in agent does not automatically search it. Users choose the files to attach to each message.

The file picker API can list a directory and read an individual text file for user-selected attachments. The backend rejects directories and binary-looking files, limits directory listings, and caps a read at 2 MB (the UI's usual attachment path uses a smaller per-file prompt limit). This user-operated attachment flow is separate from the opt-in Local Access skill. The MCP server does not expose these filesystem APIs.

## Conversations and exports

Chat history is local in `chats.db`. Exporting a conversation creates a Markdown document with speaker headings and message content. Exported content may include private information, so save and share it as carefully as the original conversation.

The MCP interface does not provide conversation search, transcript reading, file access, or export tools.
