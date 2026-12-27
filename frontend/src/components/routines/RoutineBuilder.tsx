import { useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import {
  ArrowLeft,
  Calendar,
  Check,
  Gauge,
  Home,
  Inbox,
  Info,
  Plus,
  Repeat,
  Shield,
  Sparkles,
  Users,
  Zap,
} from 'lucide-react'
import { toast } from 'sonner'
import { agents as agentsApi } from '@/lib/api'
import type { Agent, AgentRoutine, RoutineApproval, RoutineKind, RoutinePayload, RoutineSchedule, RoutineTrigger } from '@/lib/api'
import { agentLabel } from '@/lib/agent-label'
import { extractApiError } from '@/lib/api-errors'
import {
  ROUTINE_EVENTS,
  WEEKDAYS,
  describeTrigger,
  eventHint,
  eventLabel,
  weekdayName,
  type RoutineEvent,
} from '@/lib/routine-schedule'
import { AgentMark } from '@/components/assistant/agent-mark'
import { StatusChip } from '@/components/assistant/status-chip'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tag } from '@/components/agents/management/primitives'
import { RoutineFlow } from '@/components/routines/RoutineFlow'
import { RoutineAssistantPane } from '@/components/routines/RoutineAssistantPane'
import { buildRoutineFlowModel, DEFAULT_FLOW_NODE } from '@/components/routines/flow-model'
import { ROUTINES_KEY } from '@/components/routines/use-routine-actions'
import {
  DEFAULT_SCHEDULE,
  ROUTINE_TEMPLATES,
  TEMPLATE_BY_KEY,
  templateFromKey,
  type RoutineTemplate,
  type RoutineTemplateKey,
  type TemplateIconKey,
} from '@/components/routines/templates'
import { approvalLabel, policySummary } from '@/components/routines/format'
import {
  BrandRow,
  Inspector,
  InspectorCard,
  InspectorPolicy,
  InspectorSection,
  PaneHead,
  PaneScroll,
  RoutinesShell,
} from '@/components/routines/shell'
import { cn } from '@/lib/utils'

const TEMPLATE_ICONS: Record<TemplateIconKey, typeof Zap> = {
  zap: Zap,
  calendar: Calendar,
  repeat: Repeat,
  gauge: Gauge,
  plus: Plus,
}

interface Draft {
  name: string
  instructions: string
  kind: RoutineKind
  agentId: string
  triggerKind: RoutineTrigger['kind']
  event: RoutineEvent
  schedule: RoutineSchedule
  approval: RoutineApproval
}

function scheduleOrDefault(schedule: RoutineSchedule | null | undefined): RoutineSchedule {
  if (!schedule || typeof schedule !== 'object') return DEFAULT_SCHEDULE
  switch (schedule.frequency) {
    case 'hourly':
      return { frequency: 'hourly', every: Math.min(24, Math.max(1, schedule.every || 1)) }
    case 'daily':
      return { frequency: 'daily', time: schedule.time || '08:00' }
    case 'weekly':
      return {
        frequency: 'weekly',
        weekdays: schedule.weekdays?.length ? [...schedule.weekdays].sort() : [0],
        time: schedule.time || '08:00',
      }
    case 'monthly':
      return { frequency: 'monthly', day: Math.min(31, Math.max(1, schedule.day || 1)), time: schedule.time || '09:00' }
    case 'once':
      return { frequency: 'once', at: schedule.at || '' }
    default:
      return DEFAULT_SCHEDULE
  }
}

function defaultAgentId(agents: Agent[], preferred?: string | null): string {
  if (preferred && agents.some((agent) => agent.id === preferred)) return preferred
  return agents.find((agent) => agent.is_default)?.id ?? agents[0]?.id ?? ''
}

function initialDraft(
  routine: AgentRoutine | null,
  template: RoutineTemplate | null,
  agentParam: string | null | undefined,
  agents: Agent[],
  t: ReturnType<typeof useTranslation>['t'],
): Draft {
  if (routine) {
    const trigger = routine.trigger ?? { kind: 'schedule' as const }
    const isCategorize = (routine.kind || 'agent') === 'categorize_transactions'
    return {
      name: routine.name,
      instructions: routine.instructions,
      kind: routine.kind || 'agent',
      agentId: routine.agent_id,
      triggerKind: trigger.kind,
      event: trigger.kind === 'event' ? (trigger.event as RoutineEvent) : 'transactions_arrived',
      schedule: scheduleOrDefault(routine.schedule),
      approval: isCategorize ? routine.approval || 'ask' : 'ask',
    }
  }
  const tpl = template ?? TEMPLATE_BY_KEY.categorize
  const trigger = tpl.trigger
  return {
    name: t(tpl.nameKey, tpl.name),
    instructions: t(tpl.instructionsKey, tpl.instructions),
    kind: tpl.kind,
    agentId: defaultAgentId(agents, agentParam),
    triggerKind: trigger.kind,
    event: trigger.kind === 'event' ? (trigger.event as RoutineEvent) : 'transactions_arrived',
    schedule: scheduleOrDefault(tpl.schedule),
    approval: tpl.kind === 'categorize_transactions' ? tpl.approval : 'ask',
  }
}

