import { useMemo, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  BaseEdge,
  Controls,
  EdgeLabelRenderer,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  getBezierPath,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import {
  Calendar,
  Check,
  FileText,
  Filter,
  Inbox,
  Info,
  Layers,
  Play,
  Repeat,
  Sparkles,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import type { Agent } from '@/lib/api'
import { AgentMark } from '@/components/assistant/agent-mark'
import { StatusChip, type StatusTone } from '@/components/assistant/status-chip'
import { cn } from '@/lib/utils'
import '@/components/routines/routines.css'

export type FlowIconKey =
  | 'zap'
  | 'calendar'
  | 'play'
  | 'filter'
  | 'sparkles'
  | 'check'
  | 'inbox'
  | 'file'
  | 'repeat'
  | 'info'

export type FlowTone = 'primary' | 'ok' | 'warn' | 'neutral'

export type FlowNodeData = {
  stepKey: string
  kind: 'trigger' | 'rules' | 'agent' | 'outcome'
  lane: 'when' | 'do' | 'then'
  title: string
  subtitle?: string
  footer?: string
  footerChip?: { tone: StatusTone; label: string; icon?: FlowIconKey }
  rightFooter?: string
  tone?: FlowTone
  icon: FlowIconKey
  agent?: Agent | null
  selected?: boolean
  onSelect?: (id: string) => void
}

export type RoutineFlowNode = Node<FlowNodeData, 'routine'>

export type FlowEdgeData = {
  label?: string
  tone?: FlowTone
}

export type RoutineFlowEdge = Edge<FlowEdgeData, 'routine'>

export interface RoutineFlowModel {
  nodes: RoutineFlowNode[]
  edges: RoutineFlowEdge[]
}

const ICONS: Record<FlowIconKey, LucideIcon> = {
  zap: Zap,
  calendar: Calendar,
  play: Play,
  filter: Filter,
  sparkles: Sparkles,
  check: Check,
  inbox: Inbox,
  file: FileText,
  repeat: Repeat,
  info: Info,
}

const TILE_CLASSES: Record<FlowTone, string> = {
  primary: 'border-transparent bg-accent text-primary',
  ok: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  warn: 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300',
  neutral: 'border-border bg-muted text-muted-foreground',
}

const NODE_BORDER_CLASSES: Record<FlowTone, string> = {
  primary: 'border-primary/55',
  ok: 'border-emerald-500/40',
  warn: 'border-amber-500/40',
  neutral: 'border-border',
}

function handleClass(extra?: string) {
  return cn('!size-2 !min-w-0 !min-h-0 !border !border-border !bg-card', extra)
}

function RoutineNode({ id, data, selected }: NodeProps<RoutineFlowNode>) {
  const { t } = useTranslation()
  const Icon = ICONS[data.icon] ?? Sparkles
  const tone = data.tone ?? 'neutral'
  const isSelected = selected || data.selected
  const laneLabel =
    data.lane === 'when'
      ? t('routines.lane.when', 'When')
      : data.lane === 'do'
        ? t('routines.lane.do', 'Do')
        : t('routines.lane.then', 'Then')
  const showTarget = data.kind !== 'trigger'
  const showSource = data.kind !== 'outcome'
  const showVertical = data.kind === 'rules' || (data.kind === 'agent' && data.stepKey === 'agent-after-rules')
  const FooterChipIcon = data.footerChip?.icon ? ICONS[data.footerChip.icon] : null

  return (
    <button
      type="button"
      onClick={() => data.onSelect?.(id)}
      aria-pressed={isSelected}
      data-testid={`flow-node-${id}`}
      className={cn(
        'w-[220px] cursor-pointer rounded-[14px] border bg-card p-3 text-start text-foreground shadow-[0_14px_30px_-26px_rgba(0,0,0,0.7)] transition-[border-color,box-shadow,background-color] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        isSelected
          ? 'border-primary ring-2 ring-primary/25'
          : cn(NODE_BORDER_CLASSES[tone], 'hover:bg-muted/30'),
      )}
    >
      {showTarget ? (
        <Handle type="target" position={Position.Left} id="in" className={handleClass()} />
      ) : null}
      {showTarget && showVertical ? (
        <Handle type="target" position={Position.Top} id="top" className={handleClass()} />
      ) : null}
      {showSource ? (
        <Handle type="source" position={Position.Right} id="out" className={handleClass()} />
      ) : null}
      {showSource && showVertical ? (
        <Handle type="source" position={Position.Bottom} id="bottom" className={handleClass()} />
      ) : null}

      <span className="mb-1.5 flex items-center gap-1.5">
        <span className={cn('grid size-6 shrink-0 place-items-center rounded-[7px] border', TILE_CLASSES[tone])}>
          <Icon className="size-3.5" aria-hidden="true" />
        </span>
        <span className="text-[9.5px] font-medium uppercase tracking-[0.07em] text-muted-foreground">
          {laneLabel}
        </span>
      </span>
      <span className="block text-[13px] font-semibold leading-snug tracking-[-0.01em] text-foreground">
        {data.title}
      </span>
      {data.subtitle ? (
        <span className="mt-1 block text-[11.5px] leading-relaxed text-muted-foreground">{data.subtitle}</span>
      ) : null}
      {data.footerChip || data.rightFooter || data.agent ? (
        <span className="mt-2 flex items-center gap-1.5 border-t border-border pt-2 text-[11px] text-muted-foreground">
          {data.agent ? <AgentMark agent={data.agent} size="xs" /> : null}
          {data.footerChip ? (
            <StatusChip
              tone={data.footerChip.tone}
              dot={!FooterChipIcon}
              icon={FooterChipIcon ? <FooterChipIcon aria-hidden="true" /> : undefined}
              className="h-5 rounded-full px-1.5 text-[10.5px]"
            >
              {data.footerChip.label}
            </StatusChip>
          ) : data.footer ? (
            <span className="truncate">{data.footer}</span>
          ) : null}
          {data.rightFooter ? (
            <span className="ms-auto shrink-0 tabular-nums text-muted-foreground">{data.rightFooter}</span>
          ) : null}
        </span>
      ) : null}
    </button>
  )
}

const EDGE_COLORS: Record<FlowTone, string> = {
  primary: 'var(--primary)',
  ok: 'rgb(16 185 129)',
  warn: 'rgb(217 119 6)',
  neutral: 'var(--border)',
}

const PILL_CLASSES: Record<FlowTone, string> = {
  primary: 'border-primary/40 bg-accent text-primary',
  ok: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  warn: 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300',
  neutral: 'border-border bg-card text-muted-foreground',
}

function RoutineEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  data,
}: EdgeProps<RoutineFlowEdge>) {
  const [path, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    curvature: 0.28,
  })
  const tone = data?.tone ?? 'neutral'
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        style={{ stroke: EDGE_COLORS[tone], strokeWidth: 1.6 }}
      />
      {data?.label ? (
        <EdgeLabelRenderer>
          <div
            className={cn(
              'pointer-events-none absolute z-10 whitespace-nowrap rounded-full border px-1.5 py-0.5 text-[10.5px] font-medium',
              PILL_CLASSES[tone],
            )}
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
          >
            {data.label}
          </div>
        </EdgeLabelRenderer>
      ) : null}
    </>
  )
}

