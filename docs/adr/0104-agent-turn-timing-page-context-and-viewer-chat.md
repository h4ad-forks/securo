# 0104. Agent turn timing, page context label and read-only viewer chat

- Status: Accepted
- Date: 2026-12-27

## Context

The assistant workspace shows how long a turn took and marks a turn the person stopped, including after reopening the thread. Those facts lived only in the browser state of the tab that streamed the answer, so a reload or another browser lost them. A thread also has no memory of the page its last message came from, although the browser already sends that page context with every chat request. Finally, a viewer could not talk to the assistant at all: the chat route required write access because the reachable tools included proposals and memory learning, even though asking questions about the books is a read-only use case.

## Decision

- **Turn timing and the stop marker persist on the user message that opens a turn.** Migration 179 adds nullable `turn_duration_ms` (integer milliseconds) and `turn_stopped` (boolean) to `agent_messages`. `MessageRead` exposes both fields, with `null` for messages created before this change. The value is written with `conversation_service.record_turn_timing` before the executor yields `done`, and also when the stream is cancelled or closed early. A normal completed answer stores `turn_stopped = false`; a stop, a provider error, a configuration error or the tool-call ceiling stores `turn_stopped = true`. `runs._execute` closes the executor stream on cancellation and `chat_executor` closes its inner generator, so a stopped run saves the marker before followers receive the final event.
- **A thread remembers a short page context label.** Migration 180 adds nullable `page_context_label` (`String(120)`) to `agent_conversations`. `ConversationRead` exposes it on list, get and patch responses. The chat route derives the label from the request's `page_context` dict by taking the first non-empty string among `label`, `title`, `page` and `path`, collapsing whitespace and truncating to 120 characters. A new conversation starts with that label. A later message replaces it only when it carries a usable label, so a message without context keeps the previous one. The page context itself still reaches the executor unchanged.
- **A viewer chats with reading tools only.** `POST /api/agents/{agent_id}/chat` now depends on `current_workspace`. A viewer in an active workspace runs with `read_only = true`, carried through `runs.chat_executor` into `AgentExecutor`; a suspended workspace or closing account is refused with 403 because it writes nothing, conversations included. In read-only mode only tools explicitly tagged `read` from the built-in Securo MCP server are offered, plus `show_page`; every `propose_*` or `is_proposal` tool, `remember`, memory learning, and every tool from an external or unknown MCP server are excluded. The safe default for external servers is exclusion because they declare no read-only contract. Tool initialization is skipped in a read-only session, memory is still shown for context with read-only guidance, and the runtime guardrail, identity primer and context primer tell the model that proposals are unavailable and changes must be made by someone with write access.
- **The person who started a run can stop it.** `POST /api/agents/runs/{run_id}/cancel` now depends on `current_workspace` and allows the request when the caller can write in the workspace or when the run's `user_id` matches the caller. Stopping another member's run needs write access including the workspace hold checks, otherwise it answers 403. All other agent management routes (conversation rename, delete and title generation, proposal decisions, memory, knowledge, routines, connections) stay behind the write gate; feedback and regenerate also refuse a held workspace or closing account.

## Consequences

- Reopening a thread shows its stopped marker and duration from the server, and the stored fields are available to every client.
- The page context label travels with the conversation list and detail responses with no extra request.
- A viewer can ask the assistant questions and stop their own run without gaining a path to workspace writes. A viewer cannot apply a proposal, because none is offered and the decision route remains write-gated.
- Every workspace message gets two nullable columns, and every conversation gets one; existing rows stay `null` until written.
- External MCP servers stay unavailable in viewer sessions until a read-only declaration exists for them.
- The write permission allowlist records the two changed routes with their reasons, and the contract baseline records viewer `200` for chat and `404` for cancel on a missing run id.

## Enforced by

`backend/tests/test_agent_turn_timing_and_viewer_chat.py`, `backend/tests/test_write_permission_coverage.py`, `backend/tests/test_agents_runs.py`, `backend/tests/api_contract/baseline.json` and `backend/tests/test_schema_matches_migrations_postgres.py`.
