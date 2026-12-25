# CrewBot

![CrewBot icon](icons/icon.png)

CrewBot is a local-first desktop workspace for AI chats, individual Agents, and small Agent teams. It combines a Rust service, a React interface, a native desktop window, and a local web interface in one application.

Source repository: [`localforge-labs/CrewBot`](https://github.com/localforge-labs/CrewBot).

[![Checks](https://github.com/localforge-labs/CrewBot/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/localforge-labs/CrewBot/actions/workflows/ci.yml?query=branch%3Amain)
[![Latest release](https://img.shields.io/github/v/release/localforge-labs/CrewBot)](https://github.com/localforge-labs/CrewBot/releases)

## Screenshots

| Chat                                           | Providers & Agents                                  |
| ---------------------------------------------- | --------------------------------------------------- |
| ![CrewBot chat interface](docs/screenshot.png) | ![CrewBot providers and Agents](docs/providers.png) |

| Team setup                           | Settings                               |
| ------------------------------------ | -------------------------------------- |
| ![CrewBot team setup](docs/team.png) | ![CrewBot settings](docs/settings.png) |

| Integrations                                   | Empty chat                                       |
| ---------------------------------------------- | ------------------------------------------------ |
| ![CrewBot integrations](docs/integrations.png) | ![CrewBot empty chat](docs/screenshot-empty.png) |

## Install CrewBot on Linux

Download [CrewBot 0.2.66 (build 71)](https://github.com/localforge-labs/CrewBot/releases/download/v0.2.66/crewbot-v0.2.66-build71-x86_64-linux.tar.gz), extract the `x86_64` archive, then run the included installer from that folder:

```bash
./install.sh
```

The installer works without `sudo` and installs CrewBot for the current user. Linux needs the WebKitGTK 4.1 runtime; see [Getting started](docs/getting-started.md) for distribution packages. To remove CrewBot later, run `./uninstall.sh` from the extracted archive.

## What CrewBot does

- **Connects multiple compatible providers.** Each one keeps its own endpoint, API key, and discovered model list.
- **Builds Agents from models.** Each Agent has a name, model, optional system prompt, temperature, color, and reasoning preference.
- **Runs teams.** Up to four Agents can answer in parallel, then a selected lead combines their replies.
- **Routes team requests.** Requests can be assigned to relevant Agents, sent to the full roster, or handled by one responder. See [team routing](docs/team-routing.md).
- **Keeps history on this computer.** Conversations and team runs use SQLite, survive restarts, and can be searched or exported to Markdown.
- **Attaches local files on request.** Choose a project folder and attach up to eight files per message, with a 120,000-character limit per file. Agents do not browse the disk unless Local Access is enabled for that Agent.
- **Renders Markdown and code.** Tables, lists, and syntax-highlighted code blocks are supported.
- **Provides a local MCP interface.** Agents and external MCP clients can read scoped summaries of CrewBot providers, Agent profiles (called agents in the compatibility API), skills, settings, and integration status. Manual approval is available; the server does not expose chats, credentials, arbitrary files, or write operations.
- **Offers optional Internet access.** An Agent with the built-in Internet access skill can search the public web and read public pages. Each Agent has its own switch, requests are read-only, and Balanced or Manual approval asks before each one.
- **Keeps source links out of the chat.** Web links open in your default browser, or in a distinct CrewBot Browser tab in the same window. Agents can use the built-in Browser Control skill to read and operate that visible tab, with per-Agent access and user handoffs for sign-in or sensitive steps.
- **Includes a full-screen interactive terminal.** The process manager remains available beside it, while the terminal runs a real shell with resize and keyboard support in the desktop app.
- **Offers more than development connections.** The Integrations page groups GitHub with built-in research and web tools, workspace access, and MCP tool capabilities; availability is managed per Agent.
- **Offers a local web interface** alongside the native desktop window. Both use the same backend and data.
- **Supports headless CrewBot servers.** Run `crewbot serve` or Docker Compose on another device and open its web interface through a protected URL. See [Headless server](docs/headless-server.md).

Keyboard shortcuts: `Ctrl+N` starts a chat, `Ctrl+,` opens Settings, `Enter` sends, and `Shift+Enter` inserts a line break.

## Providers and Agents

On **Providers & Agents**, add a compatible chat endpoint, provide its base URL and API key, and select **Test connection**. CrewBot discovers the models the endpoint reports. A local example is `http://127.0.0.1:11434/v1`.

Create one or more Agents from those models. Choose an Agent for a chat, or select up to four Agents and a lead for a team run. See [Providers and Agents](docs/providers-and-agents.md) and [Chats and teams](docs/chats-and-teams.md).

## Accounts and connected servers

Account sign-in is handled by the account service configured for this build. The local app stores its session cookie with owner-only permissions. Provider settings, chat history, and attached-file selections remain local.

CrewBot syncs profile details through the account service and keeps chats, provider settings, and Agent setup local. A headless CrewBot server signed in to the same account is listed under **Account → Connected CrewBot servers**. The directory contains only the server name, public URL, version, and last-seen time; it does not sync chats, provider keys, or settings. General cloud backup and chat sync are not implemented, and `POST /api/account/cloud/sync` still returns `501`.

Each headless server keeps its own provider settings and chat history. Set `CREWBOT_PUBLIC_URL` to the HTTPS address users open, then sign in to the same account on that server and on the desktop CrewBot install to discover it.

## Run CrewBot

Launch **CrewBot** from the desktop application menu or run:

```bash
crewbot
```

While it is running, open `http://127.0.0.1:8787` in a browser on the same computer. The service binds to loopback, so it is not reachable from other devices. The native window and web interface share the same Axum service, account session, settings, and chat history.

For a separate headless host, see [Headless server](docs/headless-server.md) for the `crewbot serve` command, Docker image, access protection, and remote-browser setup.

## Documentation

Start with the [documentation index](docs/README.md). It links to installation and release publishing, setup, architecture, providers, chats and teams, skills and files, integrations, local data, the HTTP API, MCP, UI motion and performance, development, and troubleshooting. The [documentation maintenance guide](docs/maintaining-docs.md) describes what to update with product changes.

## Desktop requirements

The desktop window uses Tauri and the system WebKitGTK WebView on Linux. On Debian or Ubuntu, install the [Tauri Linux prerequisites](https://v2.tauri.app/start/prerequisites/):

```bash
sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file \
  libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
```

On Fedora:

```bash
sudo dnf install webkit2gtk4.1-devel openssl-devel curl wget file \
  libappindicator-gtk3-devel librsvg2-devel libxdo-devel
sudo dnf group install c-development
```

Mobile packaging is not implemented.

## Local files

| Data | Default location |
| --- | --- |
| App configuration and provider credentials | `~/.config/crewbot/config.json` |
| Account session | `~/.config/crewbot/account-session-cookies.json` |
| Chats, messages, team data, and memory | `~/.local/share/crewbot/chats.db` |
| Installed executable | `~/.local/bin/crewbot` |
| Desktop launcher | `~/.local/share/applications/crewbot.desktop` |

`XDG_CONFIG_HOME` and `XDG_DATA_HOME` override the base directories on Linux and other Unix-like systems. CrewBot reads and writes the paths listed above. See [Configuration and local data](docs/configuration-and-data.md) before making manual backups.

## Build from source

Requirements: Rust stable, Cargo, Node.js, and npm. From the repository root:

```bash
./scripts/install.sh
```

The installer runs `npm ci`, builds `ui/dist`, then runs `cargo build --release --locked` before installing. This keeps the embedded UI and Rust binary in step and avoids selecting a stale `target/release/crewbot`. Release archives use their bundled binary instead. For UI-only development, keep the installed `crewbot` app running, then run `cd ui && npm run dev` in a second terminal and open `http://127.0.0.1:5199`. Vite hot-reloads frontend edits and proxies API calls to the running app, so these changes do not need a Rust rebuild or reinstall. See [Development](docs/development.md) for the full workflow and backend-edit notes, and [installation and Linux releases](docs/installing-and-releases.md) for the release archive workflow.

The GitHub Actions workflow builds the web interface, checks Rust formatting, tests and builds the app, and packages the Linux installer archive for a `v*` release tag.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `CREWBOT_PORT` | Local HTTP port; defaults to `8787`. Still binds to `127.0.0.1`. |
| `CREWBOT_SERVER_HOST` | Bind IP for `crewbot serve`; defaults to `0.0.0.0`. |
| `CREWBOT_SERVER_PORT` | Headless server port; defaults to `8787`. |
| `CREWBOT_SERVER_TOKEN` | Required server Basic Authentication password, at least 32 characters. |
| `CREWBOT_SERVER_TOKEN_FILE` | File to read the server token from when the token variable is unset. |
| `CREWBOT_SERVER_NAME` | Friendly name shown by the server information endpoint. |
| `CREWBOT_PUBLIC_URL` | HTTP(S) origin opened by users; used for OAuth callbacks and MCP validation. |
| `CREWBOT_PUBLISH_ADDRESS` | Docker Compose host interface; defaults to `127.0.0.1`. |
| `CREWBOT_API_KEY` | Optional testing override for the configured provider key; not saved. |
| `CREWBOT_BASE_URL` | Optional testing override for the configured provider endpoint; not saved. |
| `CREWBOT_CLOUD_URL` | Legacy status indicator; it does not enable chat or general cloud sync. |
| `CREWBOT_GITHUB_CLIENT_ID` | Optional OAuth client ID override for the GitHub integration. |
| `CREWBOT_GITHUB_CLIENT_SECRET` | Optional OAuth client secret override for the GitHub integration. |
| `XDG_CONFIG_HOME` | Base directory override for local configuration. |
| `XDG_DATA_HOME` | Base directory override for local chat data. |

Do not place secrets in shell history or share diagnostic output containing environment variables.

## Current limits

- File access is attachment-based by default. With Local Access enabled, an Agent can read and write files and run commands with the user's permissions; destructive or sensitive actions require approval in every mode. Agents still cannot control other apps.
- A chat handles one active turn at a time; stop it with the square button.
- A team has up to four contributors plus one lead.
- Conversation context is trimmed to roughly the latest 180,000 characters.
- General cloud backup, chat sync, and mobile packaging are not implemented.

For system boundaries, data handling, and detailed behavior, see [Architecture](docs/architecture.md), [Configuration and local data](docs/configuration-and-data.md), and [Troubleshooting](docs/troubleshooting.md).