function scheduleIsComplete(schedule: RoutineSchedule): boolean {
  switch (schedule.frequency) {
    case 'hourly':
      return schedule.every >= 1 && schedule.every <= 24
    case 'daily':
      return !!schedule.time
    case 'weekly':
      return schedule.weekdays.length > 0 && !!schedule.time
    case 'monthly':
      return schedule.day >= 1 && schedule.day <= 31 && !!schedule.time
    case 'once':
      return !!schedule.at
    default:
      return false
  }
}

function ScheduleFields({
  schedule,
  onChange,
  disabled,
}: {
  schedule: RoutineSchedule
  onChange: (schedule: RoutineSchedule) => void
  disabled?: boolean
}) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  return (
    <div className="mt-2 space-y-2">
      <div className="space-y-1">
        <Label htmlFor="routine-frequency" className="text-[11.5px] text-muted-foreground">
          {t('routines.fields.frequency', 'How often')}
        </Label>
        <Select
          value={schedule.frequency}
          disabled={disabled}
          onValueChange={(value) => {
            const frequency = value as RoutineSchedule['frequency']
            if (frequency === 'hourly') onChange({ frequency: 'hourly', every: 6 })
            else if (frequency === 'daily') onChange({ frequency: 'daily', time: '08:00' })
            else if (frequency === 'weekly') onChange({ frequency: 'weekly', weekdays: [0], time: '08:00' })
            else if (frequency === 'monthly') onChange({ frequency: 'monthly', day: 1, time: '09:00' })
            else onChange({ frequency: 'once', at: '' })
          }}
        >
          <SelectTrigger id="routine-frequency" aria-label={t('routines.fields.frequency', 'How often')} className="h-8 w-full text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(['daily', 'weekly', 'monthly', 'hourly', 'once'] as const).map((frequency) => (
              <SelectItem key={frequency} value={frequency}>
                {t(`routines.frequency.${frequency}`, {
                  hourly: 'Every few hours',
                  daily: 'Every day',
                  weekly: 'Every week',
                  monthly: 'Every month',
                  once: 'Once',
                }[frequency])}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {schedule.frequency === 'hourly' ? (
        <div className="space-y-1">
          <Label htmlFor="routine-every" className="text-[11.5px] text-muted-foreground">
            {t('routines.fields.every', 'Every (hours)')}
          </Label>
          <Input
            id="routine-every"
            type="number"
            min={1}
            max={24}
            value={schedule.every}
            disabled={disabled}
            onChange={(event) =>
              onChange({ ...schedule, every: Math.min(24, Math.max(1, Number(event.target.value) || 1)) })
            }
            className="h-8 text-xs"
          />
        </div>
      ) : null}

      {schedule.frequency === 'weekly' ? (
        <div className="space-y-1">
          <span id="routine-weekdays-label" className="block text-[11.5px] font-medium text-muted-foreground">
            {t('routines.fields.weekdays', 'Weekdays')}
          </span>
          <div className="flex flex-wrap gap-1" role="group" aria-labelledby="routine-weekdays-label">
            {WEEKDAYS.map((day) => {
              const on = schedule.weekdays.includes(day)
              return (
                <button
                  key={day}
                  type="button"
                  aria-pressed={on}
                  disabled={disabled}
                  onClick={() =>
                    onChange({
                      ...schedule,
                      weekdays: on
                        ? schedule.weekdays.filter((value) => value !== day)
                        : [...schedule.weekdays, day].sort((a, b) => a - b),
                    })
                  }
                  className={cn(
                    'h-7 rounded-full border px-2 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50',
                    on
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border text-muted-foreground hover:bg-muted',
                  )}
                >
                  {weekdayName(day, lang)}
                </button>
              )
            })}
          </div>
        </div>
      ) : null}

      {schedule.frequency === 'monthly' ? (
        <div className="space-y-1">
          <Label htmlFor="routine-day" className="text-[11.5px] text-muted-foreground">
            {t('routines.fields.day', 'Day')}
          </Label>
          <Input
            id="routine-day"
            type="number"
            min={1}
            max={31}
            value={schedule.day}
            disabled={disabled}
            onChange={(event) =>
              onChange({ ...schedule, day: Math.min(31, Math.max(1, Number(event.target.value) || 1)) })
            }
            className="h-8 text-xs"
          />
        </div>
      ) : null}

      {schedule.frequency === 'once' ? (
        <div className="space-y-1">
          <Label htmlFor="routine-at" className="text-[11.5px] text-muted-foreground">
            {t('routines.fields.at', 'When')}
          </Label>
          <Input
            id="routine-at"
            type="datetime-local"
            value={schedule.at}
            disabled={disabled}
            onChange={(event) => onChange({ ...schedule, at: event.target.value })}
            className="h-8 text-xs"
          />
        </div>
      ) : null}

      {'time' in schedule ? (
        <div className="space-y-1">
          <Label htmlFor="routine-time" className="text-[11.5px] text-muted-foreground">
            {t('routines.fields.time', 'Time')}
          </Label>
          <Input
            id="routine-time"
            type="time"
            value={schedule.time}
            disabled={disabled}
            onChange={(event) => onChange({ ...schedule, time: event.target.value || schedule.time })}
            className="h-8 text-xs"
          />
        </div>
      ) : null}
    </div>
  )
}

