# 0109. Thread lifecycle automation, pins and inline proposal decisions

- Status: Accepted
- Date: 2026-12-28
- Extends: [0103](0103-persisted-agent-proposal-decisions.md), [0107](0107-routines-and-decision-inbox.md), [0108](0108-assistant-thread-lifecycle.md)

## Context

The first thread lifecycle release settled idle threads lazily on conversation reads, with a fixed seven-day window and no pinned or unread lifecycle state. Proposal cards in threads showed inline controls again, but their Apply and Dismiss paths still bypassed the server Inbox decision route. Unread badges still counted settled, snoozed and archived threads, routine run reports linked back to Inbox instead of deciding there, and Ask history hid archived threads.

## Decision

- **Pinned threads.** Migration 185 adds nullable `pinned_at`. `POST /api/agents/conversations/{id}/organize` accepts `pin` and `unpin`. Pin sets `pinned_at` once, clears snooze, and promotes a settled thread back to the explicit `active` keep-open state; pinned threads never auto-settle. Unpin clears only `pinned_at`. Pinned has its own collapsible shelf, while the row keeps its needs-you, snoozed or settled cue.
- **Auto-settle runs in the background too.** `AGENTS_AUTO_SETTLE_AFTER_DAYS` (default 7, minimum 1) drives both lazy reads and the Celery task `app.agents.tasks.thread_lifecycle.settle_idle_threads`, scheduled every 15 minutes only with `AGENTS_ENABLED`. The sweep walks active, non-suspended workspaces in workspace-bound sessions, skips closing users, respects active runs, pending proposals, snoozes, settled/active overrides, pinned threads, archives and `auto_settle_disabled_at`, and commits only transitions. Conversation GET routes persist lifecycle changes only for writers, so a viewer read cannot settle or wake threads.
- **More organize actions.** The organize request adds `pin`, `unpin`, `mark_unread` and `auto_settle` with a boolean `auto_settle` field. Disable/enable auto-settle sets or clears `auto_settle_disabled_at`. Mark unread rewinds `last_read_ordinal` to before the latest assistant text message, keeps activity time untouched, and answers 409 when the thread has no assistant answer.
- **Unread and archive visibility.** Unread conversation counts exclude archived, settled and effectively snoozed threads, while a pending proposal created after a snooze wakes the thread and lets its unread answer count again. Rail and Ask history rows show an accessible unread marker. Ask history loads archived threads into a collapsible archived shelf, openable read-only and unarchivable from the row menu. Regenerate now reopens a settled thread and wakes a snoozed one, the same as a new message.
- **Inline decisions use the server Inbox path.** A proposal card resolves the persisted proposal id from `/api/agents/proposals/pending`; when present, Apply and Dismiss call the Inbox apply/dismiss endpoints, so stale preview validation, conflict handling and Inbox cleanup are shared with the workbench. Cards without a persisted proposal keep the client domain-API fallback. Routine run report rows carry inline Apply and Dismiss for writers and keep the Inbox link for viewers. For legacy persisted proposals with `tool_call_id IS NULL`, the backend derives the message tool call id (and syncs resolutions) from the preview payload's dedupe key, including apply, dismiss, undo and pending-proposal listing.
- **Snooze picker detail.** Preset rows show the exact localized wake date or time beside the preset label. All new controls and messages are translated across the 20 locale files; the old Inbox-only proposal strings are removed.

## Consequences

- A settled thread stays settled even if nobody opens the assistant, and pinned threads stay open until unpinned or manually settled.
- Proposal decisions from cards and routine reports update the same `agent_proposals` and `agent_proposal_resolutions` records as Inbox, so no duplicate work can be applied from two surfaces.
- Legacy proposals whose persisted row lost its tool call id still clear from Inbox when decided from a thread card or the workbench.
- Migration 185 is additive; rollback still relies on the pre-deploy Safe snapshot of the Securo dataset.

## Enforced by

`backend/tests/test_agent_thread_lifecycle.py`, `backend/tests/test_agent_inbox.py`, `backend/tests/test_agent_proposal_resolutions.py`, `frontend/src/components/agents/proposal-card.test.tsx`, `frontend/src/components/assistant/thread-lifecycle-controls.test.tsx`, `frontend/src/components/assistant/thread-rail.test.tsx`, `frontend/src/components/global-chat-panel.test.tsx`, `frontend/src/pages/assistant.test.tsx` and `frontend/src/pages/routines.test.tsx`.
