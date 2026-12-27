import { useTranslation } from 'react-i18next'
import type { Agent } from '@/lib/api'
import { agentLabel } from '@/lib/agent-label'
import { cn } from '@/lib/utils'

const SIZES = {
  xs: 'size-[17px] rounded-[5px] text-[9.5px]',
  sm: 'size-[22px] rounded-md text-[10px]',
  md: 'size-7 rounded-lg text-[11px]',
  lg: 'size-[30px] rounded-[9px] text-xs',
} as const

function hexToGradient(color: string | null | undefined): string | null {
  const value = (color || '').trim()
  if (!/^#[0-9a-fA-F]{6}$/.test(value)) return null
  return `linear-gradient(145deg, ${value}, color-mix(in oklab, ${value} 78%, black))`
}

/** The agent's colored tile with its initial. Decorative beside its name. */
export function AgentMark({
  agent,
  size = 'md',
  className,
}: {
  agent: Pick<Agent, 'name' | 'color' | 'is_managed'> | null | undefined
  size?: keyof typeof SIZES
  className?: string
}) {
  const { t } = useTranslation()
  if (!agent) return null
  const label = agentLabel(agent, t)
  const initial = (label.trim().charAt(0) || '?').toUpperCase()
  const background = hexToGradient(agent.color) ?? 'linear-gradient(145deg, var(--primary), color-mix(in oklab, var(--primary) 76%, black))'
  return (
    <span
      className={cn(
        'inline-grid shrink-0 place-items-center font-semibold leading-none tracking-[-0.02em] text-white',
        SIZES[size],
        className,
      )}
      style={{ background }}
      aria-hidden="true"
    >
      {initial}
    </span>
  )
}
