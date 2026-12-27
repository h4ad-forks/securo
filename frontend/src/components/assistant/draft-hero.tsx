import { useTranslation } from 'react-i18next'
import { ArrowUpDown, PieChart, Repeat, Target } from 'lucide-react'
import type { Agent, LlmConnection } from '@/lib/api'
import { AgentPicker } from '@/components/assistant/agent-picker'

/** The new-thread hero: pick the agent, then a question that fills the composer. */
export function DraftHero({
  agent,
  agents,
  connections,
  onPickAgent,
  onPickPrompt,
}: {
  agent: Agent
  agents: Agent[]
  connections?: LlmConnection[]
  onPickAgent: (agentId: string) => void
  onPickPrompt: (text: string) => void
}) {
  const { t } = useTranslation()
  const prompts = [
    {
      key: 'spending',
      icon: PieChart,
      text: t('agents.workspace.draft.prompts.spending', {
        defaultValue: 'Where did my money go this month?',
      }),
    },
    {
      key: 'income',
      icon: ArrowUpDown,
      text: t('agents.workspace.draft.prompts.income', {
        defaultValue: 'Compare income and expenses this year',
      }),
    },
    {
      key: 'subscriptions',
      icon: Repeat,
      text: t('agents.workspace.draft.prompts.subscriptions', {
        defaultValue: 'Which subscriptions renewed this month?',
      }),
    },
    {
      key: 'goals',
      icon: Target,
      text: t('agents.workspace.draft.prompts.goals', {
        defaultValue: 'How far along is my emergency fund?',
      }),
    },
  ]
  return (
    <div className="flex w-full flex-col items-center text-center" data-testid="draft-hero">
      <AgentPicker
        agents={agents}
        activeAgent={agent}
        connections={connections}
        onPick={onPickAgent}
        variant="hero"
      />
      <h1 className="mt-4 text-[28px] font-semibold leading-[1.15] tracking-[-0.03em] text-foreground sm:text-[30px]">
        {t('agents.workspace.draft.title', { defaultValue: 'What should we look into?' })}
      </h1>
      <p className="mt-2.5 max-w-[640px] text-sm leading-relaxed text-muted-foreground">
        {t('agents.workspace.draft.subtitle', {
          defaultValue: "Ask about your spending, budgets, goals or a page you're on. Attach a receipt to go deeper.",
        })}
      </p>
      <div
        role="group"
        aria-label={t('agents.workspace.draft.promptsLabel', { defaultValue: 'Suggested questions' })}
        className="mt-6 grid w-full max-w-[720px] grid-cols-1 gap-2.5 text-start sm:grid-cols-2"
      >
        {prompts.map((prompt) => {
          const Icon = prompt.icon
          return (
            <button
              key={prompt.key}
              type="button"
              onClick={() => onPickPrompt(prompt.text)}
              className="flex min-h-11 items-center gap-2.5 rounded-xl border border-border bg-transparent px-3.5 py-3 text-start text-[13.5px] font-medium text-muted-foreground transition-colors hover:border-border/80 hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span>{prompt.text}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
