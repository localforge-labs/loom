# Maintaining documentation

CrewBot keeps its user and developer reference in `docs/`. Documentation is part of a feature change: update it in the same change as the code so a fresh reader can understand the current behavior without relying on chat history.

## What to update

| Change | Documentation to review |
| --- | --- |
| New or changed user flow | `README.md`, the relevant guide, and screenshots if the visible screen changed. |
| Settings, saved data, environment variables, or migration | `configuration-and-data.md` and `getting-started.md`. |
| HTTP route or event payload | `http-api.md`. |
| MCP tool, resource, approval rule, or data boundary | `mcp.md`, plus `architecture.md` when the request flow changes. |
| Provider, agent, chat, team, skill, or attachment behavior | The matching topic page and `README.md` when it changes the feature summary. |
| Build, packaging, CI, or source layout | `development.md` and `getting-started.md`. |
| New, renamed, or removed documentation page | `docs/README.md`. |

## Writing and screenshots

- Describe what the current code does. Mark planned or unavailable behavior as such.
- Prefer short steps, exact commands, real paths, and examples that work with a local install.
- Use CrewBot as the product's public name throughout the docs. Keep the repository link, interface terms, and environment-variable names consistent with the code.
- Use synthetic example providers, prompts, agent names, and conversations in screenshots. Never include real keys, account data, private chat content, or tokens.
- Keep the root README as the overview; put setup and feature details on the indexed pages in this directory.

Before sharing a change, check that the documentation links resolve and that the examples use the current `crewbot` command and `CREWBOT_*` environment variables. The previous environment-variable names are mentioned only where compatibility matters.
