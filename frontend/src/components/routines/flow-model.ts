import type { TFunction } from 'i18next'
import type { Agent, RoutineApproval, RoutineKind, RoutineSchedule, RoutineTrigger } from '@/lib/api'
import { agentLabel } from '@/lib/agent-label'
import { describeSchedule, describeTrigger, eventLabel, triggerEvent, triggerKind, triggerKindLabel } from '@/lib/routine-schedule'
import type { FlowIconKey, RoutineFlowEdge, RoutineFlowModel, RoutineFlowNode } from '@/components/routines/RoutineFlow'

export interface FlowModelInput {
  kind: RoutineKind
  trigger: RoutineTrigger
  schedule: RoutineSchedule | null
  approval: RoutineApproval
  agent: Agent | null
  instructions?: string
  active?: boolean
}

function triggerIcon(trigger: RoutineTrigger): FlowIconKey {
  switch (triggerKind(trigger)) {
    case 'event':
      return 'zap'
    case 'manual':
      return 'play'
    default:
      return 'calendar'
  }
}

function triggerSubtitle(
  trigger: RoutineTrigger,
  schedule: RoutineSchedule | null,
  t: TFunction,
  lang: string,
): string {
  switch (triggerKind(trigger)) {
    case 'event':
      switch (triggerEvent(trigger)) {
        case 'budget_80':
          return t('routines.flow.triggerSub.budget80', 'When a budget crosses 80% of its limit')
        case 'month_closed':
          return t('routines.flow.triggerSub.monthClosed', 'When a month closes')
        default:
          return t('routines.flow.triggerSub.transactionsArrived', 'After a sync or import · about a minute later')
      }
    case 'manual':
      return t('routines.flow.triggerSub.manual', 'Runs when you press Run now')
    default:
      return describeSchedule(schedule, t, lang)
  }
}

/** The trigger node's human title: the event's words, manual only, or the schedule. */
function triggerTitle(
  trigger: RoutineTrigger,
  schedule: RoutineSchedule | null,
  t: TFunction,
  lang: string,
): string {
  if (triggerKind(trigger) === 'schedule') {
    return describeSchedule(schedule, t, lang) || t('routines.trigger.schedule', 'Schedule')
  }
  if (triggerKind(trigger) === 'event') {
    return eventLabel(triggerEvent(trigger), t)
  }
  return describeTrigger(trigger, schedule, t, lang)
}

function outcomeNodes(
  input: FlowModelInput,
  t: TFunction,
): { nodes: RoutineFlowNode[]; edges: RoutineFlowEdge[] } {
  if (input.kind === 'categorize_transactions') {
    const approval = input.approval
    const autoChip =
      approval === 'repeat_merchants'
        ? { tone: 'ok' as const, label: t('routines.flow.runsByItself', 'Runs by itself'), icon: 'check' as const }
        : approval === 'apply_all'
          ? { tone: 'warn' as const, label: t('routines.flow.writesDirectly', 'Writes directly'), icon: 'zap' as const }
          : { tone: 'neutral' as const, label: t('routines.flow.off', 'Off') }
    const inboxChip =
      approval === 'apply_all'
        ? { tone: 'neutral' as const, label: t('routines.flow.nothingWaits', 'Nothing waits') }
        : { tone: 'warn' as const, label: t('routines.flow.waitsForYou', 'Waits for you'), icon: 'inbox' as const }
    return {
      nodes: [
        {
          id: 'outcome-auto',
          type: 'routine',
          position: { x: 690, y: 62 },
          data: {
            stepKey: 'outcome-auto',
            kind: 'outcome',
            lane: 'then',
            tone: 'ok',
            icon: 'check',
            title: t('routines.flow.outcomes.autoFile', 'Auto-file repeat merchants'),
            subtitle:
              approval === 'repeat_merchants'
                ? t(
                    'routines.flow.outcomes.autoFileSubRepeat',
                    'When you already filed the same merchant before, the new one is filed silently.',
                  )
                : approval === 'apply_all'
                  ? t(
                      'routines.flow.outcomes.autoFileSubApplyAll',
                      'Every answer is written right away, with no Inbox step.',
                    )
                  : t(
                      'routines.flow.outcomes.autoFileSubAsk',
                      'Turned off. Every suggested category waits in Inbox.',
                    ),
            footerChip: autoChip,
          },
        },
        {
          id: 'outcome-inbox',
          type: 'routine',
          position: { x: 690, y: 262 },
          data: {
            stepKey: 'outcome-inbox',
            kind: 'outcome',
            lane: 'then',
            tone: 'warn',
            icon: 'inbox',
            title: t('routines.flow.outcomes.sendInbox', 'Send new ones to Inbox'),
            subtitle:
              approval === 'apply_all'
                ? t('routines.flow.outcomes.sendInboxSubApplyAll', 'Nothing waits here. Answers are applied right away.')
                : approval === 'repeat_merchants'
                  ? t(
                      'routines.flow.outcomes.sendInboxSubRepeat',
                      'New or unsure merchants wait as one batch for your decision.',
                    )
                  : t(
                      'routines.flow.outcomes.sendInboxSubAsk',
                      'Every suggested category waits for your decision.',
                    ),
            footerChip: inboxChip,
          },
        },
      ],
      edges: [
        {
          id: 'edge-agent-auto',
          type: 'routine',
          source: input.kind === 'categorize_transactions' ? 'agent-after-rules' : 'agent',
          target: 'outcome-auto',
          sourceHandle: 'out',
          targetHandle: 'in',
          data: { label: t('routines.flow.edgeRepeat', 'repeat'), tone: 'ok' },
        },
        {
          id: 'edge-agent-inbox',
          type: 'routine',
          source: input.kind === 'categorize_transactions' ? 'agent-after-rules' : 'agent',
          target: 'outcome-inbox',
          sourceHandle: 'out',
          targetHandle: 'in',
          data: { label: t('routines.flow.edgeNew', 'new'), tone: 'warn' },
        },
      ],
    }
  }

  return {
    nodes: [
      {
        id: 'outcome-report',
        type: 'routine',
        position: { x: 690, y: 72 },
        data: {
          stepKey: 'outcome-report',
          kind: 'outcome',
          lane: 'then',
          tone: 'ok',
          icon: 'file',
          title: t('routines.flow.outcomes.report', 'Report'),
          subtitle: t(
            'routines.flow.outcomes.reportSub',
            'A report is written for you and kept in run history and notifications.',
          ),
          footerChip: { tone: 'ok', label: t('routines.flow.reportsOnly', 'Reports only'), icon: 'check' },
        },
      },
      {
        id: 'outcome-inbox',
        type: 'routine',
        position: { x: 690, y: 272 },
        data: {
          stepKey: 'outcome-inbox',
          kind: 'outcome',
          lane: 'then',
          tone: 'warn',
          icon: 'inbox',
          title: t('routines.flow.outcomes.proposals', 'Proposals to Inbox'),
          subtitle: t(
            'routines.flow.outcomes.proposalsSub',
            'Any change the agent proposes waits in Inbox for your decision.',
          ),
          footerChip: { tone: 'warn', label: t('routines.flow.waitsForYou', 'Waits for you'), icon: 'inbox' },
        },
      },
    ],
    edges: [
      {
        id: 'edge-agent-report',
        type: 'routine',
        source: 'agent',
        target: 'outcome-report',
        sourceHandle: 'out',
        targetHandle: 'in',
        data: { label: t('routines.flow.edgeReport', 'report'), tone: 'ok' },
      },
      {
        id: 'edge-agent-proposal',
        type: 'routine',
        source: 'agent',
        target: 'outcome-inbox',
        sourceHandle: 'out',
        targetHandle: 'in',
        data: { label: t('routines.flow.edgeProposal', 'proposal'), tone: 'warn' },
      },
    ],
  }
}

