# Troubleshooting

## The app reports that the port is in use

CrewBot uses `127.0.0.1:8787` by default and refuses to start a second copy when another CrewBot service already answers there. Close the existing app or set `CREWBOT_PORT` to a different local port.

## Provider connection fails

Check the base URL, API key, and model ID on **Providers & Agents**. The probe uses the provider's `/models` endpoint; some compatible endpoints may require manually entering a model ID. An MCP provider listing never includes the base URL or key, so use the app UI to inspect those settings.

## MCP client cannot connect over HTTP

Make sure CrewBot is running and use the exact loopback address and configured port, for example `http://127.0.0.1:8787/mcp`. The service does not listen on LAN interfaces. The server validates Host and Origin values, so do not use a custom hostname or a browser page from another origin.

## No tool approval prompt appears in Manual mode

Manual mode shows an approval broadcast in the conversation after the provider returns a complete tool call in the supported API format. This covers MCP tools, Internet access, Browser Control, and Local Access. Approval requests expire after one minute. Choose **Allow once** for one call or **Allow for this reply** when CrewBot offers a temporary grant for an eligible capability. Megathread's Local Access is enabled during setup by default, so ordinary local commands, reads, listings, new-file writes, and managed process work skip per-call prompts in every approval mode. You can switch Local Access off in Megathread's details. Overwrites, deletions, sensitive paths, package changes, remote mutations, process input, and process stopping still ask separately. Other Agents keep their selected approval behavior. If the response is running in another chat, use the background-run notice to open that chat. CrewBot refreshes the pending approval list while the response runs and restores a missed approval broadcast in the open conversation. Text in the agent's reasoning that says it plans to use a tool does not mean a call reached CrewBot. If no prompt appears and the request eventually errors, try a configured model that supports the `tools` interface. A provider stream with no new data for five minutes ends with an explanatory chat error.

## Megathread says a desktop app is not installed

Local Access does not include an installed-app catalog, and the working folder (often `~`) does not list available programs. The model should check likely executable names with a narrow `command -v` probe before saying an app is unavailable. For example, GNOME terminal candidates include `ptyxis`, `gnome-terminal`, and `kgx`; Chromium candidates include `chromium` and `chromium-browser`. When a known command exists, CrewBot can run it directly; use `--new-window` when supported and requested. A GUI launch should set `desktop_app_launch=true`. CrewBot returns process activity without waiting for a new screen frame, so the next action can proceed even if the window opened on another display. Process activity does not prove that a new window appeared or is visible; if the selected screen does not show it, report that limitation and do not relaunch the app repeatedly while it is active. Screen control reaches only the selected display, and clicks in covered pixels go to the front window. See [Screen sessions](screen-sessions.md) for the interaction and safety model.

## Megathread response bubble is hidden

Megathread hides the response bubble while it is working and shows a small **Working…** or **Waiting for approval…** status pill. The bubble appears for a final answer, an error, or a user handoff; routine successful tool activity stays quiet.

## MCP stdio client shows invalid JSON

Use `crewbot mcp` as the command and keep its stdout connected directly to the MCP client. Do not wrap it in a script that prints a banner or status line to stdout. Use stderr for wrapper diagnostics.

## UI loads without recent changes

The UI is embedded at Rust build time. Run `npm run build` in `ui/`, rebuild the Rust app, and restart it to use updated frontend assets.

## A source link replaced the CrewBot chat

This affected builds before 0.2.20. Update CrewBot and restart it. Open **Settings → Links** and choose **Default browser** to use your usual browser, or **CrewBot Browser tab** to keep pages in the same window with Back, Forward, Reload, and Open in browser controls. The chat itself no longer navigates away from CrewBot.

## Native window will not build on Linux

Install the distribution's Tauri/WebKitGTK development dependencies. Fedora package names are listed in [Getting started](getting-started.md).

## Cloud sync is unavailable

Cloud saving is a status placeholder. Setting `CREWBOT_CLOUD_URL` does not implement or enable uploads; the sync route currently returns `501`.
