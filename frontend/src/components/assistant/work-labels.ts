import type { TFunction } from 'i18next'
import { toolActivity } from '@/lib/agent-tool-activity'

/** What a tool name is called in a work step, in the person's words. */
export function stepLabel(wireName: string, t: TFunction): string {
  const bare = wireName.includes('__') ? wireName.slice(wireName.lastIndexOf('__') + 2) : wireName
  if (bare === 'show_page') {
    return t('agents.workspace.timeline.work.showPage', { defaultValue: 'Opening a page…' })
  }
  if (bare === 'remember') {
    return t('agents.workspace.timeline.work.remember', { defaultValue: 'Saving a memory note…' })
  }
  const activity = toolActivity(wireName)
  return t(`agents.chat.activity.${activity}`, { defaultValue: 'Using a tool…' })
}

/** A run's last known activity, as the live current step says it. */
export function activityLabel(activity: string | undefined, t: TFunction): string {
  if (activity === 'writing') return t('agents.working.writing', { defaultValue: 'Writing the answer' })
  if (activity && activity.startsWith('tool:')) return stepLabel(activity.slice(5), t)
  return t('agents.workspace.timeline.work.thinking', { defaultValue: 'Thinking' })
}

export function stepCountLabel(count: number, t: TFunction): string {
  return count === 1
    ? t('agents.workspace.timeline.work.step', { defaultValue: '1 step' })
    : t('agents.workspace.timeline.work.steps', { count, defaultValue: `${count} steps` })
}
