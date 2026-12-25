# Scope: Megathread desktop companion

Version 13 — 2026-12-18 — Status: highest-accuracy local English streaming model, compact monitor-aware Megathread island, and configurable desktop controls implemented; live microphone and multi-monitor behavior still need a live check

Problem: The user wants CrewBot to help with desktop work through text and voice, stay visible, and leave control with the person using the computer. CrewBot now provides opt-in native screen capture and scoped basic input while keeping capture, input, and model access separately bounded.

In:
- One reserved **Megathread** Agent, using the current default Agent's configured provider and model at setup, with a separate profile and concise defaults.
- A **Integrations** sidebar area with **Integrations**, **Skills**, and **Agents** tabs.
- A separate, always-on-top Megathread pet window with a compact Dynamic Island-style composer, icon-only screen/voice controls, reply status, and approval prompts. It defaults to the top center of the current capture window or display, and follows that target onto another monitor. It does not open a regular chat window.
- A separate Megathread profile and conversation database, migrated from the previous shared Agent configuration/history so older builds launched afterward do not list Megathread or its history.
- Opt-in continuous English voice recognition in the pet using Moonshine Medium Streaming WASM in a worker for the best available English streaming accuracy. The larger model downloads and caches on first use; audio remains on-device and only recognized text is sent to the configured model. Final phrases are sent after a short pause; “stop Megathread” stops listening. Typed input remains available. Voice recognition runs alongside screen sampling, while assistant turns and desktop actions stay serialized.
- On Linux, the pet asks for explicit in-app microphone consent before starting. CrewBot handles the trusted pet webview's microphone permission because WebKitGTK defaults unhandled media requests to denied; the script-installed desktop app does not get a per-app GNOME microphone prompt or toggle.
- Optional per-session desktop input, limited to click, type, key, and scroll. It is off by default, bound to one conversation and roster, and available only to that conversation's designated lead; other Team Chat members receive read-only screen access.
- Per-Agent Local Access for the signed-in user's host files and shell, controlled separately from screen capture and desktop input. Megathread enables it by default during setup and can be disabled in its details; other Agents remain opt-in. Ordinary Megathread actions run without per-call approval; sensitive or destructive actions still require approval in every mode. Managed processes accept line input through a pipe, not terminal control keys or full-screen programs.
- Two distinct confirmations for non-read-only MCP tool calls made by Megathread, enforced by the backend even when global MCP access is set to Full access. Local Access has its own per-Agent setting and approval checks.

Out:
- Automatically sending every captured frame to a model, continuous model-side video/audio, OS accessibility-tree reading, system audio, a separate OS pointer, and automatic awareness of the user's mouse/keyboard. Screen sessions capture locally, keep the latest changed frame, and attach it only to a user-sent message. Optional desktop input is limited to basic click, type, key, and scroll actions for the selected session.
- A hard-coded provider/model choice. The fastest available model depends on the user's configured providers and cannot be inferred reliably from a model name.

Done when:
1. CrewBot creates only one reserved Megathread from the selected default provider/model, and the backend blocks it from team rosters, mentions, and delegation.
2. The Agents tab opens regular Agent chats; Megathread opens in its compact floating window with text and voice controls without replacing the main CrewBot window.
3. Megathread uses the same yarn-ball face artwork as other Agents, with its Iris color.
4. Supported webviews load the local speech model only when voice starts, keep listening between phrases, automatically submit recognized English after a pause, and stop on “stop Megathread”; unsupported ones keep typed input and explain the limitation.
5. Megathread's non-read-only MCP tool call waits for two separate approvals, regardless of the global approval mode; Local Access has a separate per-Agent setting and sensitive-action approval path.
6. The installer rebuilds the embedded UI and Rust app from a source checkout before installing, preventing a stale release binary from being selected.
7. After startup migration, older CrewBot builds no longer list the Megathread Agent or its chat history.
8. The UI builds, Rust formatting passes, and Rust compilation passes.
9. The user can see and revoke an active control grant; desktop control stays unavailable until the OS grants input access, and denying it leaves capture read-only. Voice starts only from the pet control, remains listening between phrases, submits recognized text after a brief pause, and stops on “stop Megathread” or the visible control.

First deliverable: Reserved Agent, dedicated navigation, voice input, dual-approval enforcement, and compact floating window. Follow-up deliverable adds session-scoped native screen capture and basic desktop input; broader accessibility, system audio, and continuous video remain out of scope.

