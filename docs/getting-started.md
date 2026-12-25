# Getting started

## Requirements

- Rust stable toolchain and Cargo.
- Node.js and npm for the Vite UI.
- Tauri's system dependencies for the native desktop window. On Debian or Ubuntu, see [Tauri's Linux prerequisites](https://v2.tauri.app/start/prerequisites/). On Fedora, install:

  ```bash
  sudo dnf install webkit2gtk4.1-devel openssl-devel curl wget file libappindicator-gtk3-devel librsvg2-devel libxdo-devel
  sudo dnf group install c-development
  ```

The local website uses the same backend and does not require the desktop window to be the active surface.

## Build

From the project root:

```bash
cd ui
npm ci
npm run build
cd ..
cargo build --release --locked
```

The UI build writes `ui/dist`; the Rust build embeds those assets. Install the release binary and desktop launcher for your user:

```bash
./scripts/install.sh
```

To remove the installed executable and launcher later, run `./scripts/uninstall.sh`. CrewBot's configuration, credentials, account session, and chat data stay in place. See [installation and Linux releases](installing-and-releases.md) for installing a downloaded release archive.

## Run the desktop app

Launch **CrewBot** from the desktop application menu or run:

```bash
crewbot
```

While the app is running, open `http://127.0.0.1:8787` on the same computer to use the web interface. The service binds to loopback and does not accept remote-device connections.

To run CrewBot on a separate headless host, use the protected `crewbot serve` command or Docker Compose instructions in [Headless server](headless-server.md).

## Development mode

For React and styling changes, keep the installed CrewBot app running. It provides the local API and login session; starting it does not compile Rust:

```bash
crewbot
```

In a second terminal, start Vite:

```bash
cd ui
npm run dev
```

Open `http://127.0.0.1:5199`. Vite hot-reloads UI edits and proxies `/api` requests to CrewBot at `127.0.0.1:8787`, so the dev page uses your normal local account and settings. Leave CrewBot running while testing; without its backend, login and other API-backed screens cannot work. You do not need to rebuild or reinstall CrewBot for UI-only changes.

For Rust/API changes, close the installed app first, then run `cargo run` from the repository root and leave it running while Vite is open. This makes the API come from the source tree; Rust changes may compile, but UI edits still hot-reload without recompiling Rust. Only build and reinstall when checking the UI embedded in a packaged desktop app.

## Connect an MCP client

With CrewBot running, configure a client for the Streamable HTTP endpoint:

```text
http://127.0.0.1:8787/mcp
```

Alternatively, configure an MCP client to launch the binary over stdio using `crewbot mcp`. See [MCP server](mcp.md) for example client configuration and the exact exposed data.

## Environment variables

| Variable | Effect |
| --- | --- |
| `CREWBOT_PORT` | Local HTTP port; defaults to `8787`. The service still binds to `127.0.0.1`. |
| `CREWBOT_SERVER_HOST` | Headless server bind IP; defaults to `0.0.0.0`. |
| `CREWBOT_SERVER_PORT` | Headless server port; defaults to `8787`. |
| `CREWBOT_SERVER_TOKEN` | Required Basic Authentication password in headless mode; at least 32 characters. |
| `CREWBOT_SERVER_TOKEN_FILE` | File containing the headless server token. |
| `CREWBOT_SERVER_NAME` | Friendly server name. |
| `CREWBOT_PUBLIC_URL` | Browser-facing origin for account OAuth and MCP validation. |
| `CREWBOT_PUBLISH_ADDRESS` | Docker Compose host bind address; defaults to `127.0.0.1`. |
| `CREWBOT_API_KEY` | Testing override used as the API key for configured providers. Not persisted. |
| `CREWBOT_BASE_URL` | Testing override used as the provider base URL. Not persisted. |
| `CREWBOT_CLOUD_URL` | Legacy status indicator; it does not enable chat or general cloud sync. |
| `CREWBOT_GITHUB_CLIENT_ID` | Optional GitHub OAuth client ID override. |
| `CREWBOT_GITHUB_CLIENT_SECRET` | Optional GitHub OAuth client secret override. |
| `XDG_CONFIG_HOME` | Overrides the base directory for local configuration on Linux/Unix. |
| `XDG_DATA_HOME` | Overrides the base directory for local chat data on Linux/Unix. |

Do not place secrets in shell history or share diagnostic output containing environment variables.

CrewBot reads and writes its configuration and chat database under the locations listed in [Configuration and local data](configuration-and-data.md). It does not search other application directories for data.
