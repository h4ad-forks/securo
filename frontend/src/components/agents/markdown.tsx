import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { cn } from '@/lib/utils'
import { Component, isValidElement, memo, type ReactNode } from 'react'
import { AgentChart, type ChartSpec } from '@/components/agents/agent-chart'
import { renderFencedAnswerBlock } from '@/components/agents/answer-blocks'
import { ChatLink } from '@/components/agents/app-link'

type NodeProps = { children?: ReactNode }


/**
 * Render a special fence in place of its code block. `undefined` keeps the
 * regular code block (unknown language, invalid JSON or invalid shape); null
 * renders nothing (an empty `securo-source` line).
 */
function fencedBlockIn(
  children: ReactNode,
  onFollowUp?: (prompt: string) => void,
): ReactNode | undefined {
  if (!isValidElement<{ className?: string; children?: ReactNode }>(children)) return undefined
  const className = children.props.className
  if (typeof className !== 'string' || !className.startsWith('language-')) return undefined
  const language = className.slice('language-'.length)
  const raw = String(children.props.children ?? '').trim()

  if (language === 'securo-chart') {
    try {
      const spec = JSON.parse(raw) as ChartSpec
      return (
        <BlockErrorBoundary raw={raw}>
          <AgentChart spec={spec} />
        </BlockErrorBoundary>
      )
    } catch {
      return undefined
    }
  }

  const outcome = renderFencedAnswerBlock(language, raw, onFollowUp)
  if (!outcome) return undefined
  if (outcome.kind === 'fallback') return undefined
  if (outcome.kind === 'empty') return null
  return <BlockErrorBoundary raw={raw}>{outcome.node}</BlockErrorBoundary>
}

interface Props {
  children: string
  className?: string
  onFollowUp?: (prompt: string) => void
}

/**
 * Tailwind-styled GFM markdown for chat messages.
 *
 * Deliberately conservative: no raw HTML, no images; links to other sites
 * open in a new tab with rel=noopener, links inside Securo open in place. Sized to feel right inside the chat bubble — not
 * a documentation page.
 *
 * Wrapped in React.memo at the bottom so static assistant messages
 * (including embedded `securo-chart` blocks) don't re-render on every
 * keystroke in the chat input — they were causing Recharts to fully
 * reanimate per character typed.
 */
