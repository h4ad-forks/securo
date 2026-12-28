import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { AlertCircle, Bot, Check, Layers, Lock, Pencil, Plus, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Hint } from '@/components/ui/tooltip'
import { agents } from '@/lib/api'
import type { AgentMemoryEntry, AgentMemoryList, MemoryScope } from '@/lib/api'
import { EmptyLine } from '@/components/agents/management/primitives'

export const MEMORY_KEY = 'agent-memory'

function errorText(err: unknown, fallback: string): string {
  const detail = (err as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail
  return typeof detail === 'string' ? detail : fallback
}

function formatDay(iso: string | null, lang: string): string | null {
  if (!iso) return null
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  try {
    return new Intl.DateTimeFormat(lang, { month: 'short', day: 'numeric' }).format(date)
  } catch {
    return date.toLocaleDateString()
  }
}

function MemoryRow({
  agentId,
  entry,
  editable,
  onChanged,
}: {
  agentId: string
  entry: AgentMemoryEntry
  editable: boolean
  onChanged: () => void
}) {
  const { t, i18n } = useTranslation()
  const [draft, setDraft] = useState<string | null>(null)
  const save = useMutation({
    mutationFn: (content: string) => agents.memory.edit(entry.id, { content }),
    onSuccess: () => {
      setDraft(null)
      onChanged()
    },
    onError: (err) => toast.error(errorText(err, t('agents.memory.saveFailed', "Couldn't save that"))),
  })
  const move = useMutation({
    mutationFn: () => agents.memory.edit(entry.id, { agent_only: !entry.agent_only, agent_id: agentId }),
    onSuccess: onChanged,
    onError: (err) => toast.error(errorText(err, t('agents.memory.saveFailed', "Couldn't save that"))),
  })
  const forget = useMutation({
    mutationFn: () => agents.memory.remove(entry.id),
    onSuccess: onChanged,
    onError: (err) => toast.error(errorText(err, t('agents.memory.saveFailed', "Couldn't save that"))),
  })

  if (draft !== null) {
    return (
      <li className="flex items-center gap-2 px-4 py-2">
        <Input
          autoFocus
          value={draft}
          maxLength={300}
          className="h-9 min-w-0 flex-1 text-sm"
          aria-label={t('agents.memory.editLabel', 'Edit entry')}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && draft.trim()) save.mutate(draft.trim())
            if (e.key === 'Escape') setDraft(null)
          }}
        />
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="size-11 sm:size-8"
          aria-label={t('common.save', 'Save')}
          disabled={!draft.trim() || save.isPending}
          onClick={() => save.mutate(draft.trim())}
        >
          <Check className="size-4" />
        </Button>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="size-11 sm:size-8"
          aria-label={t('common.cancel', 'Cancel')}
          onClick={() => setDraft(null)}
        >
          <X className="size-4" />
        </Button>
      </li>
    )
  }

  const date = formatDay(entry.updated_at ?? entry.created_at, i18n.language)
  const source =
    entry.source === 'agent'
      ? t('agents.memory.sourceAgent', 'Learned')
      : t('agents.memory.sourcePerson', 'Added by you')
  const provenance = entry.agent_only
    ? t('agents.memory.agentOnlyMeta', 'this agent only')
    : t('agents.memory.everyAgentMeta', 'every agent')

  return (
    <li className="group flex items-start gap-3 px-4 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="break-words text-[13px] leading-relaxed text-foreground">{entry.content}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11.5px] leading-snug text-muted-foreground">
          <span>
            {source}
            {date ? ` ${date}` : ''}
          </span>
          <span aria-hidden="true">·</span>
          <Hint label={t(entry.agent_only ? 'agents.memory.moveToAll' : 'agents.memory.moveToThis')}>
            <button
              type="button"
              disabled={!editable || move.isPending}
              aria-label={t(entry.agent_only ? 'agents.memory.thisAgent' : 'agents.memory.allAgents')}
              onClick={() => move.mutate()}
              className="inline-flex items-center gap-1 rounded-sm font-medium text-muted-foreground underline-offset-2 transition-colors enabled:hover:text-foreground enabled:hover:underline disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {entry.agent_only ? <Bot aria-hidden="true" className="size-3" /> : <Layers aria-hidden="true" className="size-3" />}
              {provenance}
            </button>
          </Hint>
        </p>
      </div>
      {editable && (
        <div className="flex shrink-0 items-center gap-0.5">
          <Hint label={t('agents.memory.edit', 'Edit')}>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="size-11 text-muted-foreground sm:size-8"
              aria-label={t('agents.memory.edit', 'Edit')}
              onClick={() => setDraft(entry.content)}
            >
              <Pencil className="size-3.5" />
            </Button>
          </Hint>
          <Hint label={t('agents.memory.forget', 'Forget')}>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="size-11 text-muted-foreground hover:bg-rose-500/10 hover:text-rose-700 dark:hover:text-rose-300 sm:size-8"
              aria-label={t('agents.memory.forget', 'Forget')}
              disabled={forget.isPending}
              onClick={() => forget.mutate()}
            >
              <Trash2 className="size-3.5" />
            </Button>
          </Hint>
        </div>
      )}
    </li>
  )
}

