import { useEffect, useRef, useState, type DragEvent, type ReactNode, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, ArrowUp, Paperclip, Square, X } from 'lucide-react'
import type { Agent, LlmConnection } from '@/lib/api'
import { agentLabel } from '@/lib/agent-label'
import {
  CHAT_ATTACHMENT_ACCEPT,
  type ChatAttachmentFile,
} from '@/lib/chat-attachments'
import type { VoiceRecorderState } from '@/hooks/use-voice-recorder'
import { Hint } from '@/components/ui/tooltip'
import { VoiceInputButton } from '@/components/agents/voice-input-button'
import { AttachmentChips } from '@/components/agents/attachment-chips'
import { AgentPicker } from '@/components/assistant/agent-picker'
import { autoGrowTextarea } from '@/components/assistant/dom'
import { cn } from '@/lib/utils'
import '@/components/assistant/assistant.css'

const ICON_BUTTON =
  'inline-grid size-11 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 lg:size-8'

export interface AssistantComposerProps {
  agent: Agent | null
  agents: Agent[]
  connections?: LlmConnection[]
  onPickAgent?: (agentId: string) => void
  input: string
  onInputChange: (value: string) => void
  inputRef: RefObject<HTMLTextAreaElement | null>
  onSend: () => void
  onStop: () => void
  streaming: boolean
  canStop: boolean
  voiceInputEnabled: boolean
  voiceState: VoiceRecorderState
  onVoiceText: (text: string) => void
  onVoiceError: (message: string) => void
  onVoiceStateChange: (state: VoiceRecorderState) => void
  attachments: ChatAttachmentFile[]
  onAttach: (files: File[]) => void
  onDetach: (index: number) => void
  error?: string | null
  onDismissError?: () => void
  disabled?: boolean
  /** Placeholder when idle; defaults to the shared ask-anything copy. */
  placeholder?: string
  contextChips?: ReactNode
  className?: string
}

/**
 * The glass composer shared by the workspace and the Ask panel: autosizing
 * textarea, attachments, voice states, the agent picker and Send or Stop.
 */
