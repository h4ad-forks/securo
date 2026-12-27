import { ChevronRight, FileText, Info, MessageSquare, Shield, SlidersHorizontal, Workflow } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Account, Category } from '@/types'
import type { InboxItem } from '@/lib/api'
import { formatCurrency } from '@/lib/format'
import { getAccountName } from '@/lib/account-utils'
import { usePrivacyMode } from '@/hooks/use-privacy-mode'
import {
  applyNoteCopy,
  asRecord,
  asString,
  categorySuggestionFromItem,
  formatDateTime,
  formatFieldValue,
  inboxAgentColor,
  inboxAgentName,
  inboxRunHref,
  inboxRoutineHref,
  inboxSourceLabel,
  inboxThreadHref,
  localeFor,
  policyCopy,
  proposalParts,
  proposalPayload,
  reconciliationClaims,
  reconciliationFromItem,
  reconciliationKindLabel,
  triggerLabel,
  type FormatContext,
} from './helpers'
import {
  AgentBadge,
  EvidenceClaimList,
  InboxCard,
  InboxKindTile,
  InboxLinkRow,
} from './primitives'

interface InboxInspectorProps {
  item: InboxItem
  allItems: InboxItem[]
  categories: Category[]
  accounts: Account[]
  onSelectItem: (item: InboxItem) => void
}

function Kv({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 px-0.5 py-1 text-[12.5px]">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-end text-muted-foreground">{children}</dd>
    </div>
  )
}

function PolicyLine({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-border bg-background px-2.5 py-2 text-[11.5px] leading-snug text-muted-foreground">
      <span aria-hidden="true" className="mt-0.5 shrink-0 [&>svg]:size-3.5">
        {icon}
      </span>
      <span>{children}</span>
    </div>
  )
}