Risks:
- First use downloads and caches the English speech model from Moonshine; microphone audio stays local, while recognized text is sent to the configured model provider. Speech inference runs in a worker so it does not hold up the CrewBot interface.
- Continuous recognition and screen sampling run while Megathread replies; recognized phrases queue until the active model/action turn completes so desktop actions cannot race.
- Tauri's always-on-top behavior differs by desktop environment — report failure and leave the in-window Agents entry usable.
- The configured model may be slow or lack vision/realtime support — let the user choose from configured models and do not claim continuous control.
- Input control depends on the target OS and compositor. GNOME Wayland displays both the source chooser and a separate RemoteDesktop permission prompt; CrewBot cannot skip them. Linux X11 is capture-only in this build.
- If the user denies the separate input prompt, CrewBot keeps the screen session running read-only instead of reporting that desktop control started.
- Image input is an explicit per-Agent setting. Megathread can use a screen session only when its configured endpoint/model accepts images; there is no vendor-specific model requirement.
- Treating global Full access as sufficient for Megathread's MCP tools would bypass the requested safeguard — force manual, two-step approval for those non-read-only calls. Local Access is separate from MCP and still checks sensitive or destructive operations in every mode.

Decisions needed:
- Whether to add OS accessibility-tree reading or system audio later — options: scoped platform adapter / keep capture and basic input only — decides: user — blocks: broader Skydive parity.

Owners: CrewBot feature implementation → Developer; model and OS choices → user.

Assumptions: The user's direct request and Start response authorize this implementation. Megathread is opened directly by the user and is never a team member or delegate. The native pet is optional when CrewBot is running outside Tauri.

