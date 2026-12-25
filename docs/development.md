# Development

## Source map

The current application is a single Rust package with the React UI under `ui/`. See [Architecture](architecture.md) for the responsibility map. The UI uses Vite, TypeScript, React, and Tailwind. The Rust app uses Axum, Tauri, SQLite, and the official `rmcp` SDK for MCP.

## Build and format

```bash
cd ui
npm ci
npm run build
cd ..
cargo fmt --all -- --check
cargo check --all-targets --locked
cargo build --release --locked
```

Build the UI before the Rust release binary so the compiled assets are embedded. The UI package exposes `dev`, `build`, and `preview` scripts; it does not define a separate UI test script.

Rust unit tests live alongside the backend source and can be run with `cargo test`. Mock provider tests exercise local request/stream behavior; they do not prove live provider behavior.

## UI hot reload

For UI-only work, use the installed CrewBot process as the backend instead of starting `cargo run`:

1. Start CrewBot from the app menu or run `crewbot` in a terminal. Leave it running so its local service remains available on `127.0.0.1:8787`.
2. In another terminal, run `cd ui && npm run dev` from the repository root.
3. Open `http://127.0.0.1:5199` and make UI edits. Vite hot-reloads them in the browser and proxies `/api` calls to the running CrewBot service.

This path does not compile or reinstall Rust for React, CSS, or other frontend edits. If the dev page stays on login or API requests fail, first check that CrewBot is still running. To test backend/API edits, close the installed app before running `cargo run`; otherwise the source process may connect to the already-running service. Rebuild the embedded UI and desktop binary only when validating the packaged app.

## Continuous integration

The GitHub Actions workflow in `.github/workflows/ci.yml` builds the UI, checks Rust formatting, runs the Rust unit tests, and builds the release binary on Ubuntu. It installs the Linux desktop dependencies required by Tauri and embeds the built UI before compiling Rust.

## MCP development

MCP tool definitions, output schemas, resources, and transports are in `src/mcp.rs`. Keep reads narrow and return typed structured results. Add new resource URIs and tool schemas to `docs/mcp.md` when they change. Never return secrets or arbitrary file contents from the MCP surface by default.

For a stdio protocol session, run `crewbot mcp` from an MCP client or an inspector that speaks MCP over stdio. Do not add startup banners or log output to stdout; stdout is the JSON-RPC stream.

For Streamable HTTP, launch the app and connect to its loopback `/mcp` route. If changing the transport or protocol SDK, update both transport setup and the compatibility/security section in the MCP guide.

## Changes to configuration fields

When adding a persisted field, update all of the following:

1. The Rust configuration type and serde default/migration behavior.
2. The corresponding API route and response.
3. The TypeScript API type and UI control, when user-editable.
4. The MCP summary/resource only if the field is intentionally safe and useful to external clients.
5. The relevant pages in `docs/`.

Do not expose provider keys, account credentials, prompts, or filesystem paths by copying a whole config object into an MCP response.

## Documentation and screenshots

Keep `README.md` as the short project overview and update the relevant page in `docs/` whenever a user-visible feature, setting, route, data path, or security boundary changes. Update `docs/README.md` when pages are added or moved. Refresh the screenshots when the visible product name, navigation, or key screens change. Do not include real credentials, private account data, or chat content in documentation assets. See [Maintaining documentation](maintaining-docs.md).

## Distribution

The frontend assets are embedded in the one CrewBot binary. A release that changes Rust or React code must rebuild and distribute that application binary. User configuration and chat history live outside the binary and are preserved across app upgrades. After `cargo build --release --locked`, `scripts/package-linux.sh` creates a versioned Linux tarball containing the binary, icon, README, and install/uninstall scripts. See [installation and Linux releases](installing-and-releases.md) for the current packaging plan and runtime requirements.
