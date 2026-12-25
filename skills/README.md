# Built-in skills

This directory is the source repository for skills shipped with CrewBot. Keep each built-in skill in its own folder with a `SKILL.md` file.

The product's public name is CrewBot. Keep user-facing skill names, metadata, and guidance that refers to the host application consistent with that name.

Each file starts with YAML frontmatter for `id`, `name`, `description`, and optional metadata such as `version` and `author`. The Markdown body contains the guidance sent to agents. Keep runtime guarantees and routing mechanics in the application code; skill text guides model behavior but does not replace those checks.

Built-in skills may list host-defined interaction IDs in `ui_interactions`. This metadata associates documentation and navigation with a host-owned UI flow; it cannot instantiate a component, grant a tool, or authorize an action. Current built-ins are:

- `team-chat-routing-orchestration`, associated with the centered team assignment broadcast.
- `mcp-integrations-tool-use`, associated with MCP approval and tool activity guidance.
- `internet-access`, associated with optional public web search and page reading.

When adding a skill, add its `SKILL.md` to the built-in registry in `src/skills.rs`. CrewBot embeds these files in the binary, shows them in Integrations and Skills, and lets users save a local override that can be reset to the repository version.
