# Scope: Megathread desktop companion

Version 10 — 2026-12-17 — Status: opt-in local continuous Megathread voice with queued speech, screen capture, and serialized model/action turns implemented; microphone and live desktop behavior still need a live check

Problem: The user wants Loom to help with desktop work through text and voice, stay visible, and leave control with the person using the computer. Loom now provides opt-in native screen capture and scoped basic input while keeping capture, input, and model access separately bounded.

In:
- One reserved **Megathread** Yarn, using the current default Yarn's configured provider and model at setup, with a separate profile and concise defaults.
- A **Workshop** sidebar area with **Integrations**, **Skills**, and **Agents** tabs.
- A separate, always-on-top Megathread pet window with an on-screen text bar, voice button, reply area, and approval prompts. It does not open a regular chat window. The window grows to a usable minimum size when older saved geometry is too small; long replies and extra controls remain scrollable.
- A separate Megathread profile and conversation database, migrated from the previous shared Yarn configuration/history so older builds launched afterward do not list Megathread or its history.
- Opt-in continuous English voice recognition in the pet using the small Moonshine streaming WASM model in a worker. The model downloads and caches on first use; audio remains on-device and only recognized text is sent to the configured model. Final phrases are sent after a short pause; “stop Megathread” stops listening. Typed input remains available. Voice recognition runs alongside screen sampling, while assistant turns and desktop actions stay serialized.
- Optional per-session desktop input, limited to click, type, key, and scroll. It is off by default, bound to one conversation and roster, and available only to that conversation's designated lead; other Team Chat members receive read-only screen access.
- Per-Yarn Local Access for the signed-in user's host files and shell, controlled separately from screen capture and desktop input. Megathread enables it by default during setup and can be disabled in its details; other Yarns remain opt-in. Ordinary Megathread actions run without per-call approval; sensitive or destructive actions still require approval in every mode. Managed processes accept line input through a pipe, not terminal control keys or full-screen programs.
- Two distinct confirmations for non-read-only MCP tool calls made by Megathread, enforced by the backend even when global MCP access is set to Full access. Local Access has its own per-Yarn setting and approval checks.

Out:
- Automatically sending every captured frame to a model, continuous model-side video/audio, OS accessibility-tree reading, system audio, a separate OS pointer, and automatic awareness of the user's mouse/keyboard. Screen sessions capture locally, keep the latest changed frame, and attach it only to a user-sent message. Optional desktop input is limited to basic click, type, key, and scroll actions for the selected session.
- A hard-coded provider/model choice. The fastest available model depends on the user's configured providers and cannot be inferred reliably from a model name.

Done when:
1. Loom creates only one reserved Megathread from the selected default provider/model, and the backend blocks it from team rosters, mentions, and delegation.
2. The Agents tab opens regular Yarn chats; Megathread opens in its floating pet with text and voice controls without replacing the main Loom window.
3. Megathread uses the same yarn-ball face artwork as other Yarns, with its Iris color.
4. Supported webviews load the local speech model only when voice starts, keep listening between phrases, automatically submit recognized English after a pause, and stop on “stop Megathread”; unsupported ones keep typed input and explain the limitation.
5. Megathread's non-read-only MCP tool call waits for two separate approvals, regardless of the global approval mode; Local Access has a separate per-Yarn setting and sensitive-action approval path.
6. The installer rebuilds the embedded UI and Rust app from a source checkout before installing, preventing a stale release binary from being selected.
7. After startup migration, older Loom builds no longer list the Megathread Yarn or its chat history.
8. The UI builds, Rust formatting passes, and Rust compilation passes.
9. The user can see and revoke an active control grant; desktop control stays unavailable until the OS grants input access, and denying it leaves capture read-only. Voice starts only from the pet control, remains listening between phrases, submits recognized text after a brief pause, and stops on “stop Megathread” or the visible control.