function AddMemoryForm({
  agentId,
  data,
  onChanged,
}: {
  agentId: string
  data: AgentMemoryList
  onChanged: () => void
}) {
  const { t } = useTranslation()
  const [text, setTextState] = useState('')
  const [scope, setScopeState] = useState<MemoryScope>('person')
  const [agentOnly, setAgentOnlyState] = useState(false)
  // The draft as it is now, read when a save that started earlier ends.
  const draft = useRef<{ text: string; scope: MemoryScope; agentOnly: boolean }>({
    text: '',
    scope: 'person',
    agentOnly: false,
  })
  const effectiveScope: MemoryScope = scope === 'general' && !data.can_edit_general ? 'person' : scope
  const setText = (value: string) => {
    draft.current.text = value
    setTextState(value)
  }
  const setScope = (value: MemoryScope) => {
    draft.current.scope = value
    setScopeState(value)
  }
  const setAgentOnly = (value: boolean) => {
    draft.current.agentOnly = value
    setAgentOnlyState(value)
  }
  const add = useMutation({
    mutationFn: (sent: { content: string; scope: MemoryScope; agentOnly: boolean }) =>
      agents.memory.add(agentId, sent.scope, sent.content, sent.agentOnly),
    onSuccess: (_entry, sent) => {
      // Clear what was sent, not a draft started meanwhile (its text and its choices stay).
      if (draft.current.text.trim() === sent.content && draft.current.scope === sent.scope) {
        setText('')
        setAgentOnly(false)
      }
      onChanged()
    },
    onError: (err) => toast.error(errorText(err, t('agents.memory.saveFailed', "Couldn't save that"))),
  })

  return (
    <form
      className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-3"
      onSubmit={(e) => {
        e.preventDefault()
        const content = text.trim()
        if (content) add.mutate({ content, scope: effectiveScope, agentOnly })
      }}
    >
      <Input
        value={text}
        maxLength={300}
        className="h-9 min-w-[12rem] flex-1 text-sm"
        placeholder={t('agents.memory.addPlaceholder', 'Add a fact…')}
        aria-label={t('agents.memory.addPlaceholder', 'Add a fact…')}
        onChange={(e) => setText(e.target.value)}
      />
      <Select value={effectiveScope} onValueChange={(value) => setScope(value as MemoryScope)}>
        <SelectTrigger
          size="sm"
          className="h-9 w-[132px] shrink-0 bg-card text-xs"
          aria-label={t('agents.memory.scopeLabel', 'Memory scope')}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="person">{t('agents.memory.scopePerson', 'About you')}</SelectItem>
          <SelectItem value="general" disabled={!data.can_edit_general}>
            {t('agents.memory.scopeGeneral', 'General')}
          </SelectItem>
        </SelectContent>
      </Select>
      <label className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground">
        <input
          type="checkbox"
          checked={agentOnly}
          onChange={(e) => setAgentOnly(e.target.checked)}
          className="size-3.5 accent-primary"
        />
        {t('agents.memory.onlyThisAgent', 'Only this agent')}
      </label>
      <Button
        type="submit"
        size="sm"
        className="h-9 shrink-0 gap-1.5 px-3"
        disabled={!text.trim() || add.isPending}
      >
        <Plus className="size-3.5" />
        {t('agents.memory.add', 'Add')}
      </Button>
    </form>
  )
}

