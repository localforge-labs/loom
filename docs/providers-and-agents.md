# Providers and Agents

![CrewBot providers and Agents](providers.png)

## Providers

A provider is a compatible chat API endpoint with a display name, base URL, optional API key, and cached model list. Add it from **Providers & Agents**. Model discovery calls the provider's `/models` endpoint. A successful discovery stores the returned model IDs; a failed probe leaves the provider available for manual model configuration.

The app stores each provider's credentials locally in `config.json`. On Unix, writes set owner-only file permissions (`0600`). The MCP interface reports whether a key is present but never returns the key or provider URL.

CrewBot offers curated presets for hosted and local providers, plus a custom endpoint option. Browser sign-in is available for OpenRouter, which supports a PKCE key-link flow. It expires after three minutes, and the key exchange has a 20-second timeout. Other services require an API key created in that provider's account.

OpenAI is shown as one connection card with two choices: an OpenAI API key, or **Continue with ChatGPT** for an eligible ChatGPT account. Both are OpenAI services, but they use separate access and billing systems: API keys use API Platform billing, while ChatGPT plans have plan usage. CrewBot's **Usage** page reads plan limits through Codex App Server's `account/rateLimits/read` RPC and refreshes on demand and every minute. It shows quota windows, remaining percentages, reset times, additional limits, and any reported credits or spend control. The ChatGPT desktop app's built-in Codex view does not expose an App Server endpoint for CrewBot to attach to. CrewBot first uses the executable named by `CREWBOT_CODEX_CLI`, then `codex` on `PATH`, and on Linux can reuse OpenBot's managed Codex runtime. That runtime must be signed in to the same ChatGPT account; CrewBot's **Continue with ChatGPT** sign-in remains separate and can still be used for chat. If no runtime is available or it is signed in to another account, the Usage page shows setup guidance. The Usage page is desktop-only; headless servers do not start CrewBot's local callback flow. Other saved API-key providers are listed on the Usage page, but CrewBot does not estimate their balances when an account-usage endpoint is unavailable. See OpenAI's [Codex App Server guide](https://developers.openai.com/codex/app-server), [Codex CLI guide](https://developers.openai.com/codex/cli), and [billing guide](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform).

## Agents

The CrewBot interface calls these configurable AI profiles Agents. Existing API fields and MCP URIs keep the agent term for compatibility.

An Agent combines:

- A display name.
- A configured provider and model ID.
- An optional system prompt.
- An optional per-Agent temperature.
- An avatar color and style.
- A setting for showing reasoning when a provider supplies it.
- A set of enabled Markdown skills. Most built-in and installed skills start enabled and can be turned off for one Agent from the skill's **Availability** list. The **Local Access** skill uses a separate, disabled-by-default opt-in for each Agent.

Existing profiles receive a default avatar when CrewBot loads their configuration. The selected color and style are saved with the Agent and appear in chat, team assignments, mentions, and Agent pickers. The avatar animation respects the system's reduced-motion preference.

The provider owns the credential and endpoint. Agent profiles refer to the provider by ID. Deleting a provider also removes Agents that use it.

## Generation settings

Global settings include temperature, response token limit, a global system prompt, a workspace path, a default Agent, and the persistent memory toggle. The app defaults to temperature `0.7` and `4096` response tokens when the values are unset. Settings input clamps temperature to `0..2` and the token limit to `64..65536`.

The workspace path is metadata supplied to the model. It does not grant the model filesystem access. The built-in chat only sees files that the user explicitly attaches.

## MCP exposure

The MCP server publishes provider names, model IDs, and whether credentials are configured. It deliberately omits provider URLs, API keys, system prompt text, and the workspace path. For the complete tool and resource schemas, see [MCP server](mcp.md).
