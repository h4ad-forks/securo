# 0107. Routines get triggers, an approval policy and one decision Inbox

- Status: Accepted
- Date: 2026-12-27
- Extends: [0014](0014-ai-agents-module.md), [0041](0041-in-app-notifications.md), [0070](0070-agent-routines.md), [0076](0076-an-agent-for-what-the-rules-miss.md), [0103](0103-persisted-agent-proposal-decisions.md)

## Context

Routines (ADR 0070) only start on a clock and only report. A proposal made inside a routine stayed in the hidden routine conversation and never reached a person, while proposals made in threads lived on their cards and category and reconciliation suggestions waited in Rules. Nothing described which changes a routine may make by itself. Meanwhile automatic categorization lived as a separate mode under Rules, not beside the routines.

## Decision

- A routine has a **trigger**: an existing schedule, an event (`transactions_arrived`, `budget_80`, `month_closed`) or manual only. Event routines have no next scheduled time. Events are queued by the post-commit sync and import hooks and checked hourly for budget and month-close triggers; a routine runs once per event burst/period and never twice at once.
- A routine has an **approval** policy: `ask` (every change is a proposal), `repeat_merchants` (the built-in categorize routine may file a transaction only when the same merchant/description was already filed under that category by the person) or `apply_all` (explicit legacy apply mode). Agent routines keep proposals only. Rules always run before the model. Confidence is shown in Inbox, not used to auto-file.
- A built-in `categorize_transactions` routine replaces the Rules settings row as the visible home of automatic categorization. Its runs call the existing category fallback engine with the routine's approval policy and agent. The background category fallback sweep skips workspaces with an active built-in routine, so legacy settings keep working without double work.
- Agent proposals are persisted in `agent_proposals` (workspace, addressee, agent, conversation, routine, run, source, kind, title, summary, preview payload, tool name and original arguments, status, dedupe key, decision actor/time, applied ref). The MCP tool registry records every preview returned by a `propose_*` tool, whether it came from a thread, a routine run or an external MCP client. Identical pending proposals are deduplicated.
- Inbox is the one queue for pending decisions. `GET /api/inbox` returns pending proposals, category suggestions and reconciliation suggestions in one list with a unified id and counts. `POST /api/inbox/proposals/{id}/apply` re-runs the proposal tool preview under the approver's permissions, marks it stale and refreshes the preview if the data moved, otherwise applies through the existing tool handler with `apply=True`, locks the row so a second decision conflicts, and marks the conversation resolution when there is one. Dismiss resolves it without writing. A proposal card in a thread keeps its own `Dismiss`, `Apply change`, `Undo` and `Ask again` controls; when a persisted proposal exists, Apply and Dismiss call the same Inbox decision endpoint, recording the shared resolution and updating the persisted proposal so it leaves Inbox. Older cards without a persisted proposal fall back to the domain APIs and resolution endpoint. Routine report proposal rows carry the same inline Apply and Dismiss controls for writers, while viewers keep the quiet Inbox link. `GET /api/agents/proposals/pending` includes the persisted `proposal_id` for pending cards, including legacy rows with a missing tool call id matched by preview dedupe key. The routine builder embeds the assistant conversation beside the draft instead of linking out to `/assistant/new`.
- Rules > Waiting for you becomes a link to Inbox; the category fallback settings row leaves Rules. Agent Studio's Routines tab becomes a read-only agent-scoped list linking to the workspace Routines page.
- UI routes: `/routines` (overview, detail, new/edit builder, run report) and `/inbox` (queue, workbench, origin inspector). The main sidebar adds Routines and Inbox beside Assistant. Routine runs expose `started_at`, `duration_ms`, `proposal_count` and the run's Inbox proposals in the API.
- Notifications add a derived `agent_proposals` kind with the pending count and an Inbox link. Routine reports link to `/routines/:routine_id/runs/:run_id`.
- The routine map uses `@xyflow/react` as a fixed three-lane diagram (trigger, steps, outcomes), not a freeform graph editor. The builder updates it from form state; routine detail selects nodes to show their settings.

## Consequences

- A routine proposal outlives a chat or hidden routine run and can be applied later from Inbox.
- Applying a proposal uses the same validation and services as the HTTP write route; no second write path is added.
- Existing `suggest` and `apply` category fallback settings remain valid; `repeat_merchants` is a new mode. Migrating old `apply` users to it is a product choice left explicit in the builder.
- The backend adds migrations 182 (`agent_proposals`) and 183 (routine trigger and approval columns) on top of the assistant UI redesign branch.

## Enforced by

`backend/tests/test_agent_inbox.py` and `backend/tests/test_agent_routine_triggers.py`, with existing `tests/test_agent_proposal_resolutions.py`, `tests/test_category_fallback.py`, workspace boundary, write permission, backup and migration checks.