function BuilderRail({
  workspaceName,
  templates,
  selectedTemplate,
  onPickTemplate,
  onOpenAssistant,
  assistantActive,
  selectedAgentName,
  editing,
  routineId,
}: {
  workspaceName: string
  templates: RoutineTemplate[]
  selectedTemplate: RoutineTemplateKey | null
  onPickTemplate: (tpl: RoutineTemplate) => void
  onOpenAssistant: () => void
  assistantActive: boolean
  selectedAgentName: string
  editing: boolean
  routineId?: string
}) {
  const { t } = useTranslation()
  return (
    <aside
      aria-label={t('routines.builderRailAria', 'Routine templates')}
      className="flex max-h-[45dvh] shrink-0 flex-col overflow-y-auto border-b border-border bg-card lg:max-h-none lg:min-h-0 lg:overflow-hidden lg:border-b-0 lg:border-e"
    >
      <BrandRow workspaceName={workspaceName} />
      <div className="px-2 pb-1.5">
        <Link
          to={editing && routineId ? `/routines/${routineId}` : '/routines'}
          className="flex h-8 items-center gap-2 rounded-lg px-2.5 text-[12.5px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          {t('routines.backToRoutines', 'Back to Routines')}
        </Link>
      </div>

      <div className="mt-1 flex min-h-0 flex-1 flex-col">
        <div className="flex h-7 shrink-0 items-center gap-1.5 px-3.5 text-[11.5px] font-medium tracking-[0.01em] text-muted-foreground">
          {t('routines.startFromTemplate', 'Start from a template')}
        </div>
        <div className="mx-3.5 mb-1 h-px shrink-0 bg-border" />
        <div className="flex gap-1.5 overflow-x-auto px-2 pb-2 lg:min-h-0 lg:flex-1 lg:flex-col lg:gap-0.5 lg:overflow-y-auto lg:pb-0">
          {templates.map((tpl) => {
            const Icon = TEMPLATE_ICONS[tpl.icon]
            const selected = selectedTemplate === tpl.key
            return (
              <button
                key={tpl.key}
                type="button"
                aria-pressed={selected}
                onClick={() => onPickTemplate(tpl)}
                className={cn(
                  'flex min-w-[210px] shrink-0 items-start gap-2.5 rounded-[10px] border px-2.5 py-2 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:w-full lg:min-w-0',
                  selected
                    ? 'border-border bg-muted/80 text-foreground'
                    : 'border-transparent text-muted-foreground hover:bg-muted/50 hover:text-foreground',
                )}
              >
                <span
                  className={cn(
                    'grid size-6 shrink-0 place-items-center rounded-[7px] border',
                    selected && tpl.key === 'categorize'
                      ? 'border-transparent bg-accent text-primary'
                      : 'border-border bg-muted text-muted-foreground',
                  )}
                >
                  <Icon className="size-3.5" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[12.5px] font-medium leading-snug">
                    {t(tpl.nameKey, tpl.name)}
                  </span>
                  <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">
                    {t(tpl.subKey, tpl.sub)}
                  </span>
                </span>
              </button>
            )
          })}
        </div>
        {editing ? (
          <p className="px-3.5 pb-1 pt-1 text-[11.5px] leading-relaxed text-muted-foreground">
            {t(
              'routines.editTemplateHint',
              'Picking a template replaces the draft below. Change any step, trigger or policy in the inspector.',
            )}
          </p>
        ) : null}
      </div>

      <div className="mt-2 border-t border-border px-2 py-2.5">
        <button
          type="button"
          onClick={onOpenAssistant}
          aria-pressed={assistantActive}
          className={cn(
            'flex w-full items-start gap-2.5 rounded-[10px] border px-2.5 py-2 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            assistantActive
              ? 'border-primary/60 bg-accent/50 text-foreground'
              : 'border-border bg-background hover:bg-muted/60',
          )}
        >
          <span className="grid size-6 shrink-0 place-items-center rounded-[7px] bg-accent text-primary">
            <Sparkles className="size-3.5" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[12.5px] font-medium leading-snug text-foreground">
              {t('routines.describeToAssistant', 'Describe it to the assistant')}
            </span>
            <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">
              {t('routines.describeToAssistantSub', 'Tell {{name}} what to do', { name: selectedAgentName })}
            </span>
          </span>
        </button>
        <p className="mt-1.5 px-1 text-[11.5px] leading-relaxed text-muted-foreground">
          {t('routines.assistantHint', 'You can edit everything before it runs. The assistant proposes a routine that waits in Inbox.')}
        </p>
      </div>

      <div className="flex shrink-0 flex-col gap-0.5 border-t border-border px-2 pb-2 pt-1.5">
        <Link
          to="/agents"
          className="flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-[12.5px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <Users className="size-3.5" aria-hidden="true" />
          {t('routines.links.agents', 'Agents')}
        </Link>
        <Link
          to="/assistant"
          className="flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-[12.5px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <Sparkles className="size-3.5" aria-hidden="true" />
          {t('nav.assistant', 'Assistant')}
        </Link>
        <Link
          to="/"
          className="flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-[12.5px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <Home className="size-3.5" aria-hidden="true" />
          {t('routines.links.backToSecuro', 'Back to Securo')}
        </Link>
      </div>
    </aside>
  )
}

