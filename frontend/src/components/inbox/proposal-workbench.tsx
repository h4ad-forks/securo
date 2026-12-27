import type { TFunction } from 'i18next'
import { ArrowRight, CircleCheck, Clock, Info, Shield, TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Account, Category } from '@/types'
import type { InboxItem } from '@/lib/api'
import { formatCurrency, formatSignedAmount } from '@/lib/format'
import { cn } from '@/lib/utils'
import { ProposalChanges } from '@/components/agents/proposal-changes'
import {
  asNumber,
  asRecord,
  asString,
  buildProposalRows,
  canUseProposalChanges,
  formatDateValue,
  formatFieldValue,
  localeFor,
  payloadEvidenceLines,
  payloadReasons,
  proposalAffected,
  proposalAffectedCount,
  proposalCurrency,
  proposalDataForChanges,
  proposalParts,
  proposalPayload,
  proposalTargetCategoryName,
  type AffectedTransaction,
  type FormatContext,
  type JsonRecord,
} from './helpers'
import { DetailList, DetailRow, JsonDisclosure, QuietRow, ReasonList, SectionHeading } from './primitives'

interface ProposalWorkbenchProps {
  item: InboxItem
  categories: Category[]
  accounts: Account[]
}

function panelTitle(kind: string, t: ReturnType<typeof useTranslation>['t']): string {
  if (kind.includes('rule')) return t('inbox.panel.rule', 'The rule')
  if (kind.includes('routine')) return t('inbox.panel.routine', 'The change')
  if (kind.includes('budget')) return t('inbox.panel.budget', 'The change')
  if (kind === 'categorize') return t('inbox.panel.categories', 'Suggested categories')
  return t('inbox.panel.change', 'The change')
}

