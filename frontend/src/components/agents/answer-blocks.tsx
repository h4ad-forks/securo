/* eslint-disable react-refresh/only-export-components -- the parser/renderer
   functions share the block schemas and validation with these components. */
import { memo, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Database } from 'lucide-react'
import { useDisplayLocale } from '@/hooks/use-display-locale'
import { formatCurrency, ltrAmount } from '@/lib/format'
import { cn } from '@/lib/utils'

/**
 * Custom fenced blocks for assistant answers:
 *
 *   ```securo-stats
 *   { "items": [{ "label": "...", "value": "...", "note": "...", "tone": "neutral"|"up"|"down" }] }
 *   ```
 *
 *   ```securo-bars
 *   { "title": "...", "aria_label": "...", "currency": "BRL", "data": [{ "name": "...", "value": 12.5 }] }
 *   ```
 *
 *   ```securo-source
 *   From 14 transactions in Dining · 1–30 Nov 2026
 *   ```
 *
 *   ```securo-followups
 *   { "items": ["Break it down by month", "Compare with my dining budget"] }
 *   ```
 *
 * Bodies are validated here. A block with invalid JSON or an invalid shape
 * returns `fallback` so Markdown keeps showing the raw code block, and a
 * message never breaks because the model emitted something unexpected.
 */

export type StatTone = 'neutral' | 'up' | 'down'

export interface StatItem {
  label: string
  value: string
  note?: string
  tone?: StatTone
}

export interface StatsSpec {
  items: StatItem[]
}

export interface BarItem {
  name: string
  value: number
}

export interface BarsSpec {
  title?: string
  ariaLabel?: string
  currency?: string
  data: BarItem[]
}

export interface FollowUpsSpec {
  items: string[]
}

export const MAX_STAT_ITEMS = 4
export const MAX_BARS = 8
export const MAX_SOURCE_LENGTH = 300
export const MAX_FOLLOW_UP_ITEMS = 3
export const MAX_FOLLOW_UP_LENGTH = 120

const MAX_STAT_LABEL = 80
const MAX_STAT_VALUE = 80
const MAX_STAT_NOTE = 120
const MAX_BAR_NAME = 80
const MAX_BARS_TITLE = 120
const MAX_BARS_ARIA = 200
const MAX_CURRENCY = 8

function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const text = value.replace(/\s+/g, ' ').trim()
  if (!text) return null
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

function parseObject(raw: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    return parsed as Record<string, unknown>
  } catch {
    return null
  }
}

/** Parse a `securo-stats` body, or null when the shape is not usable. */
export function parseStatsSpec(raw: string): StatsSpec | null {
  const obj = parseObject(raw)
  if (!obj || !Array.isArray(obj.items)) return null

  const items: StatItem[] = []
  for (const entry of obj.items) {
    if (items.length >= MAX_STAT_ITEMS) break
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    const record = entry as Record<string, unknown>
    const label = cleanText(record.label, MAX_STAT_LABEL)
    const value = cleanText(record.value, MAX_STAT_VALUE)
    if (!label || !value) continue
    const note = cleanText(record.note, MAX_STAT_NOTE) ?? undefined
    const tone: StatTone =
      record.tone === 'up' || record.tone === 'down' ? record.tone : 'neutral'
    items.push({ label, value, note, tone })
  }

  return items.length > 0 ? { items } : null
}

/** Parse a `securo-bars` body, or null when the shape is not usable. */
export function parseBarsSpec(raw: string): BarsSpec | null {
  const obj = parseObject(raw)
  if (!obj || !Array.isArray(obj.data)) return null

  const title = cleanText(obj.title, MAX_BARS_TITLE) ?? undefined
  const ariaLabel = cleanText(obj.aria_label, MAX_BARS_ARIA) ?? undefined
  const currencyText = cleanText(obj.currency, MAX_CURRENCY)
  const currency =
    currencyText && /^[A-Za-z]{3}$/.test(currencyText) ? currencyText : undefined

  const data: BarItem[] = []
  for (const entry of obj.data.slice(0, 500)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    const record = entry as Record<string, unknown>
    const name = cleanText(record.name, MAX_BAR_NAME)
    const value = record.value
    if (!name || typeof value !== 'number' || !Number.isFinite(value) || value <= 0) continue
    data.push({ name, value })
  }

  data.sort((a, b) => b.value - a.value)
  const limited = data.slice(0, MAX_BARS)
  if (limited.length === 0) return null

  return { title, ariaLabel, currency, data: limited }
}

/** Trim and collapse a `securo-source` body. Null when there is nothing to show. */
export function normalizeSourceText(raw: string): string | null {
  if (typeof raw !== 'string') return null
  const text = raw.replace(/\s+/g, ' ').trim()
  if (!text) return null
  return text.length > MAX_SOURCE_LENGTH ? `${text.slice(0, MAX_SOURCE_LENGTH - 1)}…` : text
}