First deliverable: Reserved Yarn, dedicated navigation, voice input, dual-approval enforcement, and floating pet shell. Follow-up deliverable adds session-scoped native screen capture and basic desktop input; broader accessibility, system audio, and continuous video remain out of scope.

Risks:
- First use downloads and caches the English speech model from Moonshine; microphone audio stays local, while recognized text is sent to the configured model provider. Speech inference runs in a worker so it does not hold up the Loom interface.
- Continuous recognition and screen sampling run while Megathread replies; recognized phrases queue until the active model/action turn completes so desktop actions cannot race.
- Tauri's always-on-top behavior differs by desktop environment — report failure and leave the in-window Agents entry usable.
- The configured model may be slow or lack vision/realtime support — let the user choose from configured models and do not claim continuous control.
- Input control depends on the target OS and compositor. GNOME Wayland displays both the source chooser and a separate RemoteDesktop permission prompt; Loom cannot skip them. Linux X11 is capture-only in this build.
- If the user denies the separate input prompt, Loom keeps the screen session running read-only instead of reporting that desktop control started.
- Image input is an explicit per-Yarn setting. Megathread can use a screen session only when its configured endpoint/model accepts images; there is no vendor-specific model requirement.
- Treating global Full access as sufficient for Megathread's MCP tools would bypass the requested safeguard — force manual, two-step approval for those non-read-only calls. Local Access is separate from MCP and still checks sensitive or destructive operations in every mode.

Decisions needed:
- Whether to add OS accessibility-tree reading or system audio later — options: scoped platform adapter / keep capture and basic input only — decides: user — blocks: broader Skydive parity.

Owners: Loom feature implementation → Developer; model and OS choices → user.

Assumptions: The user's direct request and Start response authorize this implementation. Megathread is opened directly by the user and is never a team member or delegate. The native pet is optional when Loom is running outside Tauri.