export function ProposalWorkbench({ item, categories, accounts }: ProposalWorkbenchProps) {
  const { t, i18n } = useTranslation()
  const lang = i18n.resolvedLanguage ?? i18n.language
  const locale = localeFor(lang)
  const p = proposalPayload(item)
  const kind = asString(p.kind) ?? item.kind
  const parts = proposalParts(p)
  const currency = proposalCurrency(p, parts)
  const ctx: FormatContext = {
    t,
    lang,
    locale,
    currency,
    categories,
    accounts,
    conditionsOp: asString(p.conditions_op) ?? 'and',
  }
  const rows = buildProposalRows(p, { ...ctx, parts })
  const reasons = payloadReasons(p)
  const evidence = payloadEvidenceLines(p, t, ctx)

  if (kind === 'categorize') {
    return (
      <CategorizeBody
        p={p}
        ctx={ctx}
        categories={categories}
        reasons={reasons}
        evidence={evidence}
      />
    )
  }

  const usesProposalChanges = canUseProposalChanges(kind)
  const changeData = usesProposalChanges ? proposalDataForChanges(kind, p) : null
  const targetCategory = kind.includes('rule') || kind.includes('budget')
    ? proposalTargetCategoryName(p, categories)
    : null
  const targetCategoryObject = targetCategory
    ? categories.find((category) => category.name === targetCategory) ?? null
    : null

  const isRule = kind.includes('rule')
  const isBudget = kind.includes('budget')
  const isRoutine = kind.includes('routine')
  const isCreateRoutine = kind === 'create_routine'
  const isUpdateRoutine = kind === 'update_routine'

  const matchesRaw = p.matches ?? p.preview ?? (isRule ? p.transactions : undefined)
  const matches = Array.isArray(matchesRaw) ? matchesRaw.map((entry) => asRecord(entry)) : []

  const historyRaw = p.history
  const history = Array.isArray(historyRaw) ? historyRaw.map((entry) => asRecord(entry)) : []

  return (
    <div className="flex flex-col gap-[18px]">
      <section
        aria-label={panelTitle(kind, t)}
        className="flex flex-col gap-3 rounded-2xl border border-amber-500/30 bg-card p-3.5 shadow-sm"
      >
        <div className="flex min-h-6 flex-wrap items-center gap-2 px-0.5">
          <h2 className="text-[13.5px] font-semibold tracking-tight text-foreground">
            {panelTitle(kind, t)}
          </h2>
          {targetCategory && (
            <span className="ms-auto inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2 py-0.5 text-[11.5px] font-medium text-foreground">
              <span
                aria-hidden="true"
                className="size-2 shrink-0 rounded-full bg-primary"
                style={targetCategoryObject?.color ? { backgroundColor: targetCategoryObject.color } : undefined}
              />
              {targetCategory}
            </span>
          )}
        </div>

        {changeData ? (
          <ProposalChanges data={changeData} />
        ) : rows.length > 0 ? (
          <DetailList label={panelTitle(kind, t)}>
            {rows.map((row, index) => (
              <DetailRow
                key={`${row.label}-${index}`}
                label={row.label}
                before={row.before}
                after={row.after}
                stacked={row.after.length > 48 || (row.before?.length ?? 0) > 28}
              />
            ))}
          </DetailList>
        ) : (
          <p className="px-0.5 text-[12.5px] leading-relaxed text-muted-foreground">
            {t('inbox.panel.noDetails', 'No extra details were included with this proposal.')}
          </p>
        )}

        {isRoutine && isUpdateRoutine && (
          <div className="flex items-start gap-2.5 rounded-xl border border-border bg-background/60 px-3 py-2.5">
            <span
              aria-hidden="true"
              className="grid size-6 shrink-0 place-items-center rounded-md bg-primary/10 text-primary"
            >
              <Shield className="size-3.5" />
            </span>
            <p className="text-[12px] leading-relaxed text-muted-foreground">
              {t(
                'inbox.routine.ownerNote',
                'Applying as yourself makes you the owner, because the routine then runs on your access.',
              )}
            </p>
          </div>
        )}

        {isRoutine && isCreateRoutine && (
          <p className="px-0.5 text-[11.5px] leading-relaxed text-muted-foreground">
            {t('inbox.routine.createNote', 'Nothing is scheduled until you create it.')}
          </p>
        )}

        {isBudget && (
          <p className="px-0.5 text-[11.5px] leading-relaxed text-muted-foreground">
            {t('inbox.budget.note', 'You can edit or remove the budget after applying.')}
          </p>
        )}

        {isRule && (
          <p className="px-0.5 text-[11.5px] leading-relaxed text-muted-foreground">
            {t('inbox.rule.note', 'You can edit or remove the rule later in Rules.')}
          </p>
        )}
      </section>

      {isBudget && history.length > 0 && (
        <BudgetHistorySection history={history} ctx={ctx} />
      )}

      {isRule && matches.length > 0 && (
        <RuleMatchesSection matches={matches} ctx={ctx} targetCategory={targetCategory} />
      )}

      {isRoutine && !isCreateRoutine && (
        <RoutineSummary item={item} p={p} ctx={ctx} />
      )}

      <ReasonList
        title={t('inbox.reasons.title', 'Why this was proposed')}
        reasons={reasons}
        evidence={evidence}
      />

      {isRule && (
        <QuietRow icon={<Info />} title={t('inbox.rule.whatHappens', 'What happens on apply')}>
          {t(
            'inbox.rule.applyNote',
            'The rule starts with the next transaction. Past transactions are not changed.',
          )}
        </QuietRow>
      )}

      <JsonDisclosure value={item.payload} />
    </div>
  )
}

