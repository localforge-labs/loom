# Configuration and local data

## Default locations

| Data | Default path |
| --- | --- |
| App configuration | `~/.config/crewbot/config.json` |
| Account cookies | `~/.config/crewbot/account-session-cookies.json` |
| Server identity | `~/.config/crewbot/server-id` |
| Conversations, messages, team data, memory | `~/.local/share/crewbot/chats.db` |
| Installed binary | `~/.local/bin/crewbot` |
| Desktop launcher | `~/.local/share/applications/crewbot.desktop` |

On Linux/Unix, `XDG_CONFIG_HOME` and `XDG_DATA_HOME` replace the base directories. The app uses `HOME` for home-directory resolution.

CrewBot uses its current product name for the executable, environment variables, and data directories. Existing installations should be closed and backed up before their configuration and data are moved into these locations. CrewBot does not migrate those directories automatically.

![CrewBot settings](settings.png)

## Directory behavior

CrewBot reads and writes only the paths listed above and respects the configured XDG base directories. It does not search other application directories or merge databases. To transfer an existing data set, close the previous app, make a backup, and move its configuration and data folders to the new locations above. Moving the SQLite files preserves their contents; do not copy a database while the app is running.

## What is stored

`config.json` stores providers and their API keys, agent settings, global generation settings, the MCP approval mode (`balanced`, `manual`, or `full_access`), the web-link destination (`external` or `in_app`), GitHub integration credentials, installed skills, and built-in skill overrides. On Unix, config and account-cookie writes apply file mode `0600`. Headless server mode creates a stable random identity in `server-id` with owner-only permissions.

`chats.db` uses SQLite with write-ahead logging. It contains conversations, messages, team run membership, team chat settings, agent memories, and settings records. Schema setup applies additive migrations when columns are added.

The React/Vite output is embedded in the application binary. It is not the live source of truth for providers or chats.

## Backups and resets

There is no built-in cloud backup or restore workflow. To preserve local data, close CrewBot before copying its configuration and data directories. Because SQLite uses WAL mode, make a consistent database backup with SQLite's backup support or copy the database after the app has closed and its WAL has been checkpointed. Keep `config.json` private because it contains credentials.

Do not delete `chats.db` as a troubleshooting step unless you intend to erase local chat history and memory. Removing configuration also disconnects providers and integrations.

## Environment overrides

`CREWBOT_API_KEY` and `CREWBOT_BASE_URL` override the key and base URL used by configured providers at runtime; they are intended for testing and are not written to config. `CREWBOT_PORT` selects the local desktop HTTP port. `CREWBOT_SERVER_HOST`, `CREWBOT_SERVER_PORT`, `CREWBOT_SERVER_TOKEN`, and `CREWBOT_PUBLIC_URL` configure the opt-in headless server; see [Headless server](headless-server.md). `CREWBOT_CLOUD_URL` is a legacy status indicator and does not enable chat or general cloud sync. Connected server links use the account service separately. `CREWBOT_GITHUB_CLIENT_ID` and `CREWBOT_GITHUB_CLIENT_SECRET` can override OAuth settings for the GitHub integration. See [Getting started](getting-started.md) for the complete variable list.

## Local API access

Desktop mode binds to `127.0.0.1`, which blocks access from other network devices. Headless mode requires HTTP Basic Authentication on all routes except `/healthz`; configure HTTPS at a trusted reverse proxy before allowing internet access. The MCP endpoint applies Host and Origin checks and exposes a narrower, read-only surface. Built-in agents use that endpoint under the configured approval mode. See [MCP server](mcp.md) and [Headless server](headless-server.md).
