# 0105. Answer feedback and regenerate

- Status: Accepted
- Date: 2026-12-27

## Context

Completed assistant answers had only Copy, token usage and a stopped turn marker. A person could not say whether an answer helped, and there was no way to ask again for the same question: sending the question again duplicated it in the thread and left the old answer behind. Feedback and regeneration should survive a reload, work for viewers in a read-only session, and never let a regenerate with attached files claim to read files that were never stored.

## Decision

- **An assistant answer carries an optional feedback rating.** Migration 181 adds nullable `feedback` (`String(10)`) to `agent_messages`. `MessageRead` exposes `feedback`, with `null` for unrated or older messages. `POST /api/agents/conversations/{conversation_id}/messages/{message_id}/feedback` takes `{"rating": "up" | "down" | null}`, verifies the conversation belongs to the current workspace and the message belongs to that conversation, and answers 400 when the message is not an assistant message. Setting `null` clears the rating. The route depends on `current_workspace`, so any member, viewers included, may rate an answer in an active workspace; it changes no financial data, while a suspended workspace or closing account is refused.
- **Regenerate replaces the last turn with a fresh run.** `POST /api/agents/conversations/{conversation_id}/regenerate` returns the same SSE stream headers and event format as `POST /api/agents/{agent_id}/chat`. It depends on `current_workspace`, refuses while a run is active with 409 and the chat endpoint's `STILL_ANSWERING` detail before mutating anything, requires a last user message (409 when the thread has none), and refuses a question with attachments with 422 because attached files are not stored and cannot be read again. It checks the assistant quota like chat, using the conversation's agent to decide whether the instance's own connection answers, and keeps the viewer's read-only tool set with `read_only = true`; a suspended workspace or closing account is refused with 403.
- **The executor reuses the existing question.** `runs.chat_executor` and `AgentExecutor.run` accept `reuse_user_message_id`. In that mode `conversation_service.prepare_regenerate_turn` deletes the previous assistant and tool messages after the reused user message, removes any proposal resolutions for those deleted tool calls and clamps `last_read_ordinal` back to the question, then clears its turn duration, stop marker and feedback; the executor builds history from the existing question instead of appending another user message. Turn timing, stop markers, run activity, memory learning (skipped when read-only), the read-only tool filter and the usual run events all run on the reused message. The conversation title and stored page context label stay in place; when a page context label exists it is passed as the page context primer for the new run. A normal chat call still appends its user message as before.
- **The assistant surfaces offer the actions beside Copy.** In the thread timeline, completed assistant turns show Helpful and Not helpful buttons when feedback is available and a callback is passed; the active thumb follows `message.feedback`, clicking the same one clears it and clicking the other switches. The latest completed assistant turn also offers Regenerate when no run is active or streaming. Viewers keep both actions. Feedback updates the history cache and reverts on failure with a toast.

## Consequences

- Feedback persists with the assistant message and shows again when the thread reopens.
- Regenerating a turn leaves one question and one new answer in the thread, with the previous answer and tool steps removed, and the question's duration and stop marker recorded again for the new run.
- A question sent with files must be asked again with the files attached to get a new answer.
- The two new POST routes are recorded in the write permission allowlist with their reasons, and the contract baseline records owner and viewer statuses for both.
- Follow-up suggestion chips are rendered separately from a model-emitted `securo-followups` fence in Markdown (see `docs/DESIGN.md`); the actions here are thumbs feedback and Regenerate only.

## Enforced by

`backend/tests/test_agent_answer_actions.py`, `backend/tests/test_write_permission_coverage.py`, `backend/tests/api_contract/baseline.json`, `frontend/src/lib/agents-stream.test.ts`, `frontend/src/components/assistant/thread-timeline.test.tsx`, `frontend/src/pages/assistant.test.tsx` and `frontend/src/components/global-chat-panel.test.tsx`.