Delivery:
- Added the reserved Agent, Integrations tabs, dedicated model settings, and the same yarn-ball artwork used by other Agents, tinted Iris.
- Added a transparent, always-on-top pet window with its own text composer, voice control, private reply display, and approval prompts. It does not launch a regular chat. Its navigation is restricted to CrewBot's local server origin.
- Moved the Megathread profile to a separate config file and its conversations to `megathread.db`; startup migrates legacy Megathread data out of the shared config and chat database.
- Updated the source-checkout installer to rebuild the UI and release binary before installing, so matching version/build labels cannot mask stale application files. Icon and desktop cache refreshes still run after install files are written.
- Enforced two separate approvals for non-read-only Megathread MCP calls, including when global MCP approval is set to Full access. Megathread is excluded from team rosters and delegation. Local Access remains a separately enabled host capability with sensitive-action approvals; setup enables it by default for Megathread.
- Routine successful actions can finish without a visible reply. The model may request this alongside a local action so CrewBot can avoid an extra completion round; CrewBot honors it only after the action succeeds. Screen input and app launches still require a fresh frame and a model verification round; questions, approvals, warnings, failures, and requested information remain visible.
- If a Megathread completion reaches its output-token limit before returning text or a tool call, CrewBot retries once at a bounded higher limit with a concise instruction. A second empty length stop becomes a readable error.
- UI production build, `cargo fmt --check`, and `cargo check --locked` passed. The source installer rebuilt and installed CrewBot 0.2.23 (build 28); its installed binary checksum matches the just-built release binary.
- I did not launch CrewBot or open the pet window, so desktop click-through and the native window behavior remain unverified. The Megathread data migration runs the next time this updated CrewBot starts; I did not touch the live chat database during this change.
- Basic desktop input is optional per session and selected Agent lead; other Team Chat members remain read-only. The native capture/source prompt and separate input permission are kept intact. GNOME Wayland asks the user to choose a source, then asks separately for RemoteDesktop input permission if control is enabled. Hands-free voice does not grant screen access or bypass approvals.
- Enabled click/type/key/scroll for an explicitly granted screen session; Megathread exposes the same option and now says when an already-running session is read-only. An OS input denial falls back to read-only capture.
- Grew the pet window to a 560×680 logical default and 520×560 minimum, also resizing older undersized windows on open. Increased the reply area and kept the composer and close control reachable while content scrolls.
- OS accessibility-tree reading, system audio, continuous model-side video, automatic mouse/keyboard awareness, OS-level annotation, and an independent OS cursor remain future work. The pet is a floating CrewBot window, not a full OS automation runtime. Linux X11 remains capture-only in this build.
- Megathread starts from the selected default Agent's provider/model, then can be changed in its settings. Its speed depends on that provider/model; no live provider call or latency tuning was verified.
- Messages can be sent while capture starts; CrewBot sends text without an image until the first frame arrives, and may include the frame while the separate OS input prompt is still pending. Desktop control remains unavailable until the input grant is active.
- Megathread stops after three desktop actions in one reply and reports the remaining work instead of continuing into the generic tool-round limit. Each action still requires a fresh frame for verification.
- Linux Wayland stop waits for the portal and PipeWire worker to close. The Stop control remains retryable if shutdown has not been confirmed; a portal close timeout is reported as an error rather than a successful stop.
- Added hands-free Megathread voice with the English Moonshine Medium Streaming model running in a worker, automatic submission after a pause, a “stop Megathread” phrase, visible model download/listening/queue status, and queued turns while an assistant reply or desktop action is in progress. Recognition and local screen sampling overlap; model turns and desktop actions remain one-at-a-time to protect screen-action verification.
- The model is fetched from Moonshine on first use and cached by the webview; audio is transcribed on-device and CrewBot sends only recognized text to the configured provider. The Megathread pet document gets cross-origin isolation headers for threaded WebAssembly, and worker JavaScript/WebAssembly assets carry the embedder policy their module workers require. The main chat document remains unisolated.
- Fixed the production STT worker bundle: Vite now discovers and bundles Moonshine's module worker and its package-relative dependencies, and the worker uses the hashed WASM asset URL generated by Vite. The previous build left a worker import pointing to a sibling source file that was not shipped, which could surface only as the generic “STT worker failed” message.
- Improved voice startup diagnostics: worker errors now include the failing script and line when the webview provides them, and Megathread reports when its isolated pet window is missing the headers required for local WebAssembly speech.
- Fixed the remaining production voice startup failure by returning `Cross-Origin-Embedder-Policy: require-corp` with JavaScript and WebAssembly resources as well as the isolated pet document. This lets the STT module worker and its nested WebAssembly workers start under cross-origin isolation.
- Fixed Linux WebKitGTK's separate SharedArrayBuffer opt-in: CrewBot sets `JSC_useSharedArrayBuffer=true` before creating the desktop webview. The isolated Megathread page still requires its COOP/COEP headers; these two requirements let the Moonshine worker initialize in WebKitGTK.
- Improved local English transcription by selecting Moonshine Medium Streaming, the most accurate of its published English streaming models. It downloads a larger model and takes longer to initialize, then caches it locally. On LibriSpeech test-clean, Moonshine reports 2.17% word error for Medium Streaming versus 4.83% for Tiny Streaming; read-speech benchmark results do not guarantee the same accuracy with a laptop microphone. See [Moonshine model accuracy](https://github.com/moonshine-ai/moonshine/blob/main/docs/models/accuracy.md).
- Rebuilt the pet as one opaque, blurred Dynamic Island-style bar with an icon-only control cluster, animated listening wave, inline composer, and reduced vertical footprint. It defaults to top-center on the active monitor, then follows the captured display/window bounds when a screen session moves elsewhere; manual dragging remains available.
- Moved Megathread's desktop-control switch into its reserved Agent settings and propagate changes to the pet window when saved. The popup no longer duplicates that setting.
- Made action follow-up text distinguish input that was actually sent from input that never dispatched. For an in-app chat send, a visible matching message in the thread confirms the screen change; clearing the composer alone does not. Dispatched but unconfirmed input is described as unverified rather than as an action that never happened.
- The first screen-control action in a reply starts directly at step 1, try 1 from the attached frame. CrewBot ignores an inline verification when no action is pending, while continuing to enforce the normal frame, step, session, and sensitive-action checks.
- For the STT worker startup fix, `npm run build`, `cargo fmt --check`, `cargo check --locked`, and `cargo build --release --locked` passed for CrewBot 0.2.44 (build 49). The packaged pet document and STT worker JavaScript/WASM responses were checked: the document has COOP and COEP, while worker assets have COEP. The installed/running CrewBot app was not replaced or restarted, and live microphone transcription was not tested.

Screen sessions are available to Megathread, direct Agent chats, and Team Chats. See [Screen sessions](screen-sessions.md) for session scope, provider fan-out, capture limits, and platform behavior. Rust formatting, locked dependency checks, and the UI production build passed; native capture still needs runtime verification on each desktop OS.


## General desktop control correction — 2026-12-16

The user's approved follow-up replaces the earlier window-specific workaround and three-action bound with general desktop interaction. This section supersedes the earlier delivery notes about separate Wayland input sessions and the three-action limit.

- Wayland capture and input share one compositor-approved RemoteDesktop session; default cursor input uses coordinates relative to its selected stream. Stop closes that session and the PipeWire worker together. No persisted input grant or separate Enigo portal session is requested.
- General actions cover move/hover, click counts, drag, scrolling, text, and shortcuts in apps. The CrewBot-only minimize tool is removed.
- Stable targets remain usable while unrelated pixels animate. Observations are limited to eight frames for 90 seconds; changed targets/dimensions and stopped/expired sessions refuse input. A new frame is inspected after each dispatched action. A controlled reply allows 20 dispatched actions, 24 rounds, and up to five minutes.
- Routine navigation and editing use the active session grant. Declared destructive/sensitive intents, common risky shortcuts, and typed dangerous commands require approval in every mode. Arbitrary button intent still depends on model classification; this does not provide an OS-level guarantee against destructive GUI input.
- Default Megathread instructions refresh from the installed code even for existing profiles. Custom user instructions remain unchanged.
- Focused regression checks use synthetic frames, mocked input dispatch, in-memory state, and an isolated temporary session bus. They cannot establish live compositor input or third-party app editing behavior. Those checks must be reported separately.