/**
 * Parse a `securo-followups` body. Null means the body is not valid JSON or
 * has the wrong shape (so Markdown keeps the raw code block). An empty list
 * returns `{ items: [] }` so the caller can render nothing instead of a block.
 */
export function parseFollowUps(raw: string): FollowUpsSpec | null {
  const obj = parseObject(raw)
  if (!obj || !Array.isArray(obj.items)) return null
  if (obj.items.length === 0) return { items: [] }

  const items: string[] = []
  for (const entry of obj.items.slice(0, MAX_FOLLOW_UP_ITEMS)) {
    if (typeof entry !== 'string') return null
    const text = cleanText(entry, MAX_FOLLOW_UP_LENGTH)
    if (!text) return null
    items.push(text)
  }
  return { items }
}

const TONE_CLASS: Record<StatTone, string> = {
  neutral: 'text-muted-foreground',
  up: 'text-rose-700 dark:text-rose-400',
  down: 'text-emerald-700 dark:text-emerald-400',
}

export interface StatRowProps {
  items: StatItem[]
}

function statColumns(count: number): number {
  if (count <= 1) return 1
  return count === 3 ? 3 : 2
}

function statCellClass(index: number, columns: number): string {
  if (columns === 1) return 'min-w-0'
  const classes = ['min-w-0', 'sm:pe-4']
  if (index > 0) classes.push('border-t', 'border-border', 'pt-3')
  if (index >= columns) {
    classes.push('sm:border-t', 'sm:border-border', 'sm:pt-3')
  } else if (index > 0) {
    classes.push('sm:border-t-0', 'sm:pt-0')
  }
  if (index % columns === 0) {
    classes.push('sm:ps-0')
  } else {
    classes.push('sm:border-s', 'sm:border-border', 'sm:ps-4')
  }
  return classes.join(' ')
}

function StatRowImpl({ items }: StatRowProps) {
  const visible = items.slice(0, MAX_STAT_ITEMS)
  if (visible.length === 0) return null
  const columns = statColumns(visible.length)
  const gridClass =
    columns === 3 ? 'sm:grid-cols-3' : columns === 2 ? 'sm:grid-cols-2' : ''

  return (
    <dl
      className={cn(
        'mt-[18px] mb-4 grid grid-cols-1 border-y border-border py-3.5',
        gridClass,
      )}
    >
      {visible.map((item, index) => {
        const tone = item.tone ?? 'neutral'
        return (
          <div key={`${item.label}-${index}`} className={statCellClass(index, columns)}>
            <dt className="text-[11.5px] leading-snug text-muted-foreground">{item.label}</dt>
            <dd className="mt-0.5 text-[21px] font-semibold leading-tight tracking-tight tabular-nums text-foreground">
              {item.value}
            </dd>
            {item.note ? (
              <dd className={cn('mt-0.5 text-[11.5px] leading-snug', TONE_CLASS[tone])}>
                {item.note}
              </dd>
            ) : null}
          </div>
        )
      })}
    </dl>
  )
}

/** Typographic figures between hairline rules, no cards inside prose. */
export const StatRow = memo(
  StatRowImpl,
  (prev, next) => JSON.stringify(prev.items) === JSON.stringify(next.items),
)

function formatBarAmount(value: number, currency: string | undefined, locale: string): string {
  if (currency) return formatCurrency(value, currency, locale)
  try {
    return ltrAmount(new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value))
  } catch {
    return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value)
  }
}

export interface InlineBarsProps {
  title?: string
  ariaLabel?: string
  currency?: string
  data: BarItem[]
}

