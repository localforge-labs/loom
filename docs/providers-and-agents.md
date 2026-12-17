# Providers and Yarns

![Loom providers and Yarns](providers.png)

## Providers

A provider is a compatible chat API endpoint with a display name, base URL, optional API key, and cached model list. Add it from **Providers & Yarns**. Model discovery calls the provider's `/models` endpoint. A successful discovery stores the returned model IDs; a failed probe leaves the provider available for manual model configuration.

The app stores each provider's credentials locally in `config.json`. On Unix, writes set owner-only file permissions (`0600`). The MCP interface reports whether a key is present but never returns the key or provider URL.

Loom offers curated presets for hosted and local providers, plus a custom endpoint option. Browser sign-in is available for OpenRouter, which supports a PKCE key-link flow. It expires after three minutes, and the key exchange has a 20-second timeout. Other services require an API key created in that provider's account.

## Yarns

The Loom interface calls these configurable AI profiles Yarns. Existing API fields and MCP URIs keep the agent term for compatibility.

A Yarn combines:

- A display name.
- A configured provider and model ID.
- An optional system prompt.
- An optional per-Yarn temperature.
- A wool color and a yarn look for its animated face.
- A setting for showing reasoning when a provider supplies it.
- A set of enabled Markdown skills. Most built-in and installed skills start enabled and can be turned off for one Yarn from the skill's **Availability** list. The **Local Access** skill uses a separate, disabled-by-default opt-in for each Yarn.

Existing profiles receive the default yarn face when Loom loads their configuration. The selected color and look are saved with the Yarn and appear in chat, team assignments, mentions, and Yarn pickers. The face blink respects the system's reduced-motion preference.

The provider owns the credential and endpoint. Yarn profiles refer to the provider by ID. Deleting a provider also removes Yarns that use it.

## Generation settings

Global settings include temperature, response token limit, a global system prompt, a workspace path, a default Yarn, and the persistent memory toggle. The app defaults to temperature `0.7` and `4096` response tokens when the values are unset. Settings input clamps temperature to `0..2` and the token limit to `64..65536`.

The workspace path is metadata supplied to the model. It does not grant the model filesystem access. The built-in chat only sees files that the user explicitly attaches.

## MCP exposure

The MCP server publishes provider names, model IDs, and whether credentials are configured. It deliberately omits provider URLs, API keys, system prompt text, and the workspace path. For the complete tool and resource schemas, see [MCP server](mcp.md).
