# Team request routing

Checked on 2026-12-11.

## Why change the detector?

The previous all-hands shortcut searched for a list of English expressions, including “all three agents” and “all four agents,” plus a second list of contribution verbs. That tied behavior to English phrasing and the current team size. A new roster size or another language would require another string in code.

## Design notes

Agent runtimes commonly separate routing decisions from the chat wording: explicit `@` targets identify named agents, while a small classifier handles natural-language intent. Resolve “everyone” against the configured roster at execution time. Keep the routing decision in runtime state rather than relying on a fixed list of phrases.

## CrewBot implementation

Team routing already has a small model router. It receives the current roster and emits a compact JSON decision. `mode: "one"` selects one responder, `"delegate"` asks one teammate for a sequential contribution, and `"all"` asks the complete live roster for contributions.

For separate tasks assigned to a subset of agents, the router returns `mode: "assign"` and an assignment for each requested agent. It resolves role descriptions to configured agents, then CrewBot runs those assignments in parallel and asks the lead to combine their replies. The router output budget leaves room for the per-agent task descriptions. This avoids treating a multi-agent request as a single handoff to whichever name appears first.

The all-hands path uses the structured `mode: "all"` decision for natural-language requests, with instructions to classify intent across languages and without assuming a team size.

There is one deterministic shortcut: when the message explicitly `@mentions` every current roster member, CrewBot broadcasts directly. That check iterates the actual roster, so it does not contain a list of team sizes or localized request phrases. The existing fan-out and lead synthesis also operate on the current roster.

```text
Explicitly @mention every selected member ──> broadcast to the live roster
Request different tasks from named/role agents ──> mode=assign ──> invoke assigned subset in parallel ──> lead synthesizes
All-hands request ──> mode=all ──> broadcast to the live roster ──> lead synthesizes
Single recipient ──> mode=one ──> route to that member
One teammate consulted sequentially ──> mode=delegate ──> teammate reply ──> caller synthesizes
```

The team-size limit is a separate product setting: the UI and backend currently cap a team at four agents. The routing logic no longer embeds that number. If the product limit changes, update the roster-cap controls and validation separately; fan-out already iterates the supplied roster.

## Handoff boundary

A routed teammate receives the focused task and shared conversation context, then returns one contribution to its caller. The delegated request does not include the team-routing handoff tool, so the recipient cannot start another routing hop. Multiple explicitly assigned tasks may still be run in parallel by the caller; each assignment remains a single hop from that caller.

## Boundaries

Natural-language routing still depends on the configured router model returning a valid structured decision and exact roster ids. If it returns malformed assignments, CrewBot falls back to a single responder rather than making unexpected calls. Explicitly mentioning every selected member bypasses the router for a full-roster broadcast. No live provider request was used to validate model classification or role matching.