function InlineBarsImpl({ title, ariaLabel, currency, data }: InlineBarsProps) {
  const locale = useDisplayLocale()
  const rows = data
    .filter(
      (item) =>
        typeof item?.name === 'string' &&
        item.name.trim().length > 0 &&
        typeof item.value === 'number' &&
        Number.isFinite(item.value) &&
        item.value > 0,
    )
    .slice()
    .sort((a, b) => b.value - a.value)
    .slice(0, MAX_BARS)

  if (rows.length === 0) return null
  const max = rows[0].value

  return (
    <div className="mt-3.5 mb-2">
      {title ? (
        <div className="mb-2 text-[13px] font-semibold leading-snug text-foreground">{title}</div>
      ) : null}
      <ul aria-label={ariaLabel} className="flex flex-col gap-2">
        {rows.map((item, index) => {
          const percent = max > 0 ? (item.value / max) * 100 : 0
          return (
            <li
              key={`${item.name}-${index}`}
              className="grid grid-cols-[minmax(0,6.5rem)_minmax(0,1fr)_5.75rem] items-center gap-2 text-[13px] sm:grid-cols-[minmax(0,8rem)_minmax(0,1fr)_6.5rem] sm:gap-3"
            >
              <span className="min-w-0 truncate leading-snug text-muted-foreground">
                {item.name.trim()}
              </span>
              <span aria-hidden="true" className="block h-2 overflow-hidden rounded-full bg-muted">
                <span
                  className="block h-full min-w-0.5 rounded-full bg-primary opacity-90"
                  style={{ width: `${percent}%` }}
                />
              </span>
              <span className="whitespace-nowrap text-end leading-snug tabular-nums text-foreground">
                {formatBarAmount(item.value, currency, locale)}
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** Ranked horizontal bars, each proportional to the largest value. */
export const InlineBars = memo(
  InlineBarsImpl,
  (prev, next) =>
    prev.title === next.title &&
    prev.ariaLabel === next.ariaLabel &&
    prev.currency === next.currency &&
    JSON.stringify(prev.data) === JSON.stringify(next.data),
)

export interface SourceLineProps {
  text: string
}

function SourceLineImpl({ text }: SourceLineProps) {
  const clean = normalizeSourceText(text)
  if (!clean) return null
  return (
    <div className="mt-2.5 flex items-center gap-1.5 text-xs text-muted-foreground">
      <Database aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="min-w-0">{clean}</span>
    </div>
  )
}

/** Quiet provenance line under an answer. Informational, not a control. */
export const SourceLine = memo(
  SourceLineImpl,
  (prev, next) => prev.text === next.text,
)

export interface FollowUpChipsProps {
  items: string[]
  onFollowUp?: (prompt: string) => void
}

function FollowUpChipsImpl({ items, onFollowUp }: FollowUpChipsProps) {
  const { t } = useTranslation()
  const visible = items
    .map((item) => cleanText(item, MAX_FOLLOW_UP_LENGTH))
    .filter((item): item is string => Boolean(item))
    .slice(0, MAX_FOLLOW_UP_ITEMS)
  if (visible.length === 0) return null

  return (
    <div
      role="group"
      aria-label={t('agents.workspace.timeline.followUps', {
        defaultValue: 'Suggested follow-ups',
      })}
      className="mt-3 flex flex-wrap gap-1.5"
    >
      {visible.map((item, index) => (
        <button
          key={`${item}-${index}`}
          type="button"
          onClick={() => onFollowUp?.(item)}
          disabled={!onFollowUp}
          className="inline-flex min-h-11 max-w-full items-center rounded-lg border border-border bg-transparent px-2.5 py-2 text-start text-xs font-medium leading-snug break-words text-muted-foreground transition-colors motion-reduce:transition-none hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 sm:min-h-8 sm:py-1"
        >
          {item}
        </button>
      ))}
    </div>
  )
}

/** Suggested next questions from the model, as quiet outline chips. */
export const FollowUpChips = memo(
  FollowUpChipsImpl,
  (prev, next) =>
    prev.onFollowUp === next.onFollowUp &&
    prev.items.length === next.items.length &&
    prev.items.every((item, index) => item === next.items[index]),
)

export type FencedBlockOutcome =
  | { kind: 'block'; node: ReactNode }
  | { kind: 'fallback' }
  | { kind: 'empty' }

/**
 * Turn a fenced answer block into its node, or report that it must stay a code
 * block (`fallback`) or render nothing (`empty`). Returns null for languages
 * this module does not handle.
 */
export function renderFencedAnswerBlock(
  language: string | undefined,
  raw: string,
  onFollowUp?: (prompt: string) => void,
): FencedBlockOutcome | null {
  switch (language) {
    case 'securo-stats': {
      const spec = parseStatsSpec(raw)
      return spec
        ? { kind: 'block', node: <StatRow items={spec.items} /> }
        : { kind: 'fallback' }
    }
    case 'securo-bars': {
      const spec = parseBarsSpec(raw)
      return spec
        ? {
            kind: 'block',
            node: (
              <InlineBars
                title={spec.title}
                ariaLabel={spec.ariaLabel}
                currency={spec.currency}
                data={spec.data}
              />
            ),
          }
        : { kind: 'fallback' }
    }
    case 'securo-source': {
      const text = normalizeSourceText(raw)
      return text
        ? { kind: 'block', node: <SourceLine text={text} /> }
        : { kind: 'empty' }
    }
    case 'securo-followups': {
      const spec = parseFollowUps(raw)
      if (!spec) return { kind: 'fallback' }
      if (spec.items.length === 0) return { kind: 'empty' }
      return {
        kind: 'block',
        node: <FollowUpChips items={spec.items} onFollowUp={onFollowUp} />,
      }
    }
    default:
      return null
  }
}