function CategorizeBody({
  p,
  ctx,
  categories,
  reasons,
  evidence,
}: {
  p: JsonRecord
  ctx: FormatContext
  categories: Category[]
  reasons: string[]
  evidence: string[]
}) {
  const { t } = useTranslation()
  const { locale } = ctx
  const affected = proposalAffected(p, ctx.currency, categories)
  const targetName =
    proposalTargetCategoryName(p, categories) ??
    t('inbox.categorize.targetFallback', 'Suggested category')
  const targetCategory = categories.find((category) => category.name === targetName) ?? null
  const count = proposalAffectedCount(p, affected) ?? affected.length
  const toCheck = affected.filter(
    (entry) => entry.confidence !== null && entry.confidence < 80,
  ).length

  return (
    <div className="flex flex-col gap-[18px]">
      <section
        aria-label={t('inbox.panel.categories', 'Suggested categories')}
        className="rounded-2xl border border-amber-500/30 bg-card p-3.5 shadow-sm"
      >
        <div className="mb-2 flex min-h-6 flex-wrap items-center gap-2 px-0.5">
          <h2 className="text-[13.5px] font-semibold tracking-tight text-foreground">
            {t('inbox.panel.categories', 'Suggested categories')}
          </h2>
          {count > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/50 px-2 py-0.5 text-[11.5px] font-medium text-muted-foreground">
              <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
              {t('inbox.categorize.count', {
                count,
                defaultValue: '{{count}} transactions',
              })}
            </span>
          )}
          {toCheck > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11.5px] font-medium text-amber-800 dark:text-amber-300">
              <TriangleAlert className="size-3" aria-hidden="true" />
              {t('inbox.categorize.toCheck', {
                count: toCheck,
                defaultValue: '{{count}} to check',
              })}
            </span>
          )}
        </div>

        {affected.length === 0 ? (
          <p className="px-0.5 text-[12.5px] leading-relaxed text-muted-foreground">
            {t('inbox.categorize.empty', 'No affected transactions were listed with this proposal.')}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border bg-background/60">
            <table className="w-full border-collapse text-[12.5px]">
              <caption className="sr-only">
                {t('inbox.categorize.caption', 'Transactions with suggested categories')}
              </caption>
              <thead>
                <tr className="border-b border-border text-[11px] text-muted-foreground">
                  <th scope="col" className="px-3 py-2 text-start font-medium">
                    {t('inbox.categorize.colTransaction', 'Transaction')}
                  </th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">
                    {t('inbox.categorize.colDate', 'Date')}
                  </th>
                  <th scope="col" className="px-3 py-2 text-end font-medium">
                    {t('inbox.categorize.colAmount', 'Amount')}
                  </th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">
                    {t('inbox.categorize.colCategory', 'Category')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {affected.map((entry, index) => (
                  <AffectedTransactionRow
                    key={entry.id ?? `${entry.description}-${index}`}
                    entry={entry}
                    targetName={targetName}
                    targetColor={targetCategory?.color ?? null}
                    locale={locale}
                    t={t}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}

        <QuietRow
          className="mt-3"
          icon={<Info />}
          title={t('inbox.categorize.whatHappens', 'What happens when you apply')}
        >
          {t(
            'inbox.categorize.applyNote',
            'Each transaction gets the category shown. The choice is remembered for next time.',
          )}
        </QuietRow>
      </section>

      <ReasonList
        title={t('inbox.reasons.whyHere', 'Why these are here')}
        reasons={reasons}
        evidence={evidence}
      />

      <JsonDisclosure value={p} />
    </div>
  )
}

function AffectedTransactionRow({
  entry,
  targetName,
  targetColor,
  locale,
  t,
}: {
  entry: AffectedTransaction
  targetName: string
  targetColor: string | null
  locale: string
  t: TFunction
}) {
  const low = entry.confidence !== null && entry.confidence < 80
  const date = formatDateValue(entry.date, locale)
  const amount =
    entry.amount !== null
      ? formatSignedAmount(
          Math.abs(entry.amount),
          entry.type === 'credit' ? 'credit' : 'debit',
          entry.currency,
          locale,
        )
      : t('inbox.detail.missing', '-')
  return (
    <tr className={cn('border-b border-border last:border-b-0', low && 'bg-amber-500/5')}>
      <td className="px-3 py-2.5 align-middle">
        <div className="font-medium leading-snug text-foreground">{entry.description}</div>
        {entry.confidence !== null && (
          <div className="mt-0.5 text-[11px] text-muted-foreground">
            {low
              ? t('inbox.categorize.confidenceLow', {
                  confidence: entry.confidence,
                  defaultValue: '{{confidence}}% confident',
                })
              : t('inbox.categorize.confidence', {
                  confidence: entry.confidence,
                  defaultValue: '{{confidence}}% confident',
                })}
          </div>
        )}
      </td>
      <td className="whitespace-nowrap px-3 py-2.5 align-middle text-muted-foreground">
        {date ?? t('inbox.detail.missing', '-')}
      </td>
      <td className="whitespace-nowrap px-3 py-2.5 text-end align-middle font-medium tabular-nums text-foreground">
        {amount}
      </td>
      <td className="px-3 py-2.5 align-middle">
        <div className="flex flex-wrap items-center gap-1.5">
          {entry.currentCategory && entry.currentCategory !== targetName && (
            <>
              <span className="text-muted-foreground">{entry.currentCategory}</span>
              <ArrowRight className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
            </>
          )}
          <span className="inline-flex items-center gap-1.5 rounded-md border border-primary/25 bg-primary/10 px-2 py-0.5 text-[12px] font-medium text-foreground">
            <span
              aria-hidden="true"
              className="size-2 shrink-0 rounded-full bg-primary"
              style={targetColor ? { backgroundColor: targetColor } : undefined}
            />
            {targetName}
          </span>
        </div>
        {low && entry.runnerUp && (
          <div className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">
            {t('inbox.categorize.runnerUp', {
              category: entry.runnerUp,
              defaultValue: 'Runner-up: {{category}}',
            })}
          </div>
        )}
      </td>
    </tr>
  )
}

function BudgetHistorySection({
  history,
  ctx,
}: {
  history: JsonRecord[]
  ctx: FormatContext
}) {
  const { t } = useTranslation()
  const entries = history
    .map((entry) => ({
      month: asString(entry.month),
      spent: asNumber(entry.spent ?? entry.amount),
      limit: asNumber(entry.limit ?? entry.budget),
    }))
    .filter((entry) => entry.month !== null || entry.spent !== null)
  if (entries.length === 0) return null
  return (
    <section aria-label={t('inbox.budget.historyTitle', 'Recent months')}>
      <SectionHeading title={t('inbox.budget.historyTitle', 'Recent months')} />
      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full border-collapse text-[12.5px]">
          <thead>
            <tr className="border-b border-border text-[11px] text-muted-foreground">
              <th scope="col" className="px-3 py-2 text-start font-medium">
                {t('inbox.budget.colMonth', 'Month')}
              </th>
              <th scope="col" className="px-3 py-2 text-end font-medium">
                {t('inbox.budget.colSpent', 'Spent')}
              </th>
              <th scope="col" className="px-3 py-2 text-end font-medium">
                {t('inbox.budget.colLimit', 'Budget')}
              </th>
              <th scope="col" className="px-3 py-2 text-end font-medium">
                {t('inbox.budget.colDifference', 'Difference')}
              </th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry, index) => {
              const difference =
                entry.spent !== null && entry.limit !== null ? entry.spent - entry.limit : null
              return (
                <tr key={`${entry.month ?? index}`} className="border-b border-border last:border-b-0">
                  <td className="px-3 py-2 text-foreground">{entry.month ?? t('inbox.detail.missing', '-')}</td>
                  <td className="px-3 py-2 text-end tabular-nums text-foreground">
                    {entry.spent !== null ? formatCurrency(entry.spent, ctx.currency, ctx.locale) : ctx.t('inbox.detail.missing', '-')}
                  </td>
                  <td className="px-3 py-2 text-end tabular-nums text-foreground">
                    {entry.limit !== null ? formatCurrency(entry.limit, ctx.currency, ctx.locale) : ctx.t('inbox.detail.missing', '-')}
                  </td>
                  <td
                    className={cn(
                      'px-3 py-2 text-end tabular-nums',
                      difference === null
                        ? 'text-muted-foreground'
                        : difference > 0
                          ? 'text-amber-700 dark:text-amber-300'
                          : 'text-emerald-700 dark:text-emerald-300',
                    )}
                  >
                    {difference === null
                      ? t('inbox.detail.missing', '-')
                      : difference === 0
                        ? t('inbox.budget.onPlan', 'On plan')
                        : difference > 0
                          ? t('inbox.budget.over', {
                              amount: formatCurrency(difference, ctx.currency, ctx.locale),
                              defaultValue: '{{amount}} over',
                            })
                          : t('inbox.budget.under', {
                              amount: formatCurrency(Math.abs(difference), ctx.currency, ctx.locale),
                              defaultValue: '{{amount}} under',
                            })}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function RuleMatchesSection({
  matches,
  ctx,
  targetCategory,
}: {
  matches: JsonRecord[]
  ctx: FormatContext
  targetCategory: string | null
}) {
  const { t } = useTranslation()
  return (
    <section aria-label={t('inbox.rule.previewTitle', 'What it would have filed')}>
      <SectionHeading
        title={t('inbox.rule.previewTitle', 'What it would have filed')}
        subtitle={t('inbox.rule.previewSub', 'Recent matching transactions')}
      />
      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full border-collapse text-[12.5px]">
          <thead>
            <tr className="border-b border-border text-[11px] text-muted-foreground">
              <th scope="col" className="px-3 py-2 text-start font-medium">
                {t('inbox.categorize.colTransaction', 'Transaction')}
              </th>
              <th scope="col" className="px-3 py-2 text-start font-medium">
                {t('inbox.categorize.colDate', 'Date')}
              </th>
              <th scope="col" className="px-3 py-2 text-end font-medium">
                {t('inbox.categorize.colAmount', 'Amount')}
              </th>
              <th scope="col" className="px-3 py-2 text-start font-medium">
                {t('inbox.categorize.colCategory', 'Category')}
              </th>
            </tr>
          </thead>
          <tbody>
            {matches.slice(0, 5).map((match, index) => {
              const description =
                asString(match.description) ?? asString(match.name) ?? asString(match.payee) ?? `#${index + 1}`
              const date = formatDateValue(asString(match.date), ctx.locale)
              const amount = asNumber(match.amount)
              const category =
                asString(match.category_name) ??
                nameOfSafe(match.category) ??
                targetCategory ??
                t('inbox.detail.category', 'category')
              return (
                <tr key={asString(match.id) ?? index} className="border-b border-border last:border-b-0">
                  <td className="px-3 py-2 font-medium text-foreground">{description}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{date ?? t('inbox.detail.missing', '-')}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-end tabular-nums text-foreground">
                    {amount !== null
                      ? formatSignedAmount(
                          Math.abs(amount),
                          asString(match.type) === 'credit' ? 'credit' : 'debit',
                          asString(match.currency) ?? ctx.currency,
                          ctx.locale,
                        )
                      : t('inbox.detail.missing', '-')}
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">{category}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-1.5 text-[11.5px] text-muted-foreground">
        {t('inbox.rule.previewFooter', {
          count: matches.length,
          defaultValue: '{{count}} matching transactions',
        })}
      </p>
    </section>
  )
}

function nameOfSafe(value: unknown): string | null {
  if (typeof value === 'string') return asString(value)
  const record = asRecord(value)
  return asString(record.name) ?? asString(record.label)
}

function RoutineSummary({
  item,
  p,
  ctx,
}: {
  item: InboxItem
  p: JsonRecord
  ctx: FormatContext
}) {
  const { t } = useTranslation()
  const parts = proposalParts(p)
  const name =
    asString(parts.proposed.name) ??
    asString(parts.target.name) ??
    asString(p.routine_name) ??
    item.source
  const instructions =
    asString(parts.proposed.instructions) ??
    asString(parts.target.instructions) ??
    asString(p.instructions)
  const notify = parts.proposed.notify ?? parts.target.notify
  const active = parts.proposed.is_active ?? parts.target.is_active ?? parts.proposed.active ?? parts.target.active
  if (!name && !instructions) return null
  return (
    <QuietRow icon={<Clock />} title={t('inbox.routine.summaryTitle', 'What {{name}} does', { name: name ?? item.source })}>
      {instructions ?? t('inbox.routine.summaryFallback', 'Runs as described in the proposal.')}
      {notify !== undefined && (
        <span className="mt-1 block">
          {t('inbox.routine.reportsLine', 'Reports: {{value}}', {
            value: formatFieldValue(notify, 'notify', ctx),
          })}
        </span>
      )}
      {active !== undefined && (
        <span className="mt-1 flex items-center gap-1 text-[11.5px]">
          <CircleCheck className="size-3" aria-hidden="true" />
          {formatFieldValue(active, 'is_active', ctx)}
        </span>
      )}
    </QuietRow>
  )
}