/** What the agent remembers: about you (yours alone) and in general (everyone's). */
export function MemorySection({ agentId, canEditAgent }: { agentId: string; canEditAgent: boolean }) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: [MEMORY_KEY, agentId],
    queryFn: () => agents.memory.list(agentId),
  })
  const refresh = () => qc.invalidateQueries({ queryKey: [MEMORY_KEY, agentId] })
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => agents.update(agentId, { memory_enabled: enabled }),
    onSuccess: () => {
      refresh()
      qc.invalidateQueries({ queryKey: ['agent', agentId] })
    },
    onError: (err) => toast.error(errorText(err, t('agents.memory.saveFailed', "Couldn't save that"))),
  })

  const hasAny = !!data && (data.mine.length > 0 || data.general.length > 0)

  return (
    <div className="space-y-4" data-testid="memory">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-2xl">
          <h3 className="text-[13px] font-semibold tracking-tight">{t('agents.memory.title', 'Memory')}</h3>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            {t(
              'agents.memory.scopeHint',
              'Facts the agent learned or you added. About you is private to you; general notes are shared with every agent unless marked agent-only.',
            )}
          </p>
        </div>
        {data && (
          <div className="flex shrink-0 flex-wrap items-center gap-3">
            <span
              className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] tabular-nums text-muted-foreground"
              data-testid="memory-usage"
            >
              <span data-testid="memory-usage-mine">
                {t('agents.memory.person.title', 'About you')}:{' '}
                {t('agents.memory.usageEntries', '{{used}} of {{max}} entries', {
                  used: data.mine_used,
                  max: data.max_entries,
                  count: data.max_entries,
                })}
              </span>
              <span aria-hidden="true">·</span>
              <span data-testid="memory-usage-general">
                {t('agents.memory.general.title', 'What it knows')}:{' '}
                {t('agents.memory.usageEntries', '{{used}} of {{max}} entries', {
                  used: data.general_used,
                  max: data.max_entries,
                  count: data.max_entries,
                })}
              </span>
            </span>
            <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
              <span id={`memory-toggle-${agentId}`} className="sr-only">
                {t('agents.memory.toggle', 'Remember across conversations')}
              </span>
              <span aria-hidden="true">{t(data.enabled ? 'agents.memory.on' : 'agents.memory.off', data.enabled ? 'On' : 'Off')}</span>
              <Switch
                checked={data.enabled}
                disabled={!canEditAgent || toggle.isPending}
                aria-labelledby={`memory-toggle-${agentId}`}
                onCheckedChange={(v) => toggle.mutate(v)}
              />
            </span>
          </div>
        )}
      </div>

      {isError && !data ? (
        <div className="flex items-center gap-3 rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
          <AlertCircle className="size-4 shrink-0" />
          <span className="flex-1">{t('agents.memory.loadFailed', "Couldn't load the memory")}</span>
          <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => refetch()}>
            {t('agents.memory.retry', 'Try again')}
          </Button>
        </div>
      ) : isLoading || !data ? (
        <div className="text-sm text-muted-foreground">{t('agents.loading', 'Loading…')}</div>
      ) : (
        <div className={data.enabled ? 'space-y-4' : 'space-y-4 opacity-60'}>
          {!data.enabled && (
            <p className="text-xs text-muted-foreground">
              {t('agents.memory.offHint', 'Memory is off: the agent neither reads nor saves it.')}
            </p>
          )}

          {!hasAny ? (
            <EmptyLine>
              {t('agents.memory.emptyAll', 'No memories yet. Facts you add or the agent learns appear here.')}
            </EmptyLine>
          ) : (
            <>
              <section data-testid="memory-person" aria-labelledby="memory-person-title">
                <div className="mb-1.5 flex items-center gap-1.5 px-0.5">
                  <Lock aria-hidden="true" className="size-3.5 text-muted-foreground" />
                  <h4 id="memory-person-title" className="text-[12.5px] font-semibold">
                    {t('agents.memory.person.title', 'About you')}
                  </h4>
                  <span className="text-[11.5px] text-muted-foreground">
                    {t('agents.memory.person.note', 'Private to you')}
                  </span>
                </div>
                {data.mine.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-border px-4 py-3 text-xs text-muted-foreground">
                    {t('agents.memory.person.empty', 'Nothing yet. Tell the agent how you like things done and it will remember.')}
                  </p>
                ) : (
                  <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
                    {data.mine.map((entry) => (
                      <MemoryRow key={entry.id} agentId={agentId} entry={entry} editable onChanged={refresh} />
                    ))}
                  </ul>
                )}
              </section>

              <section data-testid="memory-general" aria-labelledby="memory-general-title">
                <div className="mb-1.5 flex items-center gap-1.5 px-0.5">
                  <Layers aria-hidden="true" className="size-3.5 text-muted-foreground" />
                  <h4 id="memory-general-title" className="text-[12.5px] font-semibold">
                    {t('agents.memory.general.title', 'What it knows')}
                  </h4>
                  <span className="text-[11.5px] text-muted-foreground">
                    {t('agents.memory.general.note', 'General facts')}
                  </span>
                </div>
                {data.general.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-border px-4 py-3 text-xs text-muted-foreground">
                    {t('agents.memory.general.empty', 'Nothing yet. General facts about this workspace go here.')}
                  </p>
                ) : (
                  <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
                    {data.general.map((entry) => (
                      <MemoryRow
                        key={entry.id}
                        agentId={agentId}
                        entry={entry}
                        editable={data.can_edit_general}
                        onChanged={refresh}
                      />
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}

          <AddMemoryForm agentId={agentId} data={data} onChanged={refresh} />
        </div>
      )}
    </div>
  )
}
