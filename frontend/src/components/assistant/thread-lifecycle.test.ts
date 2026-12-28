import { describe, expect, it } from 'vitest'
import type { AgentConversation } from '@/lib/api'
import {
  customSnoozeTime,
  effectiveSnooze,
  emptyThreadLifecycle,
  INDEFINITE_SNOOZE,
  snoozePresetDetail,
  snoozePresets,
  snoozePresetTime,
  threadCueStatus,
  threadReadInterval,
  threadShelf,
} from '@/components/assistant/thread-lifecycle'

const now = new Date(2028, 0, 2, 15)
const before = new Date(now.getTime() - 60_000).toISOString()
const after = new Date(now.getTime() + 60_000).toISOString()

function conversation(overrides: Partial<AgentConversation> = {}): AgentConversation {
  return {
    ...emptyThreadLifecycle,
    id: 'thread',
    agent_id: 'assistant',
    channel: 'web',
    title: null,
    created_at: before,
    updated_at: before,
    ...overrides,
  }
}

describe('thread lifecycle shelves', () => {
  it('keeps archived threads ahead of running and pending work', () => {
    const thread = conversation({ archived_at: before, latest_pending_proposal_at: after, settled_at: before })
    expect(threadShelf(thread, true, now)).toBe('archived')
    expect(threadShelf({ ...thread, archived_at: null }, true, now)).toBe('working')
  })

  it('hides an older pending proposal until wake and promotes a new proposal immediately', () => {
    const thread = conversation({
      snoozed_at: now.toISOString(),
      snoozed_until: INDEFINITE_SNOOZE,
      latest_pending_proposal_at: before,
    })
    expect(effectiveSnooze(thread, now.getTime())).toBe(INDEFINITE_SNOOZE)
    expect(threadShelf(thread, false, now)).toBe('snoozed')
    expect(threadShelf({ ...thread, latest_pending_proposal_at: after }, false, now)).toBe('needsYou')
    expect(threadShelf({ ...thread, snoozed_until: now.toISOString() }, false, now)).toBe('needsYou')
  })

  it('honors persisted settlement and an explicit keep-open override', () => {
    expect(threadShelf(conversation({ settled_at: before }), false, now)).toBe('settled')
    expect(threadShelf(conversation({ settled_override: 'settled' }), false, now)).toBe('settled')
    expect(threadShelf(conversation({ settled_override: 'active', settled_at: before }), false, now)).toBe('today')
  })

  it('puts pinned threads ahead of waiting, snoozed, settled and dated shelves', () => {
    const thread = conversation({
      pinned_at: before,
      latest_pending_proposal_at: after,
      snoozed_at: now.toISOString(),
      snoozed_until: INDEFINITE_SNOOZE,
      settled_at: before,
    })
    expect(threadShelf(thread, false, now)).toBe('pinned')
    expect(threadShelf({ ...thread, archived_at: before }, false, now)).toBe('archived')
    expect(threadShelf({ ...thread, archived_at: null }, true, now)).toBe('working')
    expect(threadShelf({ ...thread, pinned_at: null }, false, now)).toBe('needsYou')
  })

  it('keeps a useful lifecycle cue on pinned threads', () => {
    const pinned = conversation({ pinned_at: before })
    expect(threadCueStatus(pinned, 'pinned', now)).toBe('pinned')
    expect(threadCueStatus({ ...pinned, latest_pending_proposal_at: after }, 'pinned', now)).toBe('needsYou')
    expect(threadCueStatus({
      ...pinned,
      latest_pending_proposal_at: null,
      snoozed_at: now.toISOString(),
      snoozed_until: INDEFINITE_SNOOZE,
    }, 'pinned', now)).toBe('snoozed')
    expect(threadCueStatus({
      ...pinned,
      latest_pending_proposal_at: null,
      settled_override: 'settled',
      settled_at: before,
    }, 'pinned', now)).toBe('settled')
    expect(threadCueStatus(pinned, 'today', now)).toBeNull()
  })

  it('refreshes at the next near wake time', () => {
    const wake = new Date(now.getTime() + 15_000).toISOString()
    expect(threadReadInterval([conversation({ snoozed_until: wake })], now.getTime())).toBe(15_000)
    expect(threadReadInterval([conversation({ snoozed_until: wake, archived_at: before })], now.getTime())).toBe(60_000)
  })
})

describe('snooze wake times', () => {
  it('sorts and deduplicates preset wake minutes and skips a passed evening', () => {
    // Sunday 15:00 makes this evening equal to +3h and tomorrow equal to next Monday.
    expect(snoozePresets(now)).toEqual(['oneHour', 'threeHours', 'tomorrow'])
    expect(snoozePresetTime('thisEvening', new Date(2028, 0, 2, 19))).toBeNull()
    expect(snoozePresetTime('nextWeek', new Date(2028, 0, 3, 8))).toBe(new Date(2028, 0, 10, 9).toISOString())
    expect(snoozePresetTime('tomorrow', new Date(2028, 0, 31, 19))).toBe(new Date(2028, 1, 1, 9).toISOString())
  })

  it('shows the exact localized wake time beside each preset', () => {
    const hourMinute = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' })
    const dateTime = new Intl.DateTimeFormat('en-US', {
      weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
    })
    expect(snoozePresetDetail('oneHour', now, 'en-US')).toBe(
      hourMinute.format(new Date(2028, 0, 2, 16, 0)),
    )
    expect(snoozePresetDetail('thisEvening', now, 'en-US')).toBe(
      hourMinute.format(new Date(2028, 0, 2, 18, 0)),
    )
    expect(snoozePresetDetail('tomorrow', now, 'en-US')).toBe(
      dateTime.format(new Date(2028, 0, 3, 9, 0)),
    )
    expect(snoozePresetDetail('tomorrow', now, 'en-US')).toContain('Jan 3')
    expect(snoozePresetDetail('tomorrow', now, 'en-US')).toContain('9:00 AM')
    expect(snoozePresetDetail('nextWeek', now, 'en-US')).toBe(
      dateTime.format(new Date(2028, 0, 3, 9, 0)),
    )
    expect(snoozePresetDetail('nextWeek', new Date(2028, 0, 3, 8), 'en-US')).toBe(
      dateTime.format(new Date(2028, 0, 10, 9, 0)),
    )
    expect(snoozePresetDetail('thisEvening', new Date(2028, 0, 2, 19), 'en-US')).toBeNull()
  })

  it('accepts decimal comma durations and refuses invalid or zero amounts', () => {
    expect(customSnoozeTime({ mode: 'duration', amount: '1,5', unit: 'hours' }, now)).toEqual({
      wake: new Date(now.getTime() + 90 * 60_000).toISOString(),
    })
    expect(customSnoozeTime({ mode: 'duration', amount: '1e2', unit: 'minutes' }, now)).toEqual({ error: 'invalidDuration' })
    expect(customSnoozeTime({ mode: 'duration', amount: '0', unit: 'days' }, now)).toEqual({ error: 'invalidDuration' })
  })

  it('converts a local date and time to UTC, refusing invalid dates and past times', () => {
    expect(customSnoozeTime({ mode: 'dateTime', date: '2028-01-03', time: '09:00' }, now)).toEqual({
      wake: new Date(2028, 0, 3, 9).toISOString(),
    })
    expect(customSnoozeTime({ mode: 'dateTime', date: '2028-02-30', time: '09:00' }, now)).toEqual({ error: 'invalidDateTime' })
    expect(customSnoozeTime({ mode: 'dateTime', date: '2028-01-02', time: '15:00' }, now)).toEqual({ error: 'future' })
  })
})