export function InboxInspector({
  item,
  allItems,
  categories,
  accounts,
  onSelectItem,
}: InboxInspectorProps) {
  const { t, i18n } = useTranslation()
  const { mask } = usePrivacyMode()
  const lang = i18n.resolvedLanguage ?? i18n.language
  const locale = localeFor(lang)
  const raw = asRecord(item.payload)
  const proposal = item.type === 'proposal' ? proposalPayload(item) : raw
  const parts = item.type === 'proposal' ? proposalParts(proposal) : null
  const currency = asString(proposal.currency) ?? 'USD'
  const ctx: FormatContext = {
    t,
    lang,
    locale,
    currency,
    categories,
    accounts,
    conditionsOp: asString(proposal.conditions_op) ?? 'and',
  }
  const agentName =
    inboxAgentName(item) ??
    (item.source_kind === 'thread'
      ? t('inbox.source.assistant', 'Assistant')
      : asString(item.source) ?? inboxSourceLabel(item, t))
  const agentColor = inboxAgentColor(item)
  const sourceLabel = inboxSourceLabel(item, t)
  const routineHref = inboxRoutineHref(item)
  const runHref = inboxRunHref(item)
  const threadHref = inboxThreadHref(item)
  const policy = policyCopy(item, t)
  const whenNote = applyNoteCopy(item, t)
  const created = formatDateTime(item.created_at, locale, t)

  const triggerValue =
    parts?.proposed.trigger ??
    parts?.target.trigger ??
    parts?.proposed.trigger_kind ??
    parts?.target.trigger_kind ??
    proposal.trigger
  const scheduleValue =
    parts?.proposed.schedule ??
    parts?.target.schedule ??
    proposal.schedule
  const triggerText = triggerValue !== undefined
    ? triggerLabel(triggerValue, t)
    : null
  const scheduleText = scheduleValue !== undefined
    ? formatFieldValue(scheduleValue, 'schedule', ctx)
    : null

  const siblings = item.run_id
    ? allItems.filter((other) => other.id !== item.id && other.run_id === item.run_id)
    : []

  const categoryView = item.type === 'category_suggestion'
    ? categorySuggestionFromItem(item)
    : null
  const reconciliationView = item.type === 'reconciliation'
    ? reconciliationFromItem(item)
    : null
  const reconciliationEvidences = reconciliationView
    ? reconciliationClaims(reconciliationView, { t, locale, currency: reconciliationView.currency })
    : []
  const reconciliationAccount = reconciliationView?.transaction?.accountId
    ? (() => {
        const account = accounts.find((entry) => entry.id === reconciliationView.transaction?.accountId)
        return account ? getAccountName(account) : asString(raw.account_name)
      })()
    : asString(raw.account_name)

  return (
    <div className="flex flex-col gap-2.5">
      <InboxCard title={t('inbox.inspector.from', 'From')}>
        <div className="flex items-center gap-2.5 pb-2">
          <AgentBadge name={agentName} color={agentColor} />
          <div className="min-w-0">
            <div className="truncate text-[13px] font-medium leading-tight text-foreground">
              {agentName}
            </div>
            <div className="mt-0.5 truncate text-[11.5px] leading-tight text-muted-foreground">
              {asString(item.source) ?? sourceLabel}
            </div>
          </div>
        </div>
        <dl className="m-0">
          <Kv label={t('inbox.inspector.source', 'Source')}>{sourceLabel}</Kv>
          {triggerText && <Kv label={t('inbox.inspector.trigger', 'Trigger')}>{triggerText}</Kv>}
          {scheduleText && <Kv label={t('inbox.inspector.schedule', 'Schedule')}>{scheduleText}</Kv>}
          {created && (
            <Kv
              label={
                item.source_kind === 'thread'
                  ? t('inbox.inspector.asked', 'Asked')
                  : item.type === 'reconciliation' || item.type === 'category_suggestion'
                    ? t('inbox.inspector.arrived', 'Arrived')
                    : t('inbox.inspector.run', 'Run')
              }
            >
              {created}
            </Kv>
          )}
          {reconciliationView && (
            <Kv label={t('inbox.inspector.kind', 'Match type')}>
              {reconciliationKindLabel(reconciliationView, t)}
            </Kv>
          )}
        </dl>
      </InboxCard>

      <InboxCard title={t('inbox.inspector.policy', 'Policy')}>
        <p className="px-0.5 text-[11.5px] leading-relaxed text-muted-foreground">{policy.note}</p>
        {policy.line && (
          <div className="mt-2">
            <PolicyLine icon={<Shield />}>{policy.line}</PolicyLine>
          </div>
        )}
      </InboxCard>

      {categoryView && (
        <InboxCard title={t('inbox.inspector.evidence', 'Evidence')}>
          <dl className="m-0">
            <Kv label={t('inbox.inspector.suggestedCategory', 'Suggested category')}>
              <span className="font-medium text-foreground">
                {categoryView.categoryName || t('inbox.detail.empty', 'None')}
              </span>
            </Kv>
            <Kv label={t('inbox.inspector.confidence', 'Confidence')}>
              {categoryView.confidence !== null
                ? t('inbox.inspector.confidenceValue', {
                    confidence: categoryView.confidence,
                    defaultValue: '{{confidence}}%',
                  })
                : t('inbox.inspector.noConfidence', 'Not reported')}
            </Kv>
            {categoryView.runnerUp && (
              <Kv label={t('inbox.inspector.runnerUp', 'Runner-up')}>{categoryView.runnerUp}</Kv>
            )}
            {categoryView.payee && categoryView.payee !== categoryView.description && (
              <Kv label={t('inbox.inspector.payee', 'Payee')}>{categoryView.payee}</Kv>
            )}
          </dl>
        </InboxCard>
      )}

      {reconciliationView && (
        <InboxCard title={t('inbox.inspector.evidence', 'Evidence')}>
          <dl className="m-0">
            {reconciliationView.expectationLabel && (
              <Kv label={t('inbox.inspector.expected', 'Expected')}>
                {reconciliationView.expectationLabel}
              </Kv>
            )}
            {reconciliationView.amount !== null && (
              <Kv label={t('inbox.inspector.amount', 'Amount')}>
                {mask(formatCurrency(reconciliationView.amount, reconciliationView.currency, locale))}
              </Kv>
            )}
            {reconciliationAccount && (
              <Kv label={t('inbox.inspector.account', 'Account')}>{reconciliationAccount}</Kv>
            )}
            {reconciliationView.transaction?.date && (
              <Kv label={t('inbox.inspector.date', 'Date')}>
                {reconciliationView.transaction.date}
              </Kv>
            )}
          </dl>
          {reconciliationEvidences.length > 0 && (
            <div className="mt-2 border-t border-border pt-2">
              <EvidenceClaimList claims={reconciliationEvidences} />
            </div>
          )}
        </InboxCard>
      )}

      {(routineHref || runHref || threadHref || item.source_kind === 'rules' || item.type === 'category_suggestion') && (
        <InboxCard title={t('inbox.inspector.links', 'Context')}>
          <div className="flex flex-col gap-0.5">
            {routineHref && (
              <InboxLinkRow href={routineHref} icon={<Workflow />}>
                {t('inbox.link.openRoutine', 'Open routine')}
              </InboxLinkRow>
            )}
            {runHref && (
              <InboxLinkRow href={runHref} icon={<FileText />}>
                {t('inbox.link.openRun', 'Open run report')}
              </InboxLinkRow>
            )}
            {threadHref && (
              <InboxLinkRow href={threadHref} icon={<MessageSquare />}>
                {t('inbox.link.openThread', 'Open thread')}
              </InboxLinkRow>
            )}
            {item.source_kind === 'rules' && item.type !== 'category_suggestion' && (
              <InboxLinkRow href="/rules" icon={<SlidersHorizontal />}>
                {t('inbox.link.openRules', 'Open rules')}
              </InboxLinkRow>
            )}
            {item.type === 'category_suggestion' && (
              <InboxLinkRow href="/transactions" icon={<SlidersHorizontal />}>
                {t('inbox.link.openTransactions', 'Open transactions')}
              </InboxLinkRow>
            )}
            {item.source_kind === 'external' && (
              <div className="px-2 py-1 text-[11.5px] leading-relaxed text-muted-foreground">
                {t(
                  'inbox.inspector.externalNote',
                  'This proposal arrived through an external MCP tool.',
                )}
              </div>
            )}
          </div>
        </InboxCard>
      )}

      {siblings.length > 0 && (
        <InboxCard
          title={t('inbox.inspector.fromThisRun', 'From this run')}
          aside={
            <span className="text-[11px] font-medium text-muted-foreground">
              {t('inbox.inspector.others', {
                count: siblings.length,
                defaultValue: '{{count}} other',
              })}
            </span>
          }
        >
          <div className="flex flex-col gap-0.5">
            {siblings.map((sibling) => (
              <button
                key={sibling.id}
                type="button"
                onClick={() => onSelectItem(sibling)}
                className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-start transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <InboxKindTile item={sibling} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-medium leading-snug text-foreground">
                    {sibling.title}
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                    {t('inbox.inspector.waitingInInbox', 'Waiting in Inbox')}
                  </span>
                </span>
                <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              </button>
            ))}
          </div>
        </InboxCard>
      )}

      <InboxCard
        title={
          item.type === 'reconciliation'
            ? t('inbox.inspector.whenAccept', 'What happens on accept')
            : t('inbox.inspector.whenApply', 'When you apply')
        }
      >
        <p className="px-0.5 text-[11.5px] leading-relaxed text-muted-foreground">{whenNote}</p>
        <div className="mt-2 flex items-start gap-2 px-0.5 text-[11.5px] leading-relaxed text-muted-foreground">
          <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>{t('inbox.inspector.noButtonsNote', 'Decisions live in the bar at the bottom of the workbench.')}</span>
        </div>
      </InboxCard>
    </div>
  )
}