export function RoutineBuilder({
  workspaceName,
  agents,
  routine,
  templateParam,
  agentParam,
  tz,
  canWrite,
}: {
  workspaceName: string
  agents: Agent[]
  routine: AgentRoutine | null
  templateParam?: string | null
  agentParam?: string | null
  tz?: string
  canWrite: boolean
}) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  const navigate = useNavigate()
  const qc = useQueryClient()
  const passedTemplate = templateFromKey(templateParam)
  const [draft, setDraft] = useState<Draft>(() =>
    initialDraft(routine, passedTemplate, agentParam, agents, t),
  )
  const [selectedTemplate, setSelectedTemplate] = useState<RoutineTemplateKey | null>(() => {
    if (routine) return (routine.kind || 'agent') === 'categorize_transactions' ? 'categorize' : 'custom'
    return (passedTemplate ?? TEMPLATE_BY_KEY.categorize).key
  })
  const [selectedNode, setSelectedNode] = useState<string>(DEFAULT_FLOW_NODE)
  const [assistantOpen, setAssistantOpen] = useState(false)
  const [assistantConversationId, setAssistantConversationId] = useState<string | null>(null)
  const editing = !!routine
  const tzLabel = tz ?? 'UTC'

  const selectedAgent = agents.find((agent) => agent.id === draft.agentId) ?? null
  const selectedAgentName = selectedAgent
    ? agentLabel(selectedAgent, t)
    : t('routines.unknownAgent', 'Agent')
  const categories = draft.kind === 'categorize_transactions'
  const effectiveApproval: RoutineApproval = categories ? draft.approval : 'ask'

  const triggerForPreview: RoutineTrigger =
    draft.triggerKind === 'event'
      ? { kind: 'event', event: draft.event }
      : draft.triggerKind === 'schedule'
        ? { kind: 'schedule' }
        : { kind: 'manual' }
  const scheduleForPayload = draft.triggerKind === 'schedule' ? draft.schedule : null

  const model = buildRoutineFlowModel(
    {
      kind: draft.kind,
      trigger: triggerForPreview,
      schedule: scheduleForPayload,
      approval: effectiveApproval,
      agent: selectedAgent,
      instructions: draft.instructions,
      active: true,
    },
    t,
    lang,
  )
  const effectiveNode = model.nodes.some((node) => node.id === selectedNode) ? selectedNode : DEFAULT_FLOW_NODE
  const selectedNodeData = model.nodes.find((node) => node.id === effectiveNode)?.data

  const triggerValid =
    draft.triggerKind !== 'event' ||
    (ROUTINE_EVENTS as readonly string[]).includes(draft.event)
  const scheduleValid = draft.triggerKind !== 'schedule' || scheduleIsComplete(draft.schedule)
  const agentValid = !!draft.agentId && (!!selectedAgent || routine?.agent_id === draft.agentId)
  const complete =
    !!draft.name.trim() &&
    !!draft.instructions.trim() &&
    agentValid &&
    triggerValid &&
    scheduleValid &&
    canWrite

  const payload = (): RoutinePayload => ({
    name: draft.name.trim(),
    instructions: draft.instructions.trim(),
    kind: draft.kind,
    trigger: triggerForPreview,
    approval: effectiveApproval,
    schedule: scheduleForPayload,
    notify: routine?.notify ?? 'new',
  })

  const save = useMutation({
    mutationFn: () => {
      const body = payload()
      return routine ? agentsApi.routines.update(routine.id, body) : agentsApi.routines.create(draft.agentId, body)
    },
    onSuccess: (saved) => {
      toast.success(
        editing ? t('routines.savedToast', 'Changes saved') : t('routines.createdToast', 'Routine created'),
      )
      void qc.invalidateQueries({ queryKey: [ROUTINES_KEY] })
      void qc.invalidateQueries({ queryKey: ['inbox'] })
      navigate(`/routines/${saved.id}`)
    },
    onError: (err) =>
      toast.error(extractApiError(err, t('routines.saveFailed', "Couldn't save the routine"))),
  })

  const pickTemplate = (tpl: RoutineTemplate) => {
    setSelectedTemplate(tpl.key)
    setSelectedNode(DEFAULT_FLOW_NODE)
    setAssistantOpen(false)
    setDraft((current) => {
      const trigger = tpl.trigger
      return {
        name: t(tpl.nameKey, tpl.name),
        instructions: t(tpl.instructionsKey, tpl.instructions),
        kind: tpl.kind,
        agentId: current.agentId || defaultAgentId(agents, agentParam),
        triggerKind: trigger.kind,
        event: trigger.kind === 'event' ? (trigger.event as RoutineEvent) : current.event,
        schedule: scheduleOrDefault(tpl.schedule),
        approval: tpl.kind === 'categorize_transactions' ? tpl.approval : 'ask',
      }
    })
  }

  const flowHint = t('routines.builder.livePreview', 'Live preview')
  const legendHint = t('routines.builder.nodeHint', 'Select a node to edit its settings')

  const capItems = [
    {
      tone: 'primary' as const,
      icon:
        draft.triggerKind === 'event' ? (
          <Zap className="size-3.5" aria-hidden="true" />
        ) : draft.triggerKind === 'manual' ? (
          <Sparkles className="size-3.5" aria-hidden="true" />
        ) : (
          <Calendar className="size-3.5" aria-hidden="true" />
        ),
      title: describeTrigger(triggerForPreview, scheduleForPayload, t, lang),
      sub:
        draft.triggerKind === 'event'
          ? eventHint(draft.event, t, tzLabel)
          : draft.triggerKind === 'manual'
            ? t('routines.cap.manualSub', 'Runs when you press Run now.')
            : t('routines.cap.scheduleSub', 'Times are in the workspace timezone ({{tz}}).', { tz: tzLabel }),
    },
    {
      tone: categories ? 'ok' as const : 'neutral' as const,
      icon: categories ? (
        <Check className="size-3.5" aria-hidden="true" />
      ) : (
        <Shield className="size-3.5" aria-hidden="true" />
      ),
      title: categories
        ? approvalLabel(effectiveApproval, t)
        : t('routines.cap.rulesFirst', 'Reports and proposals only'),
      sub: categories
        ? policySummary({ kind: 'categorize_transactions', approval: effectiveApproval }, t)
        : t('routines.cap.reportsOnlySub', 'Every change waits in Inbox before it happens.'),
    },
    {
      tone: 'warn' as const,
      icon: <Inbox className="size-3.5" aria-hidden="true" />,
      title: categories
        ? t('routines.cap.sendsInbox', 'Sends new ones to Inbox')
        : t('routines.cap.proposalsInbox', 'Proposals wait in Inbox'),
      sub: categories
        ? effectiveApproval === 'apply_all'
          ? t('routines.cap.applyAllSub', 'No Inbox step. Applies every answer.')
          : t('routines.cap.sendsInboxSub', 'New or unsure merchants wait for you.')
        : t('routines.cap.proposalsInboxSub', 'Nothing changes until you decide.'),
    },
  ]

  return (
    <RoutinesShell
      variant="builder"
      rail={
        <BuilderRail
          workspaceName={workspaceName}
          templates={ROUTINE_TEMPLATES}
          selectedTemplate={selectedTemplate}
          onPickTemplate={pickTemplate}
          onOpenAssistant={() => setAssistantOpen(true)}
          assistantActive={assistantOpen}
          selectedAgentName={selectedAgentName}
          editing={editing}
          routineId={routine?.id}
        />
      }
      center={
        <>
      <PaneHead
        crumbs={[
          { label: t('routines.title', 'Routines'), to: '/routines' },
          { label: editing ? t('routines.editTitle', 'Edit routine') : t('routines.newTitle', 'New routine') },
        ]}
        actions={
          <>
            <Button variant="ghost" size="sm" className="h-8 px-3 text-xs" asChild>
              <Link to={editing && routine ? `/routines/${routine.id}` : '/routines'}>
                {t('common.cancel', 'Cancel')}
              </Link>
            </Button>
            {!assistantOpen ? (
              <Button
                size="sm"
                className="h-8 px-3 text-xs"
                disabled={!complete || save.isPending}
                onClick={() => save.mutate()}
              >
                {editing
                  ? t('routines.saveChanges', 'Save changes')
                  : t('routines.createRoutine', 'Create routine')}
              </Button>
            ) : null}
          </>
        }
      />
      <PaneScroll innerClassName="max-w-[1040px]">
        <div className="min-w-0">
          <h1 className="text-[24px] font-semibold leading-[1.15] tracking-[-0.03em] text-foreground">
            {editing ? t('routines.editTitle', 'Edit routine') : t('routines.newTitle', 'New routine')}
          </h1>
          <p className="mt-1 max-w-[600px] text-[13px] leading-relaxed text-muted-foreground">
            {assistantOpen
              ? t(
                  'routines.builder.assistantSubtitle',
                  'Describe what you want. The assistant drafts the routine and you review it before anything is created.',
                )
              : editing
                ? t('routines.builder.editSubtitle', 'Update how this routine runs. Changes take effect when you save.')
                : t('routines.builder.subtitle', 'Set up how this routine runs. You can change it any time.')}
          </p>
        </div>

        <RoutineFlow
          model={model}
          selectedId={effectiveNode}
          onSelect={(id) => {
            if (id) setSelectedNode(id)
          }}
          hint={flowHint}
          headerRight={<StatusChip tone="neutral" dot={false}>{t('routines.builder.draft', 'Draft')}</StatusChip>}
          legendHint={legendHint}
          heightClass="h-[460px]"
          testId="routine-builder-flow"
        />

        <div
          className="grid gap-0 border-y border-border py-3 sm:grid-cols-3"
          aria-label={t('routines.cap.aria', 'What this routine does')}
        >
          {capItems.map((item, index) => (
            <div
              key={index}
              className={cn(
                'flex min-w-0 items-start gap-2.5 px-3.5 first:ps-0 last:pe-0',
                index > 0 && 'border-s border-border',
                index > 0 && 'max-sm:border-s-0 max-sm:border-t max-sm:ps-0 max-sm:pt-3',
              )}
            >
              <span
                className={cn(
                  'grid size-6 shrink-0 place-items-center rounded-[7px] border',
                  item.tone === 'primary'
                    ? 'border-transparent bg-accent text-primary'
                    : item.tone === 'ok'
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : item.tone === 'warn'
                        ? 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                        : 'border-border bg-muted text-muted-foreground',
                )}
              >
                {item.icon}
              </span>
              <div className="min-w-0">
                <div className="text-[12.5px] font-medium leading-snug text-foreground">{item.title}</div>
                <div className="mt-0.5 text-[11.5px] leading-relaxed text-muted-foreground">{item.sub}</div>
              </div>
            </div>
          ))}
        </div>

        <p className="flex items-center gap-2 text-[12px] leading-relaxed text-muted-foreground">
          <Info className="size-3.5 shrink-0" aria-hidden="true" />
          <span>
            {editing
              ? t('routines.builder.draftNoteEdit', 'Changes take effect when you save.')
              : t('routines.builder.draftNote', 'This draft does nothing until you create it.')}
            {!complete ? (
              <span className="ms-1 text-amber-700 dark:text-amber-300">
                {t('routines.builder.incompleteHint', 'Add a name, instructions and a valid trigger to save.')}
              </span>
            ) : null}
          </span>
        </p>
      </PaneScroll>
        </>
      }
      inspector={assistantOpen ? (
        <RoutineAssistantPane
          agent={selectedAgent}
          agents={agents}
          conversationId={assistantConversationId}
          onConversationId={setAssistantConversationId}
          onClose={() => setAssistantOpen(false)}
        />
      ) : (
      <Inspector label={t('routines.builder.inspectorAria', 'Step settings')} testId="routine-builder-inspector">
        <div className="px-1 pb-3">
          <div className="text-[10.5px] font-medium uppercase tracking-[0.06em] text-muted-foreground">
            {t('routines.selectedStep', 'Selected step')}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <h2 className="text-[14px] font-semibold leading-snug text-foreground">
              {selectedNodeData?.title ?? t('routines.flow.trigger', 'Trigger')}
            </h2>
            <StatusChip tone="primary" dot={false}>
              {t(`routines.lane.${selectedNodeData?.lane ?? 'when'}`, 'When')}
            </StatusChip>
          </div>
          {selectedNodeData?.subtitle ? (
            <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">{selectedNodeData.subtitle}</p>
          ) : null}
        </div>

        <InspectorCard>
          <InspectorSection label={t('routines.fields.whenShouldItRun', 'When should it run?')}>
            <div className="space-y-1.5" role="radiogroup" aria-label={t('routines.fields.whenShouldItRun', 'When should it run?')}>
              <div
                className={cn(
                  'rounded-[10px] border bg-background transition-colors',
                  draft.triggerKind === 'event' ? 'border-primary/60 bg-accent/50' : 'border-border',
                )}
              >
                <label htmlFor="trigger-kind-event" className="flex cursor-pointer items-start gap-2.5 p-2.5">
                  <input
                    id="trigger-kind-event"
                    type="radio"
                    name="routine-trigger"
                    value="event"
                    checked={draft.triggerKind === 'event'}
                    disabled={!canWrite}
                    onChange={() => setDraft((current) => ({ ...current, triggerKind: 'event' }))}
                    className="mt-0.5 size-3.5 shrink-0 accent-[var(--primary)]"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[12.5px] font-medium leading-snug text-foreground">
                      {t('routines.triggerKinds.event', 'When something happens')}
                    </span>
                    <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">
                      {t('routines.triggerKinds.eventSub', 'When transactions arrive or a workspace event changes.')}
                    </span>
                  </span>
                </label>
                {draft.triggerKind === 'event' ? (
                  <div className="px-2.5 pb-2.5 ps-[31px]">
                    <Select
                      value={draft.event}
                      disabled={!canWrite}
                      onValueChange={(value) => setDraft((current) => ({ ...current, event: value as RoutineEvent }))}
                    >
                      <SelectTrigger aria-label={t('routines.fields.event', 'Event')} className="h-8 w-full text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {ROUTINE_EVENTS.map((event) => (
                          <SelectItem key={event} value={event}>
                            {eventLabel(event, t)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
                      {eventHint(draft.event, t, tzLabel)}
                    </p>
                  </div>
                ) : null}
              </div>

              <div
                className={cn(
                  'rounded-[10px] border bg-background transition-colors',
                  draft.triggerKind === 'schedule' ? 'border-primary/60 bg-accent/50' : 'border-border',
                )}
              >
                <label htmlFor="trigger-kind-schedule" className="flex cursor-pointer items-start gap-2.5 p-2.5">
                  <input
                    id="trigger-kind-schedule"
                    type="radio"
                    name="routine-trigger"
                    value="schedule"
                    checked={draft.triggerKind === 'schedule'}
                    disabled={!canWrite}
                    onChange={() => setDraft((current) => ({ ...current, triggerKind: 'schedule' }))}
                    className="mt-0.5 size-3.5 shrink-0 accent-[var(--primary)]"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[12.5px] font-medium leading-snug text-foreground">
                      {t('routines.triggerKinds.schedule', 'Schedule')}
                    </span>
                    <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">
                      {t('routines.triggerKinds.scheduleSub', 'Daily, weekly, monthly or once.')}
                    </span>
                  </span>
                </label>
                {draft.triggerKind === 'schedule' ? (
                  <div className="px-2.5 pb-2.5 ps-[31px]">
                    <ScheduleFields
                      schedule={draft.schedule}
                      disabled={!canWrite}
                      onChange={(schedule) => setDraft((current) => ({ ...current, schedule }))}
                    />
                    <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
                      {t('routines.timezoneHint', "Times are in the workspace's timezone ({{tz}}).", { tz: tzLabel })}
                    </p>
                  </div>
                ) : null}
              </div>

              <div
                className={cn(
                  'rounded-[10px] border bg-background transition-colors',
                  draft.triggerKind === 'manual' ? 'border-primary/60 bg-accent/50' : 'border-border',
                )}
              >
                <label htmlFor="trigger-kind-manual" className="flex cursor-pointer items-start gap-2.5 p-2.5">
                  <input
                    id="trigger-kind-manual"
                    type="radio"
                    name="routine-trigger"
                    value="manual"
                    checked={draft.triggerKind === 'manual'}
                    disabled={!canWrite}
                    onChange={() => setDraft((current) => ({ ...current, triggerKind: 'manual' }))}
                    className="mt-0.5 size-3.5 shrink-0 accent-[var(--primary)]"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[12.5px] font-medium leading-snug text-foreground">
                      {t('routines.triggerKinds.manual', 'Manual only')}
                    </span>
                    <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">
                      {t('routines.triggerKinds.manualSub', 'You start it yourself when you want.')}
                    </span>
                  </span>
                </label>
              </div>
            </div>
          </InspectorSection>

          <InspectorSection label={t('routines.fields.approval', 'Approval')}>
            {categories ? (
              <div className="space-y-1.5" role="radiogroup" aria-label={t('routines.fields.approval', 'Approval')}>
                {(
                  [
                    {
                      value: 'ask',
                      title: t('routines.approval.ask', 'Ask me first'),
                      sub: t('routines.approval.askSub', 'Every category waits in Inbox.'),
                    },
                    {
                      value: 'repeat_merchants',
                      title: t('routines.approval.repeat', 'File repeat merchants automatically'),
                      sub: t(
                        'routines.approval.repeatSub',
                        'Same merchant you already filed before. New or unsure merchants wait in Inbox.',
                      ),
                      tag: <Tag tone="primary">{t('routines.recommended', 'Recommended')}</Tag>,
                    },
                    {
                      value: 'apply_all',
                      title: t('routines.approval.applyAll', 'Apply every answer'),
                      sub: t('routines.approval.applyAllSub', 'Every answer writes right away, with no Inbox step.'),
                      tag: <Tag tone="warn">{t('routines.notRecommended', 'Not recommended')}</Tag>,
                    },
                  ] as { value: RoutineApproval; title: string; sub: string; tag?: ReactNode }[]
                ).map((option) => {
                  const selected = draft.approval === option.value
                  return (
                    <label
                      key={option.value}
                      htmlFor={`approval-${option.value}`}
                      className={cn(
                        'flex cursor-pointer items-start gap-2.5 rounded-[10px] border p-2.5 transition-colors',
                        selected ? 'border-primary/60 bg-accent/50' : 'border-border bg-background hover:bg-muted/40',
                      )}
                    >
                      <input
                        id={`approval-${option.value}`}
                        type="radio"
                        name="routine-approval"
                        value={option.value}
                        checked={selected}
                        disabled={!canWrite}
                        onChange={() => setDraft((current) => ({ ...current, approval: option.value }))}
                        className="mt-0.5 size-3.5 shrink-0 accent-[var(--primary)]"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[12.5px] font-medium leading-snug text-foreground">{option.title}</span>
                          {option.tag}
                        </span>
                        <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">{option.sub}</span>
                      </span>
                    </label>
                  )
                })}
              </div>
            ) : (
              <div className="rounded-[10px] border border-border bg-background p-2.5">
                <div className="flex items-start gap-2">
                  <Shield className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <div>
                    <div className="text-[12.5px] font-medium leading-snug text-foreground">
                      {t('routines.approval.ask', 'Ask me first')}
                    </div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                      {t(
                        'routines.approval.agentNote',
                        'Proposals wait in Inbox. Agent routines never change your data on their own.',
                      )}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </InspectorSection>

          <InspectorSection label={t('routines.fields.name', 'Name')}>
            <Label htmlFor="routine-name" className="sr-only">
              {t('routines.fields.name', 'Name')}
            </Label>
            <Input
              id="routine-name"
              value={draft.name}
              maxLength={120}
              disabled={!canWrite}
              onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))}
              placeholder={t('routines.fields.namePlaceholder', 'e.g. Weekly subscription audit')}
              className="h-9 text-sm"
            />
            <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
              {t('routines.fields.nameHint', 'Shown in Routines and on every run report.')}
            </p>
          </InspectorSection>

          <InspectorSection label={t('routines.fields.instructions', 'Instructions')}>
            <Label htmlFor="routine-instructions" className="sr-only">
              {t('routines.fields.instructions', 'Instructions')}
            </Label>
            <textarea
              id="routine-instructions"
              rows={4}
              maxLength={4000}
              value={draft.instructions}
              disabled={!canWrite}
              onChange={(event) => setDraft((current) => ({ ...current, instructions: event.target.value }))}
              placeholder={t('routines.fields.instructionsPlaceholder', 'Say what it should check, and when it is worth telling you.')}
              className="w-full min-h-[88px] resize-y rounded-md border border-input bg-card px-3 py-2 text-sm leading-relaxed shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[2px] focus-visible:ring-ring/30 disabled:opacity-50"
            />
          </InspectorSection>

          <InspectorSection label={t('routines.fields.agent', 'Agent')}>
            {agents.length > 0 ? (
              <>
                <Select
                  value={draft.agentId}
                  disabled={editing || !canWrite}
                  onValueChange={(value) => {
                    setDraft((current) => ({ ...current, agentId: value }))
                    setAssistantConversationId(null)
                  }}
                >
                  <SelectTrigger aria-label={t('routines.fields.agent', 'Agent')} className="h-9 w-full text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {agents.map((agent) => (
                      <SelectItem key={agent.id} value={agent.id}>
                        {agentLabel(agent, t)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {selectedAgent ? (
                  <div className="mt-2 flex items-center gap-2 px-0.5">
                    <AgentMark agent={selectedAgent} size="sm" />
                    <div className="min-w-0">
                      <div className="truncate text-[12.5px] font-medium text-foreground">
                        {selectedAgentName}
                      </div>
                      <div className="truncate text-[11px] text-muted-foreground">
                        {selectedAgent.model || selectedAgent.provider || t('routines.agentDefaultSub', 'Workspace agent')}
                      </div>
                    </div>
                  </div>
                ) : null}
                {editing ? (
                  <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
                    {t('routines.fields.agentLocked', 'The agent cannot be changed after creation.')}
                  </p>
                ) : null}
              </>
            ) : (
              <div className="rounded-[10px] border border-dashed border-border px-3 py-2.5 text-[12px] leading-relaxed text-muted-foreground">
                {t('routines.noAgents', 'No agents yet. Create one to run routines.')}{' '}
                <Link to="/agents" className="font-medium text-primary hover:underline">
                  {t('routines.links.agents', 'Agents')}
                </Link>
              </div>
            )}
          </InspectorSection>
        </InspectorCard>

        <p className="flex items-start gap-2 px-1.5 pt-2.5 text-[11.5px] leading-relaxed text-muted-foreground">
          {categories ? (
            <Shield className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          )}
          <span>
            {categories
              ? t('routines.builder.rulesNote', 'Rules always run first. The assistant only sees what no rule matched.')
              : t(
                  'routines.builder.agentNote',
                  'Runs while nobody is watching. Reports arrive as notifications and threads; proposals wait in Inbox.',
                )}
          </span>
        </p>
        <InspectorPolicy>
          {t('routines.builder.timezoneNote', 'Times are in the workspace timezone ({{tz}}).', { tz: tzLabel })}
        </InspectorPolicy>
      </Inspector>
      )}
    />
  )
}
