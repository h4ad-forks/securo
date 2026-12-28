import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Loader2, Mic } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { StatusChip } from '@/components/agents/management/primitives'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Hint } from '@/components/ui/tooltip'
import { Switch } from '@/components/ui/switch'
import { agents } from '@/lib/api'
import type { LlmConnection } from '@/lib/api'
import { providerCapabilities } from '@/lib/provider-capabilities'
import { VoiceProviderDialog } from '@/components/agents/voice-provider-dialog'

export interface VoiceStatusValue {
  enabled: boolean
  connection_name?: string | null
  model?: string | null
}

export interface VoiceSettingsValue {
  connection_id: string | null
  model: string | null
}

interface Props {
  /** Whether the server's voice_input flag is on. */
  enabled: boolean
  connections: LlmConnection[]
  canManage: boolean
  status?: VoiceStatusValue
  settings?: VoiceSettingsValue
  loading: boolean
  unavailable: boolean
}

/**
 * Voice input is one workspace setting: a voice-capable provider and the
 * transcription model it should use. Turning it on opens the model dialog,
 * turning it off clears both; Change picks another provider.
 */
export function VoiceInputSection({
  enabled,
  connections,
  canManage,
  status,
  settings,
  loading,
  unavailable,
}: Props) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [voicePick, setVoicePick] = useState<LlmConnection | null>(null)

  const voiceMut = useMutation({
    mutationFn: ({ connection, model: pickedModel }: { connection: LlmConnection | null; model: string | null }) =>
      agents.voiceInput.updateSettings({ connection_id: connection?.id ?? null, model: pickedModel }),
    onSuccess: (_data, { connection }) => {
      setVoicePick(null)
      qc.invalidateQueries({ queryKey: ['voice-input'] })
      toast.success(
        connection
          ? t('agents.voice.providers.turnedOn', '{{name}} now transcribes voice input in this workspace', {
              name: connection.name,
            })
          : t('agents.voice.providers.turnedOff', 'Voice input turned off'),
      )
    },
    onError: () => toast.error(t('agents.voice.settings.saveError', 'The settings could not be saved')),
  })

  if (!enabled) return null

  const voiceCapable = connections.filter((c) => providerCapabilities(c.kind).includes('voice'))
  const savedConnectionId = settings?.connection_id ?? null
  const voiceOn = canManage && settings !== undefined
    ? Boolean(savedConnectionId)
    : Boolean(status?.enabled)
  const currentConnection = connections.find((c) => c.id === savedConnectionId)
  const providerName = currentConnection?.name ?? status?.connection_name ?? null
  const model =
    settings?.model ||
    status?.model ||
    (currentConnection?.kind === 'openai' ? 'whisper-1' : null)

  const toggleVoice = (on: boolean) => {
    if (!canManage) return
    if (!on) {
      voiceMut.mutate({ connection: null, model: null })
      return
    }
    const pick =
      voiceCapable.find((c) => c.id === savedConnectionId) ??
      voiceCapable.find((c) => c.is_default) ??
      voiceCapable[0]
    if (pick) setVoicePick(pick)
  }

  let statusChip
  if (loading) {
    statusChip = (
      <StatusChip tone="neutral" dot={false}>
        <Loader2 aria-hidden="true" className="size-3 animate-spin motion-reduce:animate-none" />
        {t('agents.loading', 'Loading…')}
      </StatusChip>
    )
  } else if (unavailable) {
    statusChip = (
      <StatusChip tone="neutral" dot={false}>
        {t('agents.providers.voice.unavailable', 'Unavailable')}
      </StatusChip>
    )
  } else if (voiceOn) {
    const onLabel = providerName
      ? model
        ? t('agents.providers.voice.on', 'On · {{provider}} {{model}}', { provider: providerName, model })
        : t('agents.providers.voice.onNoModel', 'On · {{provider}}', { provider: providerName })
      : t('agents.providers.voice.onGeneric', 'On')
    statusChip = <StatusChip tone="ok">{onLabel}</StatusChip>
  } else {
    statusChip = <StatusChip tone="neutral">{t('agents.voice.settings.off', 'Off')}</StatusChip>
  }

  const switchDisabled = voiceMut.isPending || loading || unavailable || (!voiceOn && voiceCapable.length === 0)
  const switchHint = !voiceOn && voiceCapable.length === 0
    ? t(
        'agents.providers.voice.noProvider',
        'Add an OpenAI or OpenAI-compatible provider to turn on voice input.',
      )
    : t('agents.providers.voice.toggleHint', 'Turn voice input on or off')

  return (
    <section aria-labelledby="voice-input-title" data-testid="voice-input-section">
      <div className="mb-2 flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
        <h2 id="voice-input-title" className="text-sm font-semibold tracking-tight text-foreground">
          {t('agents.voice.settings.title', 'Voice input')}
        </h2>
        <p className="text-xs text-muted-foreground">
          {t('agents.providers.voice.subtitle', 'Turn speech into text in the composer.')}
        </p>
      </div>
      <div className="rounded-xl border border-border bg-card shadow-sm">
        <div
          className={`grid grid-cols-[32px_minmax(0,1fr)] items-center gap-x-3 gap-y-2 px-4 py-3 ${
            canManage ? 'sm:grid-cols-[32px_minmax(0,1fr)_auto]' : ''
          }`}
        >
          <span
            aria-hidden="true"
            className="grid size-8 place-items-center rounded-[9px] border border-border bg-muted/50 text-muted-foreground"
          >
            <Mic className="size-4" />
          </span>
          <div className="min-w-0">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold tracking-tight text-foreground">
                {t('agents.voice.settings.title', 'Voice input')}
              </h3>
              {statusChip}
            </div>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              {t(
                'agents.providers.voice.description',
                'Speak to the assistant instead of typing. The recording is transcribed and placed in the composer for review.',
              )}
            </p>
            <p className="mt-0.5 text-[11.5px] text-muted-foreground">
              {t('agents.providers.voice.privacy', 'Recordings are never stored.')}
            </p>
          </div>
          {canManage && (
            <div className="col-span-2 flex items-center justify-end gap-2 sm:col-span-1 sm:ms-0">
              <Hint label={switchHint}>
                <span className="inline-flex">
                  <Switch
                    checked={voiceOn}
                    disabled={switchDisabled}
                    aria-label={t('agents.voice.settings.title', 'Voice input')}
                    onCheckedChange={toggleVoice}
                  />
                </span>
              </Hint>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" size="sm" variant="outline" className="h-11 px-3 text-xs sm:h-8">
                    {t('agents.providers.voice.change', 'Change')}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  {voiceCapable.length === 0 ? (
                    <DropdownMenuItem disabled>
                      {t(
                        'agents.providers.voice.noProvider',
                        'Add an OpenAI or OpenAI-compatible provider to turn on voice input.',
                      )}
                    </DropdownMenuItem>
                  ) : (
                    voiceCapable.map((c) => (
                      <DropdownMenuItem key={c.id} onSelect={() => setVoicePick(c)}>
                        {t('agents.providers.voice.useProvider', 'Use {{name}} for voice input', {
                          name: c.name,
                        })}
                      </DropdownMenuItem>
                    ))
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )}
        </div>
      </div>
      <VoiceProviderDialog
        provider={voicePick}
        currentModel={voicePick && voicePick.id === savedConnectionId ? (settings?.model ?? null) : null}
        pending={voiceMut.isPending}
        onConfirm={(pickedModel) => voicePick && voiceMut.mutate({ connection: voicePick, model: pickedModel })}
        onClose={() => setVoicePick(null)}
      />
    </section>
  )
}
