# 0103. Agent proposal decisions, thread search and provider health persist on the server

- Status: Accepted
- Date: 2026-12-26

## Context

The agent workspace shows which threads have a proposal waiting and which proposal was applied or dismissed. That state lived only in the browser's localStorage, so it was lost on another browser or after clearing storage, and the server could not mark a thread as waiting. Thread search matched titles only, because the conversation list had no message filter. Connection health was shown only right after pressing Test, since the probe result was never stored.

## Decision

- **Proposal decisions have their own table.** `agent_proposal_resolutions` (`backend/app/agents/models/conversation.py`, migration 176) stores one row per conversation and tool call: workspace, status (`applied`, `dismissed` or `undone`), `created_ref`, who resolved it and when. No row means the proposal is pending. `backend/app/agents/services/proposal_service.py` verifies the conversation is in the workspace and that the tool call is a proposal in its messages: a tool result or assistant tool call whose bare tool name (after any `<server>__` prefix) starts with `propose_`, with a tool result also carrying a `kind` when its data is an object. Other tools such as `show_page` and `remember` carry their own `kind` and are not proposals.
- **A decision is final until undone.** Resolving with the same status returns the existing row without touching its timestamp or actor. Resolving with another decision status answers 409 `proposal already resolved`. Applied rows may carry the reference of what was created, and `POST .../undone` turns an applied row into `undone` idempotently while keeping that reference; dismissal is final and has no undo. When two requests race past the lookup, the unique constraint picks the winner and the loser re-reads it, returning it for the same status or 409 for another.
- **Proposal routes sit on the agents router and writes take the workspace write gate.** `backend/app/agents/api/conversations.py` serves `GET /api/agents/conversations/{id}/proposals`, `POST .../proposals/{tool_call_id}/dismiss`, `POST .../proposals/{tool_call_id}/applied` and `GET /api/agents/proposals/pending`. The two POST routes depend on `current_writable_workspace`; the read routes depend on `current_workspace`. Pending proposals cover conversations in the workspace outside the `routine` channel and leave out resolved tool calls.
- **Thread search is a query parameter.** `GET /api/agents/conversations?query=` matches the title or any message's content, case-insensitively, with `%`, `_` and `\` treated literally. Without it the list is unchanged, and the workspace, agent, channel and limit filters still apply.
- **A provider connection remembers its last test.** `agent_llm_connections` gains nullable `last_test_ok`, `last_test_detail` and `last_tested_at` columns (migration 177). `POST /api/agents/connections/{id}/test` stores the probe result on the row before returning it, including a failed or unreachable result. `ConnectionRead` exposes the three fields; the test response itself is unchanged. Editing the endpoint URL, API key, default model or extra configuration clears the stored test, while renaming the connection keeps it.

## Consequences

- Proposal decisions survive a browser change, and the thread rail and context card can read pending proposals from one server route.
- The resolution table cascades with its conversation and workspace, and it carries `workspace_id` as the data boundary requires.
- Proposal decisions are left out of workspace backups, like the conversations and other agents-module tables they belong to.
- The conversation list runs a message subquery when searching; messages are not indexed for full-text search.
- A connection's stored health is from the last explicit test, not a background check, and stays until tested again, its configuration changes or the connection is deleted.

## Enforced by

`backend/tests/test_agent_proposal_resolutions.py`, `backend/tests/test_agent_conversation_search.py`, `backend/tests/test_agents_connections_api.py`, `backend/tests/test_workspace_boundary_schema.py` and `backend/tests/test_write_permission_coverage.py`.