export function AssistantComposer({
  agent,
  agents,
  connections,
  onPickAgent,
  input,
  onInputChange,
  inputRef,
  onSend,
  onStop,
  streaming,
  canStop,
  voiceInputEnabled,
  voiceState,
  onVoiceText,
  onVoiceError,
  onVoiceStateChange,
  attachments,
  onAttach,
  onDetach,
  error,
  onDismissError,
  disabled = false,
  placeholder,
  contextChips,
  className,
}: AssistantComposerProps) {
  const { t } = useTranslation()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const agentName = agent ? agentLabel(agent, t) : ''
  const unavailable = disabled || !agent
  const canSend =
    !unavailable &&
    !streaming &&
    voiceState === 'idle' &&
    (input.trim().length > 0 || attachments.length > 0)

  useEffect(() => {
    if (inputRef.current) autoGrowTextarea(inputRef.current)
  }, [input, inputRef])

  const placeholderText =
    voiceState === 'recording'
      ? t('agents.voice.listening', { defaultValue: 'Listening…' })
      : voiceState === 'transcribing'
        ? t('agents.voice.transcribing', { defaultValue: 'Transcribing…' })
        : (placeholder ??
          t('agents.workspace.composer.placeholder', { defaultValue: 'Ask anything. @ accounts, / commands' }))

  const attachLabel = t('agents.attachments.attach', { defaultValue: 'Attach a photo or PDF' })
  const sendLabel = t('agents.workspace.composer.send', { defaultValue: 'Send message' })
  const stopLabel = t('agents.workspace.composer.stop', { defaultValue: 'Stop the answer' })
  const dismissLabel = t('agents.workspace.timeline.dismissError', { defaultValue: 'Dismiss' })

  const onDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (event.dataTransfer.types.includes('Files')) {
      event.preventDefault()
      setDragging(true)
    }
  }
  const onDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
  }
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    if (event.dataTransfer.files.length === 0) return
    event.preventDefault()
    setDragging(false)
    if (!unavailable && !streaming) onAttach(Array.from(event.dataTransfer.files))
  }

  return (
    <div className={cn('w-full min-w-0', className)}>
      {error ? (
        <div
          role="alert"
          className="mb-2 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-[13px] text-rose-800 dark:text-rose-200"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 break-words">{error}</span>
          {onDismissError ? (
            <Hint label={dismissLabel}>
              <button
                type="button"
                onClick={onDismissError}
                aria-label={dismissLabel}
                className="grid size-8 shrink-0 place-items-center rounded-md text-rose-700 transition-colors hover:bg-rose-500/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-rose-300"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </Hint>
          ) : null}
        </div>
      ) : null}

      <div
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        data-dragging={dragging || undefined}
        className={cn(
          'assistant-glass assistant-composer-shadow rounded-[18px] border transition-colors',
          dragging
            ? 'border-primary ring-2 ring-primary/25'
            : 'border-border focus-within:border-primary/55',
        )}
      >
        {attachments.length > 0 ? (
          <div className="px-3 pt-3">
            <AttachmentChips
              items={attachments.map((item) => ({
                id: item.id,
                name: item.file.name,
                kind: item.kind,
                size: item.file.size,
              }))}
              onRemove={onDetach}
            />
          </div>
        ) : null}
        <textarea
          ref={inputRef}
          value={input}
          onChange={(event) => onInputChange(event.target.value)}
          onPaste={(event) => {
            const files = Array.from(event.clipboardData.files)
            if (files.length === 0) return
            event.preventDefault()
            if (!unavailable && !streaming) onAttach(files)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              if (canSend) onSend()
            } else if (event.key === 'Escape' && streaming) {
              event.preventDefault()
              if (canStop) onStop()
            }
          }}
          rows={2}
          dir="auto"
          disabled={unavailable}
          placeholder={placeholderText}
          aria-label={t('agents.workspace.composer.messageLabel', {
            name: agentName,
            defaultValue: 'Message {{name}}',
          })}
          className="block max-h-[160px] min-h-[54px] w-full resize-none overflow-y-auto bg-transparent px-4 pb-1 pt-3.5 text-sm leading-6 outline-none placeholder:text-muted-foreground disabled:opacity-60"
        />
        <div className="flex items-center gap-1 px-2 pb-2">
          <Hint label={attachLabel}>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={unavailable || streaming}
              aria-label={attachLabel}
              className={ICON_BUTTON}
            >
              <Paperclip className="size-4" aria-hidden="true" />
            </button>
          </Hint>
          <input
            ref={fileInputRef}
            type="file"
            accept={CHAT_ATTACHMENT_ACCEPT}
            multiple
            hidden
            data-testid="assistant-attachment-input"
            onChange={(event) => {
              onAttach(Array.from(event.target.files ?? []))
              event.target.value = ''
            }}
          />
          {voiceInputEnabled ? (
            <div className="assistant-voice-slot flex shrink-0 items-center">
              <VoiceInputButton
                disabled={unavailable || streaming}
                onText={onVoiceText}
                onError={onVoiceError}
                onStateChange={onVoiceStateChange}
              />
            </div>
          ) : null}
          <span className="flex-1" />
          {agent && agents.length > 0 && onPickAgent ? (
            <AgentPicker
              agents={agents}
              activeAgent={agent}
              connections={connections}
              onPick={onPickAgent}
              variant="composer"
              disabled={streaming || disabled}
            />
          ) : null}
          {streaming ? (
            <Hint label={stopLabel}>
              <button
                type="button"
                onClick={onStop}
                disabled={!canStop}
                aria-label={stopLabel}
                className="inline-grid size-11 shrink-0 place-items-center rounded-[10px] bg-rose-600 text-white transition-colors hover:bg-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-60 lg:size-8 dark:bg-rose-500 dark:hover:bg-rose-400"
              >
                <Square className="size-3.5 fill-current" aria-hidden="true" />
              </button>
            </Hint>
          ) : (
            <Hint
              label={
                canSend
                  ? sendLabel
                  : t('agents.workspace.composer.sendDisabled', { defaultValue: 'Type a message first' })
              }
            >
              <button
                type="button"
                onClick={onSend}
                disabled={!canSend}
                aria-label={sendLabel}
                className="inline-grid size-11 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground transition-colors enabled:hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:bg-secondary disabled:text-muted-foreground lg:size-8"
              >
                <ArrowUp className="size-4" aria-hidden="true" />
              </button>
            </Hint>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1.5 px-1 pt-2.5 text-[11.5px] text-muted-foreground">
        {contextChips}
        {streaming ? (
          <span className="ms-auto inline-flex items-center gap-1.5">
            <kbd className="rounded border border-border px-1 py-px font-mono text-[10px]">Esc</kbd>
            <span>{t('agents.workspace.composer.escHint', { defaultValue: 'to stop' })}</span>
          </span>
        ) : (
          <span className="ms-auto inline-flex flex-wrap items-center justify-end gap-x-1.5 gap-y-1">
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded border border-border px-1 py-px font-mono text-[10px]">Enter</kbd>
              <span>{t('agents.workspace.composer.enterSend', { defaultValue: 'send' })}</span>
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded border border-border px-1 py-px font-mono text-[10px]">Shift</kbd>
              <span>+</span>
              <kbd className="rounded border border-border px-1 py-px font-mono text-[10px]">Enter</kbd>
              <span>{t('agents.workspace.composer.enterNewline', { defaultValue: 'new line' })}</span>
            </span>
          </span>
        )}
      </div>
    </div>
  )
}
