# Accounts and integrations

## Account sign-in

Sign-up, sign-in, sign-out, and session checks are handled by the configured account service. The app keeps its session cookies locally in `account-session-cookies.json` under the configuration directory and sets owner-only Unix permissions when saving them. Account identities are not stored in the chat database. Existing installs rename the earlier `neon-session-cookies.json` file when the Loom file does not yet exist.

The app's current account endpoints are described in [HTTP API](http-api.md). Chat history and provider configuration remain on the local computer.

## Connected Loom servers

Headless servers signed in to the same account appear in **Account → Connected Loom servers** when `LOOM_PUBLIC_URL` is configured. Loom registers the persistent server identity and refreshes its last-seen time every minute. The account directory stores only the server name, URL, app version, and last-seen time. It does not sync chats, provider keys, settings, or the headless server's Basic Authentication token. Opening a listed URL still requires that server's own token.

If Google sign-in reports that an account is not linked, sign in with the method originally used for that Loom account, then choose **Connect Google** under **Account → Sign-in methods**. Use the same email address for both methods. Loom links the provider only after you are signed in to the existing account.

## GitHub connection

Loom can connect a GitHub account to list repositories. The UI supports browser authorization, device authorization, and a manually supplied access token. The current device flow requests `read:user` and `repo` scopes. The integration stores its token and login in the local config file; the token is never returned through the MCP interface.

The GitHub repository endpoint returns repository metadata such as name, visibility, description, web URL, default branch, and update time. Disconnecting removes the locally saved token.

## Provider browser authorization

Browser sign-in is available for the hosted endpoint supported by this build. It uses a PKCE code challenge and a loopback callback; each attempt expires after 180 seconds. The callback exchanges the code for an API key and writes it to local provider configuration. If browser authorization fails or times out, the UI offers manual API-key entry. Other compatible endpoints use API keys.

## Cloud saving

General cloud backup and chat sync are not implemented. `GET /api/account/cloud` reports whether `LOOM_CLOUD_URL` is set; `POST /api/account/cloud/sync` returns HTTP `501 Not Implemented`. The separate connected-server directory stores only server link metadata as described above.