export function buildRoutineFlowModel(input: FlowModelInput, t: TFunction, lang: string): RoutineFlowModel {
  const hasRules = input.kind === 'categorize_transactions'
  const agentName = input.agent ? agentLabel(input.agent, t) : t('routines.flow.noAgent', 'No agent')
  const instructions = (input.instructions ?? '').trim()

  const nodes: RoutineFlowNode[] = [
    {
      id: 'trigger',
      type: 'routine',
      position: { x: 0, y: 160 },
      data: {
        stepKey: 'trigger',
        kind: 'trigger',
        lane: 'when',
        tone: 'primary',
        icon: triggerIcon(input.trigger),
        title: triggerTitle(input.trigger, input.schedule, t, lang),
        subtitle: triggerSubtitle(input.trigger, input.schedule, t, lang),
        footerChip: {
          tone: 'primary',
          label: triggerKindLabel(input.trigger, t),
          icon: triggerIcon(input.trigger),
        },
      },
    },
    ...(hasRules
      ? [
          {
            id: 'rules',
            type: 'routine' as const,
            position: { x: 350, y: 38 },
            data: {
              stepKey: 'rules',
              kind: 'rules' as const,
              lane: 'do' as const,
              tone: 'neutral' as const,
              icon: 'filter' as const,
              title: t('routines.flow.rulesFirst', 'Rules first'),
              subtitle: t(
                'routines.flow.rulesFirstSub',
                'Your active rules file what they match before the assistant reads anything.',
              ),
              footer: t('routines.flow.builtIn', 'Built-in'),
            },
          },
        ]
      : []),
    {
      id: hasRules ? 'agent-after-rules' : 'agent',
      type: 'routine',
      position: { x: 350, y: hasRules ? 250 : 165 },
      data: {
        stepKey: hasRules ? 'agent-after-rules' : 'agent',
        kind: 'agent',
        lane: 'do',
        tone: 'neutral',
        icon: 'sparkles',
        title: hasRules
          ? t('routines.flow.categorizeRest', 'Categorize the rest')
          : t('routines.flow.askAgent', { name: agentName, defaultValue: 'Ask {{name}}' }),
        subtitle: hasRules
          ? t('routines.flow.categorizeRestSub', {
              name: agentName,
              defaultValue: '{{name}} reads only what no rule matched.',
            })
          : instructions ||
            t('routines.flow.agentSubEmpty', 'What should it check? Add instructions in the builder.'),
        agent: input.agent,
        footer: agentName,
      },
    },
    ...outcomeNodes(input, t).nodes,
  ]

  const edges: RoutineFlowEdge[] = hasRules
    ? [
        {
          id: 'edge-trigger-rules',
          type: 'routine',
          source: 'trigger',
          target: 'rules',
          sourceHandle: 'out',
          targetHandle: 'in',
          data: { tone: 'primary' },
        },
        {
          id: 'edge-rules-agent',
          type: 'routine',
          source: 'rules',
          target: 'agent-after-rules',
          sourceHandle: 'bottom',
          targetHandle: 'top',
          data: { label: t('routines.flow.edgeUnmatched', 'unmatched'), tone: 'primary' },
        },
        ...outcomeNodes(input, t).edges,
      ]
    : [
        {
          id: 'edge-trigger-agent',
          type: 'routine',
          source: 'trigger',
          target: 'agent',
          sourceHandle: 'out',
          targetHandle: 'in',
          data: { tone: 'primary' },
        },
        ...outcomeNodes(input, t).edges,
      ]

  return { nodes, edges }
}

/** The node the detail and builder maps open on: the trigger. */
export const DEFAULT_FLOW_NODE = 'trigger'
