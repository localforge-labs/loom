# Interactive prompts and response components

This is the initial inventory of common user-facing interactions in CrewBot. It separates reusable presentation from the rules that decide whether an action is allowed. The centered team-assignment row is the first status interaction linked to a skill.

## Inventory

| Interaction | User response | Typical use | CrewBot behavior |
| --- | --- | --- | --- |
| Status or broadcast row | None | Assignment, handoff, tool progress, completion | Announce what happened; keep it in the conversation timeline. |
| Clarifying question | Short text | Missing detail or ambiguous intent | Ask only for information needed to proceed. |
| Single choice | One option | Select a route, agent, or preference | Show a small, labeled option set. |
| Multiple choice | One or more options | Select several agents, files, or settings | State whether multiple choices are allowed. |
| Confirm or deny | One explicit decision | Permission for one tool call or consequential action | Show the target, requested effect, scope, and expiry; record the exact decision. Tool approvals may offer a temporary, task-scoped grant without changing saved settings. |
| Preview then confirm | Confirm, edit, or keep as draft | Sending, publishing, or applying a change | Show the full content and destination before any external action. |
| Structured form | Validated field values | Settings or integration configuration | Validate fields in the host; keep secrets out of ordinary text fields. |
| Secure secret entry | Secret value through a protected field | Password, access token, or one-time code | Use a secure input path with narrow purpose; never echo the value into chat or logs. |
| File or folder picker | Selected local items | Attachments, import, or workspace selection | Use the host picker and limit access to chosen items. |
| Sign-in or account handoff | Complete or cancel authentication | OAuth, device authorization, or passkey flow | Use a dedicated sign-in window or host takeover; do not ask for credentials in chat. |
| Date and time picker | Date, time, and optionally timezone | Scheduling | Make timezone and resulting time explicit. |
| Location picker | Choose or share a place | Location-dependent requests | Request only when the task needs it; show what will be shared. |
| Payment confirmation | Confirm or cancel a purchase | Checkout or paid service | Show the item, unit price, and total before payment. |
| Error with recovery choices | Retry, edit, cancel, or dismiss | Failed calls or invalid input | Explain the cause and preserve user-entered data when possible. |

The status row, progress display, and result notice are related but not response prompts: they report host state and must not be mistaken for approval. Tool approval already has a dedicated host-rendered card for MCP and Internet access calls; it should remain a distinct permission flow even if it later shares visual primitives with other cards.

## Skill association

Known host interactions can carry an identifier such as `team-assignment-broadcast` or `mcp-tool-approval`, plus the ID of the skill that explains the workflow. The assignment row links to `team-chat-routing-orchestration`; `mcp-integrations-tool-use` declares association with the approval and activity identifiers for documentation. The tool approval card does not currently have a skill link.

This association is descriptive. A skill can explain when an interaction is useful, but it cannot create a UI component, call a tool by itself, grant permissions, or approve an action. CrewBot code must validate any interaction type and payload and enforce the user's approval separately.

## External skill boundary

Imported skills are arbitrary Markdown and metadata. Today CrewBot appends the instructions of skills enabled for that Agent to each of its requests; it does not execute included code. Their text and metadata must therefore remain untrusted, even if a skill claims a host interaction identifier. CrewBot currently does not use imported-skill metadata to create prompts or add controls; unknown identifiers have no effect. No skill metadata changes tool availability or approval mode.

If CrewBot later supports skills that request interactions dynamically, the request should use a small, versioned schema with an allowlisted interaction type and validated fields. Permission decisions, sensitive input, external sends, payments, and destructive actions must stay in host-owned flows. The skill can supply context for the prompt, never the authority to perform it.

## Suggested implementation order

1. Keep status/broadcast rows and progress/result notices in the message timeline.
2. Reuse layout and typography for clarification questions and single/multiple choice prompts.
3. Keep confirmation, tool approval, previews, and secure secret entry in separate components with separate permission checks.
4. Add forms and pickers only when a feature needs them, using the existing host validation and picker APIs.

This list is an inventory, not a promise that every interaction type exists in the current CrewBot UI.
