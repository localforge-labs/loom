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

To remove the installed executable and launcher later, run `./scripts/uninstall.sh`. Loom's configuration, credentials, account session, and chat data stay in place. See [installation and Linux releases](installing-and-releases.md) for installing a downloaded release archive.

## Run the desktop app

Launch **Loom** from the desktop application menu or run:

```bash
loom
```

While the app is running, open `http://127.0.0.1:8787` on the same computer to use the web interface. The service binds to loopback and does not accept remote-device connections.

To run Loom on a separate headless host, use the protected `loom serve` command or Docker Compose instructions in [Headless server](headless-server.md).

## Development mode

Run the Rust app in one terminal:

```bash
cargo run
```

For the live Vite interface, run the UI dev server in another terminal:

```bash
cd ui
npm run dev
```

The Vite proxy is configured in `ui/vite.config.ts`. Rebuild the UI and restart the Rust app when validating the embedded production interface.

## Connect an MCP client

With Loom running, configure a client for the Streamable HTTP endpoint:

```text
http://127.0.0.1:8787/mcp
```

Alternatively, configure an MCP client to launch the binary over stdio using `loom mcp`. See [MCP server](mcp.md) for example client configuration and the exact exposed data.

## Environment variables

| Variable | Effect |
| --- | --- |
| `LOOM_PORT` | Local HTTP port; defaults to `8787`. The service still binds to `127.0.0.1`. |
| `LOOM_SERVER_HOST` | Headless server bind IP; defaults to `0.0.0.0`. |
| `LOOM_SERVER_PORT` | Headless server port; defaults to `8787`. |
| `LOOM_SERVER_TOKEN` | Required Basic Authentication password in headless mode; at least 32 characters. |
| `LOOM_SERVER_TOKEN_FILE` | File containing the headless server token. |
| `LOOM_SERVER_NAME` | Friendly server name. |
| `LOOM_PUBLIC_URL` | Browser-facing origin for account OAuth and MCP validation. |
| `LOOM_PUBLISH_ADDRESS` | Docker Compose host bind address; defaults to `127.0.0.1`. |
| `LOOM_API_KEY` | Testing override used as the API key for configured providers. Not persisted. |
| `LOOM_BASE_URL` | Testing override used as the provider base URL. Not persisted. |
| `LOOM_CLOUD_URL` | Legacy status indicator; it does not enable chat or general cloud sync. |
| `LOOM_GITHUB_CLIENT_ID` | Optional GitHub OAuth client ID override. |
| `LOOM_GITHUB_CLIENT_SECRET` | Optional GitHub OAuth client secret override. |
| `XDG_CONFIG_HOME` | Overrides the base directory for local configuration on Linux/Unix. |
| `XDG_DATA_HOME` | Overrides the base directory for local chat data on Linux/Unix. |

Do not place secrets in shell history or share diagnostic output containing environment variables.

Loom reads and writes its configuration and chat database under the locations listed in [Configuration and local data](configuration-and-data.md). It does not search other application directories for data.
