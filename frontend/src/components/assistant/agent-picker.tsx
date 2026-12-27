import { useTranslation } from 'react-i18next'
import { Check, ChevronDown } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { Agent, LlmConnection } from '@/lib/api'
import { agentLabel } from '@/lib/agent-label'
import { agentModelLabel } from '@/components/assistant/format'
import { AgentMark } from '@/components/assistant/agent-mark'
import { cn } from '@/lib/utils'

function AgentDot({ color }: { color: string | null | undefined }) {
  const value = (color || '').trim()
  return (
    <span
      className="size-[7px] shrink-0 rounded-[2px] bg-primary"
      style={/^#[0-9a-fA-F]{6}$/.test(value) ? { backgroundColor: value } : undefined}
      aria-hidden="true"
    />
  )
}

/**
 * The agent switcher, used as the new-thread pill and in the composer. The
 * model shown is the one the agent really talks to; a managed instance keeps
 * its model private and shows the name alone.
 */
export function AgentPicker({
  agents,
  activeAgent,
  connections,
  onPick,
  variant = 'composer',
  disabled = false,
  className,
}: {
  agents: Agent[]
  activeAgent: Agent | null
  connections?: LlmConnection[]
  onPick: (agentId: string) => void
  variant?: 'composer' | 'hero'
  disabled?: boolean
  className?: string
}) {
  const { t } = useTranslation()
  if (!activeAgent) return null
  const name = agentLabel(activeAgent, t)
  const model = agentModelLabel(activeAgent, connections)
  const triggerLabel =
    variant === 'hero'
      ? t('agents.workspace.draft.chooseAgent', {
          name,
          defaultValue: `Choose agent: ${name}`,
        })
      : t('agents.workspace.composer.agentPickerAria', {
          name,
          defaultValue: `Agent: ${name}`,
        })

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label={triggerLabel}
          className={cn(
            'inline-flex min-w-0 max-w-full items-center gap-1.5 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50',
            variant === 'hero'
              ? 'h-8 shrink-0 rounded-full border border-border bg-card px-2.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground'
              : 'h-11 min-w-0 rounded-lg px-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground lg:h-8',
            className,
          )}
        >
          {variant === 'hero' ? <AgentDot color={activeAgent.color} /> : null}
          <span className="truncate text-foreground/90">{name}</span>
          {model ? (
            <span className="truncate font-normal text-muted-foreground">
              · {model}
            </span>
          ) : null}
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={6} className="w-64 max-w-[calc(100vw-1.5rem)]">
        <DropdownMenuLabel className="text-[11px] font-medium text-muted-foreground">
          {t('agents.workspace.composer.chooseAgent', { defaultValue: 'Choose agent' })}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {agents.map((agent) => {
          const active = agent.id === activeAgent.id
          const label = agentLabel(agent, t)
          const agentModel = agentModelLabel(agent, connections)
          return (
            <DropdownMenuItem
              key={agent.id}
              onClick={() => onPick(agent.id)}
              className="flex items-start gap-2 py-2"
            >
              <AgentMark agent={agent} size="sm" className="mt-0.5" />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="truncate text-[13px] font-medium text-foreground">{label}</span>
                  {agent.is_default ? (
                    <span className="shrink-0 rounded border border-border px-1 py-px text-[10px] font-medium text-muted-foreground">
                      {t('agents.defaultBadge', { defaultValue: 'Default' })}
                    </span>
                  ) : null}
                </span>
                {agentModel ? (
                  <span className="mt-0.5 block truncate font-mono text-[11px] text-muted-foreground">
                    {agentModel}
                  </span>
                ) : null}
              </span>
              {active ? <Check className="mt-1 size-3.5 shrink-0 text-primary" aria-hidden="true" /> : null}
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
