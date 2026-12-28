# 0108. Assistant threads can snooze, settle and archive

## Context

The assistant groups conversations by recency. A thread can stay in history for months after it is finished, and an old thread with a pending Inbox decision looks like any other old thread. People need to put a thread aside, keep it open, or close it and still find its transcript later.

## Decision

Migration 184 stores snooze, settlement and archive timestamps on `agent_conversations`. A nullable settlement override records a manual decision. `settled` records a manual settlement, `active` keeps a thread explicitly open across new turns, and a null override allows automatic settlement. A new message reopens a settled thread in automatic mode and starts a fresh inactivity window.

The API settles eligible threads after seven days when it lists or reads conversations in a workspace that allows writes. It checks the latest message, conversation activity including run start and turn completion, manual reopening, and snooze wake. An archived, working, snoozed or waiting thread cannot auto-settle. An explicit active override or `auto_settle_disabled_at` also keeps it open. Routine report conversations stay outside this lifecycle until a person starts a chat on them. Organizing or reading a thread preserves `updated_at`.

Snooze stores an absolute wake time. The browser computes presets and custom date and time values in its local time zone. The far-future UTC timestamp represents an indefinite snooze. A proposal created after snooze began wakes the thread when the proposal is recorded, even if someone resolves it before the next read. A pending proposal that predates the snooze stays hidden in the thread rail until wake. Its Inbox entry stays actionable. A new message, manual unsnooze or the scheduled wake also ends snooze. Ordinary run completion leaves snooze in place.

Archive clears snooze and preserves settlement. An archived transcript can still be read or deleted, and it must be unarchived before it can receive messages or be edited. Unarchiving a previously active thread gives it a fresh inactivity window. Working threads must finish or stop before they can be settled or archived.

## API and interface

`POST /api/agents/conversations/{id}/organize` requires a session and uses the writable workspace dependency to scope the thread lookup. The conversation list excludes archives by default. The assistant rail uses `archived_only=true` to give the Archived shelf its own list limit. `include_archived=true` returns both active and archived rows within a single limit. Conversation reads include the latest pending Inbox proposal timestamp for classification.

The rail puts each thread in one shelf. Archive takes precedence, then Working, Pinned, Needs you for a pending decision that is visible after snooze, Snoozed, Settled and the existing active date groups. The docked history groups the same states, including an archived shelf. A pending proposal is decided on its thread card, a routine report row or from Inbox, all recording the same resolution; an archived thread's proposal is decided from Inbox. See [0109](0109-thread-lifecycle-automation-and-inline-decisions.md) for the background settlement task, pins, unread filtering and server-backed inline decisions.

## Enforced by

`backend/tests/test_agent_thread_lifecycle.py`, the PostgreSQL migration schema check, and the assistant rail, workspace and docked history tests. The date math and custom snooze validation have focused frontend tests.
