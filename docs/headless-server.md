# Headless CrewBot server

CrewBot can run the same React interface and Axum API without opening a Tauri desktop window. This is suitable for a Linux server or a Docker host. Each server keeps its own providers, account session, configuration, and SQLite chat history.

## Run the binary

Create a long random server token and start CrewBot in server mode:

```bash
export CREWBOT_SERVER_TOKEN="$(openssl rand -hex 32)"
export CREWBOT_SERVER_HOST=0.0.0.0
export CREWBOT_SERVER_PORT=8787
export CREWBOT_SERVER_NAME="Legion"
export CREWBOT_PUBLIC_URL="https://crewbot.example.com"
crewbot serve
```

`CREWBOT_SERVER_TOKEN` is required in server mode and must contain at least 32 characters. CrewBot uses HTTP Basic Authentication for the web interface and every API route. When the browser prompts, enter username `crewbot` and use the token as the password. `/healthz` is the only unauthenticated route; it returns only `ok` for health checks.

`CREWBOT_PUBLIC_URL` must be the origin that users open. It is used for account OAuth callbacks and MCP Host/Origin checks. If using a custom OAuth provider, add this origin to the provider's trusted redirect domains. Keep `CREWBOT_PUBLIC_URL` set when CrewBot is behind a reverse proxy.

## Docker Compose

The included image builds the React app and Rust service, then runs `crewbot serve` as an unprivileged user. The default published port is bound to host loopback so a local TLS proxy can reach it without exposing the container directly.

```bash
export CREWBOT_SERVER_TOKEN="$(openssl rand -hex 32)"
export CREWBOT_PUBLIC_URL="https://crewbot.example.com"
docker compose up --build -d
```

Point a TLS-enabled reverse proxy at `http://127.0.0.1:8787`. For a private VPN or LAN, set `CREWBOT_PUBLISH_ADDRESS` to the host address that should accept connections. Do not expose the plain HTTP port to the public internet: Basic Authentication does not encrypt traffic. Use HTTPS at a trusted reverse proxy, or keep access on a trusted private network.

Compose persists configuration and chat history in separate `crewbot-config` and `crewbot-data` volumes. Back up these volumes before moving the server, and restrict access to them because configuration contains provider credentials and the account session.

Useful commands:

```bash
docker compose logs -f crewbot
docker compose down
docker compose up --build -d
```

`docker compose down` keeps the named volumes. Remove those volumes only if you intend to erase that server's CrewBot data.

## Sign in and connect from another device

1. Open the server's `CREWBOT_PUBLIC_URL` in a browser and pass the Basic Authentication prompt.
2. Sign in to the same CrewBot account used on your desktop CrewBot install. The server keeps its own account session in its persistent config volume.
3. CrewBot automatically adds the server to **Account → Connected CrewBot servers** on each signed-in device. The account directory stores only the server name, URL, CrewBot version, and last-seen time. A heartbeat refreshes the last-seen time once a minute.
4. Configure providers and Agents on the server. They are separate from the local CrewBot install.
5. `GET /api/server/info` reports a stable instance ID, server name, public URL, headless status, and signed-in account ID. It is protected by the server token.

The directory is not a remote-control tunnel: open a listed URL and pass that server's Basic Authentication prompt to use its web interface. Use HTTPS through a trusted reverse proxy before accessing the server over the internet. Each CrewBot server has its own token, providers, chat history, and account session. CrewBot Browser's native child webview and Browser Control skill require the desktop window and are unavailable in headless mode. General cloud backup and chat sync are not implemented.

For OAuth sign-in, add the server's public origin to the account service's trusted origins and configure the provider's redirect URI for that URL. Email and password sign-in can use the existing CrewBot account service configuration.

## Configuration

| Variable | Purpose |
| --- | --- |
| `CREWBOT_SERVER_HOST` | Bind IP for `crewbot serve`; defaults to `0.0.0.0`. |
| `CREWBOT_SERVER_PORT` | Server-mode port; defaults to `8787`. |
| `CREWBOT_SERVER_TOKEN` | Basic Authentication password; required and at least 32 characters. |
| `CREWBOT_SERVER_TOKEN_FILE` | Read the token from a file if `CREWBOT_SERVER_TOKEN` is unset. |
| `CREWBOT_SERVER_NAME` | Friendly name returned by `/api/server/info`; defaults to `CrewBot Server`. |
| `CREWBOT_PUBLIC_URL` | Public HTTP(S) origin for OAuth callbacks and MCP request validation. |
| `CREWBOT_PUBLISH_ADDRESS` | Host interface published by Compose; defaults to `127.0.0.1`. |
| `XDG_CONFIG_HOME` | Base path for the server's persistent configuration and account session. |
| `XDG_DATA_HOME` | Base path for the server's persistent SQLite data. |

Server mode is opt-in. Running plain `crewbot` continues to start the desktop app and bind only to `127.0.0.1`.