const NODE_TYPES = { routine: RoutineNode }
const EDGE_TYPES = { routine: RoutineEdge }

export function RoutineFlow({
  model,
  selectedId,
  onSelect,
  title,
  hint,
  headerRight,
  legendHint,
  showControls = true,
  showMiniMap = true,
  heightClass = 'h-[440px]',
  testId = 'routine-flow',
}: {
  model: RoutineFlowModel
  selectedId: string | null
  onSelect: (id: string | null) => void
  title?: string
  hint?: string
  headerRight?: ReactNode
  legendHint?: string
  showControls?: boolean
  showMiniMap?: boolean
  heightClass?: string
  testId?: string
}) {
  const { t } = useTranslation()
  const nodes = useMemo(
    () =>
      model.nodes.map((node) => ({
        ...node,
        selected: node.id === selectedId,
        data: { ...node.data, selected: node.id === selectedId, onSelect: (id: string) => onSelect(id) },
      })),
    [model.nodes, selectedId, onSelect],
  )
  const edges = useMemo(
    () =>
      model.edges.map((edge) => {
        const tone = edge.data?.tone ?? 'neutral'
        return {
          ...edge,
          markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14, color: EDGE_COLORS[tone] },
        }
      }),
    [model.edges],
  )

  return (
    <section
      className="relative overflow-hidden rounded-[14px] border border-border bg-background"
      aria-label={title ?? t('routines.flow.title', 'How it runs')}
      data-testid={testId}
    >
      <div className="flex h-[42px] items-center gap-2 border-b border-border bg-card px-3.5">
        <Layers className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="truncate text-[12.5px] font-medium text-foreground">
          {title ?? t('routines.flow.title', 'How it runs')}
        </span>
        {hint ? <span className="hidden truncate text-[11.5px] text-muted-foreground sm:inline">{hint}</span> : null}
        {headerRight ? <div className="ms-auto flex shrink-0 items-center gap-1.5">{headerRight}</div> : null}
      </div>

      <div className={cn('relative w-full', heightClass)}>
        <div
          className="pointer-events-none absolute inset-x-5 top-2.5 z-10 grid grid-cols-3 text-[10px] font-medium uppercase tracking-[0.07em] text-muted-foreground/80"
          aria-hidden="true"
        >
          <span>{t('routines.lane.when', 'When')}</span>
          <span className="text-center">{t('routines.lane.do', 'Do')}</span>
          <span className="text-end">{t('routines.lane.then', 'Then')}</span>
        </div>
        <div className="absolute inset-0">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={NODE_TYPES}
            edgeTypes={EDGE_TYPES}
            nodesDraggable={false}
            nodesConnectable={false}
            elementsSelectable={false}
            fitView
            fitViewOptions={{ padding: 0.18 }}
            minZoom={0.25}
            maxZoom={1.4}
            zoomOnScroll={false}
            zoomOnDoubleClick={false}
            onNodeClick={(_, node) => onSelect(node.id)}
            onPaneClick={() => onSelect(null)}
            proOptions={{ hideAttribution: true }}
            className="routines-flow"
          >
            {showControls ? <Controls showInteractive={false} position="bottom-left" /> : null}
            {showMiniMap ? (
              <MiniMap
                position="bottom-right"
                pannable={false}
                zoomable={false}
                nodeColor={(node) => {
                  const tone = (node.data as FlowNodeData | undefined)?.tone ?? 'neutral'
                  if (tone === 'primary') return 'var(--primary)'
                  if (tone === 'ok') return 'rgb(16 185 129)'
                  if (tone === 'warn') return 'rgb(217 119 6)'
                  return 'var(--muted-foreground)'
                }}
                className="!m-2 !hidden !h-[62px] !w-[104px] sm:!block"
              />
            ) : null}
          </ReactFlow>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border px-3.5 py-2 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-[2px] bg-primary" aria-hidden="true" />
          {t('routines.flow.legendTrigger', 'Trigger')}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-[2px] bg-muted-foreground" aria-hidden="true" />
          {t('routines.flow.legendAgent', 'Assistant step')}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-[2px] bg-emerald-500" aria-hidden="true" />
          {t('routines.flow.legendAuto', 'Runs by itself')}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-[2px] bg-amber-500" aria-hidden="true" />
          {t('routines.flow.legendWait', 'Waits in Inbox')}
        </span>
        {legendHint ? <span className="ms-auto">{legendHint}</span> : null}
      </div>
    </section>
  )
}
