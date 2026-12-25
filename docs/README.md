# CrewBot documentation

CrewBot is a local-first desktop chat app built with a Rust service and a React interface. This directory documents how to install, configure, use, develop, and connect to it.

## Start here

- [Installation and Linux releases](installing-and-releases.md): local install and uninstall scripts, release archive creation and publishing, and the Linux packaging recommendation.
- [Architecture](architecture.md): components, request flow, local data boundaries, and the role of MCP.
- [Getting started](getting-started.md): prerequisites, builds, desktop launch, and local website.
- [Headless server](headless-server.md): protected server mode, Docker Compose, and remote access.
- [Providers and Agents](providers-and-agents.md): provider setup, model discovery, Agent profiles, and credentials.
- [Interactive terminal](interactive-terminal.md): the desktop shell, managed process pane, and workspace behavior.
- [Chats and teams](chats-and-teams.md): conversations, memory, team runs, routing, and streamed events.
- [Skills and files](skills-and-files.md): Markdown skills, attachments, workspace selection, and file picker behavior.
- [Screen sessions](screen-sessions.md): capture grants, desktop-control retry loop, app launching, and platform behavior.
- [Interactive prompts](interactive-prompts.md): the prompt inventory, skill links, and trust boundaries for reusable response UI.
- [Accounts and integrations](accounts-and-integrations.md): sign-in, connected service integrations, and cloud-sync status.
- [Configuration and local data](configuration-and-data.md): paths, environment variables, persistence, and backups.

## Interfaces and development

- [MCP server](mcp.md): Streamable HTTP and stdio transports, tools, resources, data limits, and client setup.
- [HTTP API](http-api.md): local UI/backend route reference.
- [Development](development.md): source map, build commands, and maintenance guidance.
- [UI motion and performance](ui-motion-and-performance.md): reduced-motion behavior, lightweight transitions, lazy-loaded views, and streaming render choices.
- [Maintaining documentation](maintaining-docs.md): which pages and screenshots to update as the product changes.
- [Troubleshooting](troubleshooting.md): common setup and connection problems.
- [Team routing notes](team-routing.md): routing behavior and design notes.

## Product boundaries

- Desktop mode binds one Axum service to `127.0.0.1`; headless mode is opt-in and requires server authentication.
- Chat history, provider settings, and skill configuration are stored locally. Account identity is handled by the configured account service.
- The MCP server is a read-only interface for external clients and built-in Agents. It does not expose conversation contents, arbitrary files, credentials, or write operations.
- Built-in Agents call the local MCP server through a scoped tool loop. Settings offers Balanced, Manual, and Full access approval modes; see the [MCP guide](mcp.md).
- The account service stores connected headless server links only; chat history, provider settings, and Agent setup stay on each CrewBot instance. General cloud backup and chat sync are not implemented.

The source README remains the concise overview. This directory is the detailed product and developer reference.

## Current interface screenshots

The screenshots use synthetic data: [chat with a permission request](screenshot.png), [empty chat](screenshot-empty.png), [providers and Agents](providers.png), [integrations](integrations.png), [team setup](team.png), and [settings](settings.png). The root [README](../README.md) shows the current chat, integrations, and empty-chat views.
