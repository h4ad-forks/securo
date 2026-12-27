import { Info } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Account } from '@/types'
import type { InboxItem } from '@/lib/api'
import { formatCurrency } from '@/lib/format'
import { getAccountName } from '@/lib/account-utils'
import { usePrivacyMode } from '@/hooks/use-privacy-mode'
import {
  asRecord,
  asString,
  formatDateValue,
  localeFor,
  payloadEvidenceLines,
  payloadReasons,
  reconciliationClaims,
  reconciliationFromItem,
} from './helpers'
import {
  DetailList,
  DetailRow,
  EvidenceClaimList,
  JsonDisclosure,
  QuietRow,
  ReasonList,
  SectionHeading,
} from './primitives'

interface ReconciliationWorkbenchProps {
  item: InboxItem
  accounts: Account[]
}

export function ReconciliationWorkbench({ item, accounts }: ReconciliationWorkbenchProps) {
  const { t, i18n } = useTranslation()
  const { mask } = usePrivacyMode()
  const lang = i18n.resolvedLanguage ?? i18n.language
  const locale = localeFor(lang)
  const view = reconciliationFromItem(item)
  const claims = reconciliationClaims(view, { t, locale, currency: view.currency })
  const raw = asRecord(item.payload)
  const rawAccountName = asString(raw.account_name)
  const accountRecord = view.transaction?.accountId
    ? accounts.find((account) => account.id === view.transaction?.accountId)
    : undefined
  const accountName = accountRecord ? getAccountName(accountRecord) : rawAccountName
  const transaction = view.transaction
  const transactionDescription =
    transaction?.description ??
    view.expectationLabel ??
    t('inbox.reconciliation.aPayment', 'A payment')
  const transactionDate = formatDateValue(transaction?.date, locale)
  const amount = view.amount ?? transaction?.amount ?? null
  const currency = view.currency
  const reasons = payloadReasons(raw)
  const evidence = payloadEvidenceLines(raw, t, {
    t,
    lang,
    locale,
    currency,
    categories: [],
    accounts,
  })
  const covers = view.covers.filter((cover) => cover.label)

  return (
    <div className="flex flex-col gap-[18px]">
      <section
        aria-label={t('inbox.reconciliation.detailsTitle', 'Match details')}
        className="flex flex-col gap-3 rounded-2xl border border-amber-500/30 bg-card p-3.5 shadow-sm"
      >
        <div className="flex min-h-6 flex-wrap items-center gap-2 px-0.5">
          <h2 className="text-[13.5px] font-semibold tracking-tight text-foreground">
            {t('inbox.reconciliation.detailsTitle', 'Match details')}
          </h2>
        </div>
        <DetailList label={t('inbox.reconciliation.detailsTitle', 'Match details')}>
          <DetailRow
            label={t('inbox.reconciliation.from', 'From')}
            after={
              <span className="block">
                <span className="block">{transactionDescription}</span>
                {(transactionDate || accountName) && (
                  <span className="mt-0.5 block text-[11px] font-normal text-muted-foreground">
                    {[transactionDate, accountName].filter(Boolean).join(' · ')}
                  </span>
                )}
              </span>
            }
          />
          <DetailRow
            label={t('inbox.reconciliation.to', 'To')}
            after={
              covers.length > 1 ? (
                <span className="flex flex-col gap-1">
                  {covers.map((cover, index) => (
                    <span key={`${cover.label}-${index}`} className="block">
                      {cover.label}
                      {cover.amount !== null && (
                        <span className="ms-2 font-normal text-muted-foreground">
                          {mask(formatCurrency(cover.amount, currency, locale))}
                        </span>
                      )}
                    </span>
                  ))}
                </span>
              ) : (
                view.expectationLabel ?? t('inbox.reconciliation.expectedItem', 'Expected item')
              )
            }
          />
          {amount !== null && (
            <DetailRow
              label={t('inbox.reconciliation.amount', 'Amount')}
              after={mask(formatCurrency(amount, currency, locale))}
            />
          )}
          {typeof view.scores.days_apart === 'number' && (
            <DetailRow
              label={t('inbox.reconciliation.daysApart', 'Days apart')}
              after={
                Math.abs(view.scores.days_apart) === 0
                  ? t('inbox.reconciliation.sameDay', 'Same day')
                  : t('inbox.reconciliation.daysApartValue', {
                      count: Math.abs(view.scores.days_apart),
                      defaultValue: '{{count}} days',
                    })
              }
            />
          )}
        </DetailList>

        {claims.length > 0 && (
          <div>
            <SectionHeading title={t('inbox.reconciliation.evidenceTitle', 'Evidence')} />
            <EvidenceClaimList claims={claims} />
          </div>
        )}

        <QuietRow
          icon={<Info />}
          title={t('inbox.reconciliation.whatHappens', 'What happens when you accept')}
        >
          {t(
            'inbox.reconciliation.applyNote',
            'Accepting links this payment to what it matches and updates balances.',
          )}
        </QuietRow>
      </section>

      <ReasonList
        title={t('inbox.reasons.title', 'Why this was proposed')}
        reasons={reasons}
        evidence={evidence}
      />

      <JsonDisclosure value={item.payload} />
    </div>
  )
}