function _Markdown({ children, className, onFollowUp }: Props) {
  return (
    <div className={cn('text-sm leading-relaxed [&>:first-child]:mt-0 [&>:last-child]:mb-0', className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          p: ({ children }: NodeProps) => <p className="my-2 whitespace-pre-wrap">{children}</p>,
          ul: ({ children }: NodeProps) => <ul className="my-2 list-disc ps-5 space-y-0.5">{children}</ul>,
          ol: ({ children }: NodeProps) => <ol className="my-2 list-decimal ps-5 space-y-0.5">{children}</ol>,
          li: ({ children }: NodeProps) => <li className="marker:text-muted-foreground/70">{children}</li>,
          h1: ({ children }: NodeProps) => <h1 className="text-base font-bold mt-3 mb-1.5">{children}</h1>,
          h2: ({ children }: NodeProps) => <h2 className="text-[15px] font-semibold mt-3 mb-1.5">{children}</h2>,
          h3: ({ children }: NodeProps) => <h3 className="text-sm font-semibold mt-2.5 mb-1">{children}</h3>,
          h4: ({ children }: NodeProps) => <h4 className="text-sm font-semibold mt-2 mb-1">{children}</h4>,
          strong: ({ children }: NodeProps) => <strong className="font-semibold">{children}</strong>,
          em: ({ children }: NodeProps) => <em className="italic">{children}</em>,
          del: ({ children }: NodeProps) => <del className="opacity-70">{children}</del>,
          blockquote: ({ children }: NodeProps) => (
            <blockquote className="border-s-2 border-border ps-3 italic text-muted-foreground my-2">
              {children}
            </blockquote>
          ),
          a: ChatLink,
          // Never let model output load a remote image: an <img> would fetch
          // the URL on render and leak the reader's address. Keep the alt
          // text as plain prose instead.
          img: ({ alt }: { alt?: string }) =>
            alt ? <span className="text-muted-foreground">{alt}</span> : null,
          hr: () => <hr className="my-3 border-border" />,
          table: ({ children }: NodeProps) => (
            <div className="my-3.5 overflow-x-auto">
              <table className="w-full border-collapse text-[13px]">{children}</table>
            </div>
          ),
          thead: ({ children }: NodeProps) => <thead>{children}</thead>,
          tbody: ({ children }: NodeProps) => (
            <tbody className="[&>tr:last-child>td]:border-b-0">{children}</tbody>
          ),
          th: ({ children }: NodeProps) => (
            <th className="whitespace-nowrap border-b border-border px-2 py-1.5 text-start text-[11.5px] font-medium text-muted-foreground last:text-end last:tabular-nums">
              {children}
            </th>
          ),
          td: ({ children }: NodeProps) => (
            <td className="whitespace-nowrap border-b border-border px-2 py-2 align-top text-muted-foreground last:text-end last:tabular-nums [&_strong]:font-medium [&_strong]:text-foreground">
              {children}
            </td>
          ),
          code: ({ className, children, ...props }: NodeProps & { className?: string }) => {
            const isFenced = typeof className === 'string' && className.startsWith('language-')
            if (isFenced) {
              return (
                <code className={cn('font-mono text-xs', className)} {...props}>
                  {children}
                </code>
              )
            }
            return (
              <code
                className="rounded border border-border/60 bg-background/60 px-1.5 py-0.5 text-[11.5px] font-mono"
                {...props}
              >
                {children}
              </code>
            )
          },
          // A `securo-chart`, `securo-stats`, `securo-bars`, `securo-source`
          // or `securo-followups` fence is drawn in place of the code block
          // rather than inside it: in the <pre> it took the block's frame,
          // padding, monospace font and whitespace on top of its own. A body
          // that isn't valid JSON or does not have the right shape stays a
          // code block, so the user still sees what the model emitted.
          pre: ({ children }: NodeProps) => {
            const block = fencedBlockIn(children, onFollowUp)
            if (block !== undefined) return block
            return (
              <pre className="my-2 overflow-x-auto rounded-md border bg-background/60 p-3 text-xs leading-snug">
                {children}
              </pre>
            )
          },
          input: ({ checked, type }: { checked?: boolean; type?: string }) => {
            // GFM task lists.
            if (type === 'checkbox') {
              return (
                <input
                  type="checkbox"
                  checked={!!checked}
                  readOnly
                  className="me-1.5 align-middle accent-primary"
                />
              )
            }
            return null
          },
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  )
}

/** Memoized export — keystrokes in the chat input force the parent to
 *  re-render, but assistant messages don't change, so we skip rendering
 *  them entirely when `children`/`className` are referentially the
 *  same. Critical for chats that contain a recharts figure (Recharts
 *  treats new prop refs as new data and re-runs its enter animations). */
export const Markdown = memo(_Markdown, (prev, next) =>
  prev.children === next.children &&
  prev.className === next.className &&
  prev.onFollowUp === next.onFollowUp,
)


interface BlockBoundaryProps {
  children: ReactNode
  raw: string
}

interface BlockBoundaryState {
  hasError: boolean
}

/** Recharts can throw inside its layout effects (e.g. legend dispatcher
 *  hitting "Maximum update depth exceeded" in tight panel widths). A
 *  thrown error in a chart or answer block should NOT take the whole chat
 *  down: degrade to a code block so the user still sees the JSON the
 *  model produced. */
class BlockErrorBoundary extends Component<BlockBoundaryProps, BlockBoundaryState> {
  state: BlockBoundaryState = { hasError: false }

  static getDerivedStateFromError(): BlockBoundaryState {
    return { hasError: true }
  }

  render() {
    if (!this.state.hasError) return this.props.children
    return (
      <pre className="my-3 rounded-md border border-border bg-muted/40 p-3 text-[11px] leading-snug font-mono overflow-x-auto whitespace-pre-wrap">
        {this.props.raw}
      </pre>
    )
  }
}