Delivery:
- Added the reserved Yarn, Workshop tabs, dedicated model settings, and the same yarn-ball artwork used by other Yarns, tinted Iris.
- Added a transparent, always-on-top pet window with its own text composer, voice control, private reply display, and approval prompts. It does not launch a regular chat. Its navigation is restricted to Loom's local server origin.
- Moved the Megathread profile to a separate config file and its conversations to `megathread.db`; startup migrates legacy Megathread data out of the shared config and chat database.
- Updated the source-checkout installer to rebuild the UI and release binary before installing, so matching version/build labels cannot mask stale application files. Icon and desktop cache refreshes still run after install files are written.
- Enforced two separate approvals for non-read-only Megathread MCP calls, including when global MCP approval is set to Full access. Megathread is excluded from team rosters and delegation. Local Access remains a separately enabled host capability with sensitive-action approvals; setup enables it by default for Megathread.
- Routine successful actions can finish without a visible reply. The model may request this alongside a local action so Loom can avoid an extra completion round; Loom honors it only after the action succeeds. Screen input and app launches still require a fresh frame and a model verification round; questions, approvals, warnings, failures, and requested information remain visible.
- If a Megathread completion reaches its output-token limit before returning text or a tool call, Loom retries once at a bounded higher limit with a concise instruction. A second empty length stop becomes a readable error.
- UI production build, `cargo fmt --check`, and `cargo check --locked` passed. The source installer rebuilt and installed Loom 0.2.23 (build 28); its installed binary checksum matches the just-built release binary.
- I did not launch Loom or open the pet window, so desktop click-through and the native window behavior remain unverified. The Megathread data migration runs the next time this updated Loom starts; I did not touch the live chat database during this change.
- Basic desktop input is optional per session and selected Yarn lead; other Team Chat members remain read-only. The native capture/source prompt and separate input permission are kept intact. GNOME Wayland asks the user to choose a source, then asks separately for RemoteDesktop input permission if control is enabled. Hands-free voice does not grant screen access or bypass approvals.
- Enabled click/type/key/scroll for an explicitly granted screen session; Megathread exposes the same option and now says when an already-running session is read-only. An OS input denial falls back to read-only capture.
- Grew the pet window to a 560×680 logical default and 520×560 minimum, also resizing older undersized windows on open. Increased the reply area and kept the composer and close control reachable while content scrolls.
- OS accessibility-tree reading, system audio, continuous model-side video, automatic mouse/keyboard awareness, OS-level annotation, and an independent OS cursor remain future work. The pet is a floating Loom window, not a full OS automation runtime. Linux X11 remains capture-only in this build.
- Megathread starts from the selected default Yarn's provider/model, then can be changed in its settings. Its speed depends on that provider/model; no live provider call or latency tuning was verified.
- Messages can be sent while capture starts; Loom sends text without an image until the first frame arrives, and may include the frame while the separate OS input prompt is still pending. Desktop control remains unavailable until the input grant is active.
- Megathread stops after three desktop actions in one reply and reports the remaining work instead of continuing into the generic tool-round limit. Each action still requires a fresh frame for verification.
- Linux Wayland stop waits for the portal and PipeWire worker to close. The Stop control remains retryable if shutdown has not been confirmed; a portal close timeout is reported as an error rather than a successful stop.
- Added hands-free Megathread voice with the English Moonshine Tiny Streaming model running in a worker, automatic submission after a pause, a “stop Megathread” phrase, visible model download/listening/queue status, and queued turns while an assistant reply or desktop action is in progress. Recognition and local screen sampling overlap; model turns and desktop actions remain one-at-a-time to protect screen-action verification.
- The model is fetched from Moonshine on first use and cached by the webview; audio is transcribed on-device and Loom sends only recognized text to the configured provider. Cross-origin isolation headers are limited to the Megathread pet window, which needs them for threaded WebAssembly; the main chat keeps its normal cross-origin resource behavior.
- Fixed the production STT worker bundle: Vite now discovers and bundles Moonshine's module worker and its package-relative dependencies, and the worker uses the hashed WASM asset URL generated by Vite. The previous build left a worker import pointing to a sibling source file that was not shipped, which could surface only as the generic “STT worker failed” message.
- Current checks: `cargo fmt --check`, `cargo check --locked`, and `npm run build` passed. `cargo build --release --locked` passed and the installed `/home/stanly/.local/bin/loom` checksum matches the release binary. I did not open the system chooser or perform a live GNOME capture/stop cycle.

Screen sessions are available to Megathread, direct Yarn chats, and Team Chats. See [Screen sessions](screen-sessions.md) for session scope, provider fan-out, capture limits, and platform behavior. Rust formatting, locked dependency checks, and the UI production build passed; native capture still needs runtime verification on each desktop OS.


## General desktop control correction — 2026-12-16

The user's approved follow-up replaces the earlier window-specific workaround and three-action bound with general desktop interaction. This section supersedes the earlier delivery notes about separate Wayland input sessions and the three-action limit.

- Wayland capture and input share one compositor-approved RemoteDesktop session; default cursor input uses coordinates relative to its selected stream. Stop closes that session and the PipeWire worker together. No persisted input grant or separate Enigo portal session is requested.
- General actions cover move/hover, click counts, drag, scrolling, text, and shortcuts in apps. The Loom-only minimize tool is removed.
- Stable targets remain usable while unrelated pixels animate. Observations are limited to eight frames for 90 seconds; changed targets/dimensions and stopped/expired sessions refuse input. A new frame is inspected after each dispatched action. A controlled reply allows 20 dispatched actions, 24 rounds, and up to five minutes.
- Routine navigation and editing use the active session grant. Declared destructive/sensitive intents, common risky shortcuts, and typed dangerous commands require approval in every mode. Arbitrary button intent still depends on model classification; this does not provide an OS-level guarantee against destructive GUI input.
- Default Megathread instructions refresh from the installed code even for existing profiles. Custom user instructions remain unchanged.
- Focused regression checks use synthetic frames, mocked input dispatch, in-memory state, and an isolated temporary session bus. They cannot establish live compositor input or third-party app editing behavior. Those checks must be reported separately.
