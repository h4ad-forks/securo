import { useTranslation } from 'react-i18next'
import { ArrowRight, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { AGENT_TEMPLATES, type AgentTemplate } from '@/lib/agent-templates'
import { cn } from '@/lib/utils'

interface Props {
  /** Creates an agent from the template (one click) or opens the form prefilled. */
  onCreate: (template: AgentTemplate) => void
  /** Id of the template whose one-click creation is in flight, if any. */
  busyId: string | null
  /** Disables every card, e.g. while the AI provider connections are loading. */
  disabled?: boolean
}

/**
 * "Start from a template" grid on the Agents page. Each row creates a
 * ready-made agent (tuned system prompt plus the tools it needs) in one
 * click; the resulting agent is a normal agent, editable afterwards.
 */
export function AgentTemplatesSection({ onCreate, busyId, disabled = false }: Props) {
  const { t } = useTranslation()

  return (
    <section className="mt-7" aria-labelledby="agent-templates-title">
      <div className="mb-2.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <h2 id="agent-templates-title" className="text-sm font-medium text-muted-foreground">
          {t('agents.templates.title', 'Start from a template')}
        </h2>
        <p className="text-[12.5px] leading-relaxed text-muted-foreground">
          {t('agents.templates.subtitleShort', 'One click creates a working agent you can rename and edit.')}
        </p>
      </div>
      <div className="grid overflow-hidden rounded-xl border border-border bg-card sm:grid-cols-2">
        {AGENT_TEMPLATES.map((tpl, index) => {
          const Icon = tpl.icon
          const busy = busyId === tpl.id
          return (
            <div
              key={tpl.id}
              className={cn(
                'flex items-start gap-2.5 border-b border-border px-4 py-3 last:border-b-0 sm:border-b-0',
                index < 2 && 'sm:border-b sm:border-border',
                index % 2 === 0 && 'sm:border-e sm:border-border',
              )}
            >
              <span
                aria-hidden="true"
                className="grid size-7 shrink-0 place-items-center rounded-lg border border-border bg-muted/40 text-muted-foreground"
              >
                <Icon className="size-[15px]" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <div className="text-[13px] font-medium leading-snug text-foreground">{t(tpl.nameKey)}</div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="ms-auto h-8 gap-1 px-2 text-xs text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                    disabled={disabled || busyId !== null}
                    aria-label={`${t('agents.templates.use', 'Use template')}: ${t(tpl.nameKey)}`}
                    onClick={() => onCreate(tpl)}
                  >
                    {busy ? (
                      <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
                    ) : (
                      <ArrowRight aria-hidden="true" className="size-3.5" />
                    )}
                    {t('agents.templates.use', 'Use template')}
                  </Button>
                </div>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{t(tpl.descriptionKey)}</p>
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
