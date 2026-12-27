import { useTranslation } from 'react-i18next'

export interface GlanceCounts {
  providers: number | null
  mcpReady: number | null
  toolsAvailable: number | null
  voiceConnections: number | null
}

function Count({ value }: { value: number | null }) {
  return <span className="tabular-nums">{value ?? '…'}</span>
}

/** Four counts from the sections on this page: the same data, nothing added. */
export function AtAGlanceCard({ providers, mcpReady, toolsAvailable, voiceConnections }: GlanceCounts) {
  const { t } = useTranslation()
  const items = [
    { key: 'providers', value: providers, label: t('agents.providers.glance.providers', 'providers') },
    { key: 'mcpReady', value: mcpReady, label: t('agents.providers.glance.mcpReady', 'MCP servers ready') },
    { key: 'toolsAvailable', value: toolsAvailable, label: t('agents.providers.glance.toolsAvailable', 'tools available') },
    { key: 'voiceConnections', value: voiceConnections, label: t('agents.providers.glance.voiceConnections', 'voice connection') },
  ]
  return (
    <section
      aria-labelledby="providers-glance-title"
      data-testid="at-a-glance"
      className="rounded-xl border border-border bg-card p-4 shadow-sm"
    >
      <h2 id="providers-glance-title" className="text-[13.5px] font-semibold tracking-tight text-foreground">
        {t('agents.providers.glance.title', 'At a glance')}
      </h2>
      <div className="mt-2.5 grid grid-cols-2 gap-x-2.5 gap-y-3">
        {items.map((item) => (
          <div key={item.key} data-testid={`glance-${item.key}`}>
            <div className="text-[19px] font-semibold leading-none tracking-tight text-foreground">
              <Count value={item.value} />
            </div>
            <div className="mt-1 text-[11.5px] leading-tight text-muted-foreground">{item.label}</div>
          </div>
        ))}
      </div>
    </section>
  )
}
