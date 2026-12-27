import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ArrowUpRight, ChevronDown, Loader2, Plug, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Hint } from '@/components/ui/tooltip'
import { agents } from '@/lib/api'
import type { Agent, LlmConnection } from '@/lib/api'
import { extractApiError } from '@/lib/api-errors'
import { ConfirmDialog, DangerButton, SettingGroup, SettingRow, StatusChip, StudioPanelHead } from './primitives'
import { AGENT_COLORS } from './constants'

const MAX_PROMPT_HINT = 8000

export function ProfilePanel({
  agent,
  connections,
  canWrite,
}: {
  agent: Agent
  connections: LlmConnection[] | undefined
  canWrite: boolean
}) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [name, setName] = useState(agent.name)
  const [description, setDescription] = useState(agent.description ?? '')
  const [systemPrompt, setSystemPrompt] = useState(agent.system_prompt ?? '')
  const [color, setColor] = useState(agent.color || AGENT_COLORS[0].value)
  const [connectionId, setConnectionId] = useState(agent.connection_id ?? '')
  const [model, setModel] = useState(agent.model ?? '')
  const [temperature, setTemperature] = useState(String(agent.temperature ?? 0.4))
  const [autoContext, setAutoContext] = useState(agent.auto_context ?? true)
  const [isDefault, setIsDefault] = useState(agent.is_default ?? false)
  const [memoryEnabled, setMemoryEnabled] = useState(agent.memory_enabled ?? true)
  const [deleteOpen, setDeleteOpen] = useState(false)

  // Re-seed when the page switches to another agent.
  useEffect(() => {
    setName(agent.name)
    setDescription(agent.description ?? '')
    setSystemPrompt(agent.system_prompt ?? '')
    setColor(agent.color || AGENT_COLORS[0].value)
    setConnectionId(agent.connection_id ?? '')
    setModel(agent.model ?? '')
    setTemperature(String(agent.temperature ?? 0.4))
    setAutoContext(agent.auto_context ?? true)
    setIsDefault(agent.is_default ?? false)
    setMemoryEnabled(agent.memory_enabled ?? true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agent.id])

  const selectedConnection = connections?.find((c) => c.id === connectionId)
  const noConnections = connections !== undefined && connections.length === 0

  const saveMut = useMutation({
    mutationFn: (payload: Partial<Agent> & { name: string }) => agents.update(agent.id, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['agents'] })
      qc.invalidateQueries({ queryKey: ['agent', agent.id] })
      qc.invalidateQueries({ queryKey: ['agents-default'] })
      toast.success(t('agents.form.updated', 'Agent updated'))
    },
    onError: (err: unknown) => {
      toast.error(extractApiError(err, t('agents.form.saveFailed', 'Save failed')))
    },
  })

  const removeMut = useMutation({
    mutationFn: () => agents.remove(agent.id),
    onSuccess: () => {
      setDeleteOpen(false)
      qc.invalidateQueries({ queryKey: ['agents'] })
      qc.invalidateQueries({ queryKey: ['agents-default'] })
      toast.success(t('agents.detail.deleted', 'Agent removed'))
      navigate('/agents')
    },
    onError: (err: unknown) => {
      toast.error(extractApiError(err, t('agents.detail.deleteFailed', 'Could not delete the agent')))
    },
  })

  const submit = () => {
    if (!canWrite) return
    const trimmedName = name.trim()
    if (!trimmedName) {
      toast.error(t('agents.form.nameRequired', 'Name is required'))
      return
    }
    if (!connectionId) {
      toast.error(t('agents.form.connectionRequired', 'Pick an AI provider: agents need one to talk to a model.'))
      return
    }
    const temp = Number(temperature)
    if (temperature.trim() === '' || Number.isNaN(temp) || temp < 0 || temp > 2) {
      toast.error(t('agents.studio.temperatureInvalid', 'Temperature must be a number between 0 and 2.'))
      return
    }
    saveMut.mutate({
      name: trimmedName,
      description: description.trim() || null,
      system_prompt: systemPrompt,
      color,
      connection_id: connectionId,
      model: model.trim() || null,
      temperature: temp,
      auto_context: autoContext,
      is_default: isDefault,
      memory_enabled: memoryEnabled,
    })
  }

  const selectedColorLabel =
    AGENT_COLORS.find((c) => c.value.toLowerCase() === color.toLowerCase())
      ? t(
          `agents.studio.colors.${AGENT_COLORS.find((c) => c.value.toLowerCase() === color.toLowerCase())!.id}`,
          AGENT_COLORS.find((c) => c.value.toLowerCase() === color.toLowerCase())!.label,
        )
      : color

  const providerHint = selectedConnection
    ? t(
        'agents.studio.providerHint',
        'Uses the {{name}} provider connection. The API key stays on the server.',
        { name: selectedConnection.name },
      )
    : t(
        'agents.studio.providerHintNone',
        'Pick an AI provider for this agent. Keys stay on the server.',
      )

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
      noValidate
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <StudioPanelHead
          title={t('agents.studio.profile.title', 'Profile')}
          description={t('agents.studio.profile.subtitle', 'How this agent presents itself, thinks and responds.')}
        />
        {!canWrite && (
          <div className="flex items-center gap-2 pt-1.5">
            <StatusChip tone="neutral" dot={false}>
              {t('agents.studio.readOnly', 'Read only')}
            </StatusChip>
            <span className="text-xs text-muted-foreground">
              {t('agents.studio.readOnlyHint', 'You can see this agent but not change it.')}
            </span>
          </div>
        )}
      </div>

      <SettingGroup title={t('agents.studio.identity', 'Identity')} id="identity-title">
        <SettingRow
          variant="field"
          label={t('agents.studio.color', 'Colour')}
        >
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <div
              role="group"
              aria-label={t('agents.studio.color', 'Colour')}
              className="flex items-center gap-2"
            >
              {AGENT_COLORS.map((swatch) => {
                const label = t(`agents.studio.colors.${swatch.id}`, swatch.label)
                const active = color.toLowerCase() === swatch.value.toLowerCase()
                return (
                  <Hint key={swatch.id} label={label}>
                    <button
                      type="button"
                      aria-label={label}
                      aria-pressed={active}
                      disabled={!canWrite}
                      onClick={() => setColor(swatch.value)}
                      className="inline-grid size-11 place-items-center rounded-full disabled:cursor-not-allowed sm:size-6"
                    >
                      <span
                        aria-hidden="true"
                        className="block size-5 rounded-full transition-transform enabled:hover:scale-110"
                        style={{
                          backgroundColor: swatch.value,
                          boxShadow: active
                            ? '0 0 0 2px var(--card), 0 0 0 3.5px var(--primary)'
                            : 'inset 0 0 0 1px rgba(255,255,255,0.18)',
                        }}
                      />
                    </button>
                  </Hint>
                )
              })}
            </div>
            <span className="text-xs text-muted-foreground">{selectedColorLabel}</span>
          </div>
        </SettingRow>
        <SettingRow variant="field" label={t('agents.form.name', 'Name')} htmlFor="agent-name">
          <Input
            id="agent-name"
            value={name}
            maxLength={120}
            readOnly={!canWrite}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('agents.form.namePlaceholder', 'e.g. Brazilian Tax Advisor')}
          />
        </SettingRow>
        <SettingRow variant="field" label={t('agents.form.description', 'Description')} htmlFor="agent-desc">
          <Input
            id="agent-desc"
            value={description}
            readOnly={!canWrite}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t('agents.form.descriptionPlaceholder', 'What is this agent for?')}
          />
        </SettingRow>
      </SettingGroup>

      <SettingGroup title={t('agents.studio.instructions', 'Instructions')} id="instructions-title">
        <div className="px-4 py-3">
          <textarea
            id="agent-prompt"
            rows={4}
            value={systemPrompt}
            aria-label={t('agents.studio.instructionsLabel', 'Instructions')}
            readOnly={!canWrite}
            spellCheck={false}
            onChange={(e) => setSystemPrompt(e.target.value)}
            placeholder={t('agents.form.systemPromptPlaceholder', 'You are a helpful financial assistant. Always cite sources...')}
            className="block min-h-[100px] w-full resize-y rounded-md border border-input bg-card px-3 py-2.5 text-[13px] leading-relaxed text-foreground shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[2px] focus-visible:ring-ring/30 disabled:cursor-not-allowed read-only:opacity-90"
          />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11.5px] leading-relaxed text-muted-foreground">
              {t('agents.studio.instructionsHint', 'Tell it what to do, what to avoid, and how to format answers.')}
            </p>
            <span className="shrink-0 text-[11.5px] tabular-nums text-muted-foreground">
              {t('agents.studio.charCount', '{{count}} / {{max}}', {
                count: systemPrompt.length,
                max: MAX_PROMPT_HINT.toLocaleString(),
              })}
            </span>
          </div>
        </div>
      </SettingGroup>

      <SettingGroup title={t('agents.studio.model.title', 'Model')} id="model-title">
        {noConnections ? (
          <div className="flex items-start gap-3 px-4 py-4">
            <Plug aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{t('agents.form.needConnectionTitle', 'Add an AI provider first')}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {t(
                  'agents.form.needConnectionHint',
                  'An agent needs an AI provider (OpenAI, Anthropic, Ollama, …) to talk to a model. Set one up, then come back here.',
                )}
              </p>
              <Link
                to="/agents/providers"
                className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
              >
                {t('agents.form.goToConnections', 'Go to AI providers')}
                <ArrowUpRight aria-hidden="true" className="size-3" />
              </Link>
            </div>
          </div>
        ) : (
          <div className="px-4 py-3.5">
            <div className="grid gap-3.5 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="agent-provider" className="text-[12.5px] font-medium text-muted-foreground">
                  {t('agents.form.provider', 'Provider')}
                </Label>
                <Select value={connectionId} onValueChange={setConnectionId} disabled={!canWrite}>
                  <SelectTrigger id="agent-provider" className="w-full bg-card">
                    <SelectValue placeholder={t('agents.form.connectionPlaceholder', 'Pick an AI provider')} />
                  </SelectTrigger>
                  <SelectContent>
                    {(connections ?? []).map((connection) => (
                      <SelectItem key={connection.id} value={connection.id}>
                        {connection.name}
                        <span className="ms-1 text-muted-foreground">({connection.kind})</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="agent-model" className="text-[12.5px] font-medium text-muted-foreground">
                  {t('agents.form.model', 'Model')}
                </Label>
                <Input
                  id="agent-model"
                  value={model}
                  readOnly={!canWrite}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder={selectedConnection?.default_model || t('agents.form.modelPlaceholder', 'llama3.1:8b, gpt-4o-mini, ...')}
                />
              </div>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                {providerHint}
                {!model && selectedConnection?.default_model && (
                  <span>
                    {' '}
                    {t('agents.form.willUseConnectionDefault', {
                      defaultValue: "Will use the provider's default: {{model}}",
                      model: selectedConnection.default_model,
                    })}
                  </span>
                )}
              </p>
              <Link
                to="/agents/providers"
                className="inline-flex shrink-0 items-center gap-1 text-[11.5px] font-medium text-primary hover:underline"
              >
                {t('agents.studio.manageProviders', 'Manage providers')}
                <ArrowUpRight aria-hidden="true" className="size-3" />
              </Link>
            </div>
          </div>
        )}
        <details open className="group border-t border-border">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 bg-muted/40 px-4 py-2 text-xs font-semibold text-muted-foreground [&::-webkit-details-marker]:hidden">
            <ChevronDown aria-hidden="true" className="size-3.5 transition-transform group-open:rotate-180" />
            {t('agents.studio.advanced', 'Advanced')}
          </summary>
          <div className="divide-y divide-border border-t border-border">
            <SettingRow
              label={t('agents.form.temperature', 'Temperature')}
              labelId="agent-temp-label"
              hint={t('agents.studio.temperatureHint', 'Lower values are more literal. 0.4 is a good default.')}
              control={
                <Input
                  id="agent-temp"
                  type="number"
                  step="0.05"
                  min="0"
                  max="2"
                  value={temperature}
                  readOnly={!canWrite}
                  onChange={(e) => setTemperature(e.target.value)}
                  aria-labelledby="agent-temp-label"
                  className="h-8 w-[76px] px-2 text-center tabular-nums"
                />
              }
            />
            <SettingRow
              label={t('agents.form.autoContext', 'Auto-inject account context')}
              labelId="agent-auto-context-label"
              hint={t(
                "agents.studio.autoContextHint",
                "Adds your name, currency, today's date and account list at the start of every thread.",
              )}
              control={
                <Switch
                  checked={autoContext}
                  disabled={!canWrite}
                  aria-labelledby="agent-auto-context-label"
                  onCheckedChange={(value) => setAutoContext(!!value)}
                />
              }
            />
          </div>
        </details>
      </SettingGroup>

      <SettingGroup title={t('agents.studio.availability', 'Availability')} id="availability-title">
        <SettingRow
          label={t('agents.form.isDefault', 'Default agent')}
          labelId="agent-default-label"
          hint={t(
            'agents.studio.defaultHint',
            'Used when you start a new thread from the workspace or press ⌘J on any page. Only one agent can be default.',
          )}
          control={
            <Switch
              checked={isDefault}
              disabled={!canWrite}
              aria-labelledby="agent-default-label"
              onCheckedChange={(value) => setIsDefault(!!value)}
            />
          }
        />
        <SettingRow
          label={t('agents.studio.memoryLabel', 'Memory')}
          labelId="agent-memory-label"
          hint={t(
            'agents.studio.memoryHint',
            'Lets this agent remember facts across threads. Edit or remove facts in Knowledge & memory.',
          )}
          control={
            <Switch
              checked={memoryEnabled}
              disabled={!canWrite}
              aria-labelledby="agent-memory-label"
              onCheckedChange={(value) => setMemoryEnabled(!!value)}
            />
          }
        />
      </SettingGroup>

      {canWrite && (
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3">
          <DangerButton onClick={() => setDeleteOpen(true)}>
            <Trash2 aria-hidden="true" className="size-3.5" />
            {t('agents.studio.deleteAgent', 'Delete agent')}
          </DangerButton>
          <Button type="submit" disabled={saveMut.isPending || noConnections} className="h-9 px-4">
            {saveMut.isPending && <Loader2 aria-hidden="true" className="size-4 animate-spin" />}
            {saveMut.isPending
              ? t('agents.form.saving', 'Saving…')
              : t('agents.studio.saveChanges', 'Save changes')}
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={t('agents.studio.deleteTitle', 'Delete {{name}}?', { name: agent.name })}
        description={t(
          'agents.detail.deleteConfirm',
          'Delete this agent? Conversations and uploaded knowledge will also be removed.',
        )}
        confirmLabel={t('agents.studio.deleteConfirm', 'Delete agent')}
        pending={removeMut.isPending}
        onConfirm={() => removeMut.mutate()}
      />
    </form>
  )
}
