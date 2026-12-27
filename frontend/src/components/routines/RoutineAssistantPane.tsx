import { useCallback, useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { Sparkles, SlidersHorizontal } from 'lucide-react'
import type { Agent } from '@/lib/api'
import { agentLabel } from '@/lib/agent-label'
import { OpenPageContext } from '@/lib/agent-navigation'
import { AttachmentPreviews } from '@/components/agents/attachment-previews'
import { useWorkspace } from '@/contexts/workspace-context'
import { AgentMark } from '@/components/assistant/agent-mark'
import { AssistantComposer } from '@/components/assistant/composer'
import { ThreadTimeline } from '@/components/assistant/thread-timeline'
import { useAssistantChat } from '@/components/assistant/use-assistant-chat'
import { isNotFound } from '@/components/assistant/format'
import { Button } from '@/components/ui/button'
import '@/components/assistant/assistant.css'

/**
 * The assistant beside a routine draft: a full conversation with the chosen
 * agent, using the same timeline, composer and proposal cards as `/assistant`.
 * A proposal it prepares waits in Inbox; nothing is created here.
 */
export function RoutineAssistantPane({
  agent,
  agents,
  conversationId,
  onConversationId,
  onClose,
}: {
  agent: Agent | null
  agents: Agent[]
  conversationId: string | null
  onConversationId: (id: string | null) => void
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const displayLocale = i18n.resolvedLanguage ?? i18n.language
  const { canWrite } = useWorkspace()
  const chat = useAssistantChat({
    agent,
    conversationId,
    onConversationCreated: (id) => onConversationId(id),
    onOpenPage: (url) => navigate(url),
    readOnly: !canWrite,
  })
  const scrollRef = useRef<HTMLDivElement>(null)
  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [])
  useEffect(() => {
    scrollToBottom()
  }, [chat.history, chat.draft, chat.pendingUser, chat.stopped, conversationId, scrollToBottom])

  const reportResolved = useCallback(() => {
    for (const key of ['agent-pending-proposals', 'agent-proposals', 'inbox', 'agent-conversations']) {
      void qc.invalidateQueries({ queryKey: [key] })
    }
  }, [qc])

  const pickPrompt = useCallback(
    (text: string) => {
      chat.setInput(text)
      chat.focusInput()
    },
    [chat],
  )

  const showEmpty =
    !chat.historyLoading &&
    !chat.historyError &&
    chat.history.length === 0 &&
    !chat.draft &&
    !chat.pendingUser &&
    !chat.stopped

  const starters = [
    t('routines.assistantStarters.categorize', 'Categorize my new transactions, but ask me about new merchants.'),
    t('routines.assistantStarters.monthly', 'Send me a monthly spending review on the 25th at 9:00.'),
    t('routines.assistantStarters.subscriptions', 'Audit my subscriptions every Monday morning.'),
  ]

  return (
    <OpenPageContext.Provider value={(url) => navigate(url)}>
      <AttachmentPreviews.Provider value={chat.previewOf}>
        <aside
          aria-label={t('routines.assistantPaneAria', 'Assistant')}
          data-testid="routine-assistant-pane"
          className="flex max-h-[75dvh] min-h-[55dvh] min-w-0 flex-col border-t border-border bg-card lg:max-h-none lg:min-h-0 lg:overflow-hidden lg:border-s lg:border-t-0"
        >
          <header className="flex h-[52px] shrink-0 items-center gap-2.5 border-b border-border px-3.5">
            {agent ? (
              <AgentMark agent={agent} size="sm" />
            ) : (
              <span className="grid size-7 shrink-0 place-items-center rounded-lg border border-border bg-muted text-muted-foreground">
                <Sparkles className="size-3.5" aria-hidden="true" />
              </span>
            )}
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-medium leading-tight text-foreground">
                {agent ? agentLabel(agent, t) : t('routines.assistantTitle', 'Assistant')}
              </div>
              <div className="truncate text-[11.5px] text-muted-foreground">
                {t('routines.assistantPaneSub', 'Creates a routine with you')}
              </div>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 shrink-0 gap-1.5 px-2 text-xs"
              onClick={onClose}
            >
              <SlidersHorizontal className="size-3.5" aria-hidden="true" />
              {t('routines.adjustManually', 'Adjust manually')}
            </Button>
          </header>

          <div
            ref={scrollRef}
            className="assistant-scroll flex min-h-0 flex-1 flex-col overflow-y-auto px-3.5 py-4"
          >
            {!agent ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
                <p className="text-[13px] text-muted-foreground">
                  {t('routines.assistantNoAgent', 'Pick an agent in the manual builder first.')}
                </p>
                <Button type="button" variant="outline" size="sm" className="h-8 text-xs" onClick={onClose}>
                  {t('routines.adjustManually', 'Adjust manually')}
                </Button>
              </div>
            ) : showEmpty ? (
              <div className="flex flex-1 flex-col justify-center gap-3" data-testid="routine-assistant-empty">
                <div className="flex items-center gap-2 text-[12.5px] font-medium text-foreground">
                  <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
                  {t('routines.assistantEmptyTitle', 'Describe the routine you want')}
                </div>
                <p className="text-[12.5px] leading-relaxed text-muted-foreground">
                  {t(
                    'routines.assistantEmpty',
                    'The assistant drafts a routine and prepares a proposal. Nothing is created until you apply it in Inbox.',
                  )}
                </p>
                <div className="flex flex-col gap-1.5" role="group" aria-label={t('routines.assistantStartersLabel', 'Suggested prompts')}>
                  {starters.map((text) => (
                    <button
                      key={text}
                      type="button"
                      onClick={() => pickPrompt(text)}
                      className="w-full rounded-lg border border-border bg-background/70 px-2.5 py-2 text-start text-[12px] leading-snug text-muted-foreground transition-colors hover:border-border hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {text}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <ThreadTimeline
                agent={agent}
                conversationId={conversationId}
                history={chat.history}
                pendingUser={chat.pendingUser}
                draft={chat.draft}
                streaming={chat.streaming}
                startedAtMs={chat.turnStartedAtMs}
                stopped={chat.stopped}
                onStop={chat.stop}
                canStop={!!chat.runId}
                loading={chat.historyLoading}
                loadingFailed={!!chat.historyError && !isNotFound(chat.historyError)}
                onRetry={() => void chat.refetchHistory()}
                onResolved={reportResolved}
                onAskAgain={(prompt) => {
                  if (prompt) chat.setInput(prompt)
                  chat.focusInput()
                }}
                onFollowUp={pickPrompt}
                onRegenerate={() => void chat.regenerate()}
                regenerating={chat.regenerating}
                onFeedback={(messageId, rating) => void chat.setFeedback(messageId, rating)}
                feedbackBusyId={chat.feedbackBusyId}
                showRaw={false}
                readOnly={!canWrite}
                locale={displayLocale}
              />
            )}
          </div>

          {agent ? (
            <div className="shrink-0 border-t border-border px-2.5 pb-3 pt-2.5">
              <AssistantComposer
                agent={agent}
                agents={agents}
                input={chat.input}
                onInputChange={chat.setInput}
                inputRef={chat.inputRef}
                onSend={() => void chat.send()}
                onStop={chat.stop}
                streaming={chat.streaming}
                canStop={!!chat.runId}
                voiceInputEnabled={chat.voiceInputEnabled}
                voiceState={chat.voiceState}
                onVoiceText={chat.appendTranscript}
                onVoiceError={chat.setLastError}
                onVoiceStateChange={chat.setVoiceRecorderState}
                attachments={chat.attachments}
                onAttach={chat.attachFiles}
                onDetach={chat.detachAttachment}
                error={chat.lastError}
                onDismissError={chat.dismissError}
                disabled={!canWrite}
                placeholder={t('routines.assistantPlaceholder', 'Describe the routine you want…')}
              />
            </div>
          ) : null}
        </aside>
      </AttachmentPreviews.Provider>
    </OpenPageContext.Provider>
  )
}
