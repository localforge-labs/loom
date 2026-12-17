# Loom

![Loom icon](icons/icon.png)

Loom is a local-first desktop workspace for AI chats, individual Yarns, and small Yarn teams. It combines a Rust service, a React interface, a native desktop window, and a local web interface in one application.

Source repository: [`localforge-labs/loom`](https://github.com/localforge-labs/loom).

[![Checks](https://github.com/localforge-labs/loom/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/localforge-labs/loom/actions/workflows/ci.yml?query=branch%3Amain)
[![Latest release](https://img.shields.io/github/v/release/localforge-labs/loom)](https://github.com/localforge-labs/loom/releases)

![Loom chat](docs/screenshot.png)

## Install the first Linux release

Download [Loom 0.2.42 (build 47)](https://github.com/localforge-labs/loom/releases/tag/v0.2.42), extract the `x86_64` archive, then run the included installer from that folder:

```bash
./install.sh
```

The installer works without `sudo` and installs Loom for the current user. Linux needs the WebKitGTK 4.1 runtime; see [Getting started](docs/getting-started.md) for distribution packages. To remove Loom later, run `./uninstall.sh` from the extracted archive.

## What Loom does

- **Connects multiple compatible providers.** Each one keeps its own endpoint, API key, and discovered model list.
- **Builds Yarns from models.** Each Yarn has a name, model, optional system prompt, temperature, color, and reasoning preference.
- **Runs teams.** Up to four Yarns can answer in parallel, then a selected lead combines their replies.
- **Routes team requests.** Requests can be assigned to relevant Yarns, sent to the full roster, or handled by one responder. See [team routing](docs/team-routing.md).
- **Keeps history on this computer.** Conversations and team runs use SQLite, survive restarts, and can be searched or exported to Markdown.
- **Attaches local files on request.** Choose a project folder and attach up to eight files per message, with a 120,000-character limit per file. Yarns do not browse the disk unless Local Access is enabled for that Yarn.
- **Renders Markdown and code.** Tables, lists, and syntax-highlighted code blocks are supported.
- **Provides a local MCP interface.** Yarns and external MCP clients can read scoped summaries of Loom providers, Yarn profiles (called agents in the compatibility API), skills, settings, and integration status. Manual approval is available; the server does not expose chats, credentials, arbitrary files, or write operations.
- **Offers optional Internet access.** A Yarn with the built-in Internet access skill can search the public web and read public pages. Each Yarn has its own switch, requests are read-only, and Balanced or Manual approval asks before each one.
- **Keeps source links out of the chat.** Web links open in your default browser, or in a distinct Loom Browser tab in the same window. Yarns can use the built-in Browser Control skill to read and operate that visible tab, with per-Yarn access and user handoffs for sign-in or sensitive steps.
- **Offers a local web interface** alongside the native desktop window. Both use the same backend and data.
- **Supports headless Loom servers.** Run `loom serve` or Docker Compose on another device and open its web interface through a protected URL. See [Headless server](docs/headless-server.md).

Keyboard shortcuts: `Ctrl+N` starts a chat, `Ctrl+,` opens Settings, `Enter` sends, and `Shift+Enter` inserts a line break.

## Providers and Yarns

On **Providers & Yarns**, add a compatible chat endpoint, provide its base URL and API key, and select **Test connection**. Loom discovers the models the endpoint reports. A local example is `http://127.0.0.1:11434/v1`.

Create one or more Yarns from those models. Choose a Yarn for a chat, or select up to four Yarns and a lead for a team run. See [Providers and Yarns](docs/providers-and-agents.md) and [Chats and teams](docs/chats-and-teams.md).

## Accounts and connected servers

Account sign-in is handled by the account service configured for this build. The local app stores its session cookie with owner-only permissions. Provider settings, chat history, and attached-file selections remain local.

Loom syncs profile details through the account service and keeps chats, provider settings, and Yarn setup local. A headless Loom server signed in to the same account is listed under **Account → Connected Loom servers**. The directory contains only the server name, public URL, version, and last-seen time; it does not sync chats, provider keys, or settings. General cloud backup and chat sync are not implemented, and `POST /api/account/cloud/sync` still returns `501`.

Each headless server keeps its own provider settings and chat history. Set `LOOM_PUBLIC_URL` to the HTTPS address users open, then sign in to the same account on that server and on the desktop Loom install to discover it.

## Run Loom

Launch **Loom** from the desktop application menu or run:

```bash
loom
```

While it is running, open `http://127.0.0.1:8787` in a browser on the same computer. The service binds to loopback, so it is not reachable from other devices. The native window and web interface share the same Axum service, account session, settings, and chat history.

For a separate headless host, see [Headless server](docs/headless-server.md) for the `loom serve` command, Docker image, access protection, and remote-browser setup.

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
| App configuration and provider credentials | `~/.config/loom/config.json` |
| Account session | `~/.config/loom/account-session-cookies.json` |
| Chats, messages, team data, and memory | `~/.local/share/loom/chats.db` |
| Installed executable | `~/.local/bin/loom` |
| Desktop launcher | `~/.local/share/applications/loom.desktop` |

`XDG_CONFIG_HOME` and `XDG_DATA_HOME` override the base directories on Linux and other Unix-like systems. Loom reads and writes the paths listed above. See [Configuration and local data](docs/configuration-and-data.md) before making manual backups.

## Build from source

Requirements: Rust stable, Cargo, Node.js, and npm. From the repository root:

```bash
./scripts/install.sh
```

The installer runs `npm ci`, builds `ui/dist`, then runs `cargo build --release --locked` before installing. This keeps the embedded UI and Rust binary in step and avoids selecting a stale `target/release/loom`. Release archives use their bundled binary instead. For development, run `cargo run` to serve the embedded UI, or use `cd ui && npm run dev` for the Vite interface with the local API proxy. See [installation and Linux releases](docs/installing-and-releases.md) for the release archive workflow.

The GitHub Actions workflow builds the web interface, checks Rust formatting, tests and builds the app, and checks and packages the Linux installer archive. Pushing a matching `v*` tag publishes that archive as a GitHub release. The first release is `v0.2.42`.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `LOOM_PORT` | Local HTTP port; defaults to `8787`. Still binds to `127.0.0.1`. |
| `LOOM_SERVER_HOST` | Bind IP for `loom serve`; defaults to `0.0.0.0`. |
| `LOOM_SERVER_PORT` | Headless server port; defaults to `8787`. |
| `LOOM_SERVER_TOKEN` | Required server Basic Authentication password, at least 32 characters. |
| `LOOM_SERVER_TOKEN_FILE` | File to read the server token from when the token variable is unset. |
| `LOOM_SERVER_NAME` | Friendly name shown by the server information endpoint. |
| `LOOM_PUBLIC_URL` | HTTP(S) origin opened by users; used for OAuth callbacks and MCP validation. |
| `LOOM_PUBLISH_ADDRESS` | Docker Compose host interface; defaults to `127.0.0.1`. |
| `LOOM_API_KEY` | Optional testing override for the configured provider key; not saved. |
| `LOOM_BASE_URL` | Optional testing override for the configured provider endpoint; not saved. |
| `LOOM_CLOUD_URL` | Legacy status indicator; it does not enable chat or general cloud sync. |
| `LOOM_GITHUB_CLIENT_ID` | Optional OAuth client ID override for the GitHub integration. |
| `LOOM_GITHUB_CLIENT_SECRET` | Optional OAuth client secret override for the GitHub integration. |
| `XDG_CONFIG_HOME` | Base directory override for local configuration. |
| `XDG_DATA_HOME` | Base directory override for local chat data. |

Do not place secrets in shell history or share diagnostic output containing environment variables.

## Current limits

- File access is attachment-based by default. With Local Access enabled, a Yarn can read and write files and run commands with the user's permissions; destructive or sensitive actions require approval in every mode. Yarns still cannot control other apps.
- A chat handles one active turn at a time; stop it with the square button.
- A team has up to four contributors plus one lead.
- Conversation context is trimmed to roughly the latest 180,000 characters.
- General cloud backup, chat sync, and mobile packaging are not implemented.

For system boundaries, data handling, and detailed behavior, see [Architecture](docs/architecture.md), [Configuration and local data](docs/configuration-and-data.md), and [Troubleshooting](docs/troubleshooting.md).
