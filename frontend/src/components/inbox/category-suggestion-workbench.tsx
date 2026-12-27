import { Check, CheckCheck, CircleCheck, Info, Sparkles, TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Category, CategoryGroup } from '@/types'
import type { InboxItem } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { CategorySelect } from '@/components/category-select'
import { formatSignedAmount } from '@/lib/format'
import { cn } from '@/lib/utils'
import { usePrivacyMode } from '@/hooks/use-privacy-mode'
import {
  asRecord,
  categorySuggestionFromItem,
  formatDateValue,
  localeFor,
  payloadEvidenceLines,
  payloadReasons,
} from './helpers'
import { JsonDisclosure, QuietRow, ReasonList } from './primitives'

interface CategorySuggestionWorkbenchProps {
  item: InboxItem
  categories: Category[]
  groups: CategoryGroup[]
  chosenCategoryId: string
  onChoose: (categoryId: string) => void
  canEdit: boolean
  siblingCount: number
  onAcceptAll?: () => void
  acceptingAll?: boolean
}

export function CategorySuggestionWorkbench({
  item,
  categories,
  groups,
  chosenCategoryId,
  onChoose,
  canEdit,
  siblingCount,
  onAcceptAll,
  acceptingAll = false,
}: CategorySuggestionWorkbenchProps) {
  const { t, i18n } = useTranslation()
  const { mask } = usePrivacyMode()
  const lang = i18n.resolvedLanguage ?? i18n.language
  const locale = localeFor(lang)
  const view = categorySuggestionFromItem(item)
  const selected = categories.find((category) => category.id === chosenCategoryId) ?? null
  const selectedName =
    selected?.name ??
    (chosenCategoryId === view.categoryId ? view.categoryName : '') ??
    view.categoryName
  const lowConfidence = view.confidence !== null && view.confidence < 80
  const date = formatDateValue(view.date, locale)
  const amount =
    view.amount !== null
      ? mask(
          formatSignedAmount(
            Math.abs(view.amount),
            view.type === 'credit' ? 'credit' : 'debit',
            view.currency,
            locale,
          ),
        )
      : t('inbox.detail.missing', '-')
  const raw = asRecord(item.payload)
  const reasons = payloadReasons(raw)
  const evidence = payloadEvidenceLines(raw, t, {
    t,
    lang,
    locale,
    currency: view.currency,
    categories,
    accounts: [],
  })
  const labelId = `inbox-category-label-${item.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`

  return (
    <div className="flex flex-col gap-[18px]">
      <section
        aria-label={t('inbox.category.panelTitle', 'Suggested category')}
        className="flex flex-col gap-3 rounded-2xl border border-amber-500/30 bg-card p-3.5 shadow-sm"
      >
        <div className="flex min-h-6 flex-wrap items-center gap-2 px-0.5">
          <h2 className="text-[13.5px] font-semibold tracking-tight text-foreground">
            {t('inbox.category.panelTitle', 'Suggested category')}
          </h2>
          <span className="inline-flex items-center gap-1.5 rounded-md border border-violet-500/30 bg-violet-500/10 px-2 py-0.5 text-[11px] font-medium text-violet-700 dark:text-violet-300">
            <Sparkles className="size-3" aria-hidden="true" />
            {t('inbox.category.suggestedByAgent', 'Suggested by assistant')}
          </span>
          {siblingCount > 1 && onAcceptAll && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="ms-auto h-8 gap-1.5 px-3 text-xs"
              disabled={!canEdit || acceptingAll}
              onClick={onAcceptAll}
            >
              <CheckCheck className="size-3.5" aria-hidden="true" />
              {t('inbox.category.acceptAll', {
                count: siblingCount,
                defaultValue: 'Accept all {{count}}',
              })}
            </Button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-border bg-background/60 p-3">
          <div className="min-w-0 flex-1 basis-52">
            <div className="text-[13px] font-medium leading-snug text-foreground [overflow-wrap:anywhere]">
              {view.description}
            </div>
            {(date || (view.payee && view.payee !== view.description)) && (
              <div className="mt-0.5 text-[11.5px] text-muted-foreground">
                {date}
                {date && view.payee && view.payee !== view.description ? ' · ' : ''}
                {view.payee && view.payee !== view.description ? view.payee : ''}
              </div>
            )}
          </div>
          <div
            className={cn(
              'shrink-0 text-[13px] font-semibold tabular-nums',
              view.type === 'credit'
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400',
            )}
          >
            {amount}
          </div>
          <div className="flex min-w-[12rem] shrink-0 flex-col gap-1.5">
            <span id={labelId} className="sr-only">
              {t('inbox.category.chooseFor', {
                description: view.description,
                defaultValue: 'Category for {{description}}',
              })}
            </span>
            <CategorySelect
              value={chosenCategoryId}
              onChange={onChoose}
              categories={categories}
              groups={groups}
              currentCategory={
                selected ?? (view.categoryId
                  ? {
                      id: view.categoryId,
                      name: view.categoryName,
                    } as Category
                  : null)
              }
              placeholder={view.categoryName || t('inbox.detail.category', 'category')}
              disabled={!canEdit}
              labelledBy={labelId}
              contentProps={{ className: 'min-w-56' }}
              className={cn(
                'h-8 w-full min-w-0 text-xs sm:w-48',
                chosenCategoryId !== view.categoryId && 'border-primary ring-1 ring-primary/30',
              )}
            />
            {view.confidence !== null && (
              <div
                className={cn(
                  'flex items-center gap-1.5 text-[11.5px]',
                  lowConfidence
                    ? 'text-amber-700 dark:text-amber-300'
                    : 'text-muted-foreground',
                )}
              >
                {lowConfidence ? (
                  <TriangleAlert className="size-3 shrink-0" aria-hidden="true" />
                ) : (
                  <Check className="size-3 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                )}
                <span>
                  {lowConfidence
                    ? t('inbox.category.confidenceLow', {
                        confidence: view.confidence,
                        defaultValue: '{{confidence}}% confident',
                      })
                    : t('inbox.category.confidence', {
                        confidence: view.confidence,
                        defaultValue: '{{confidence}}% confident',
                      })}
                </span>
              </div>
            )}
            {lowConfidence && view.runnerUp && (
              <div className="text-[11.5px] text-amber-700 dark:text-amber-300">
                {t('inbox.category.runnerUp', {
                  category: view.runnerUp,
                  defaultValue: 'Runner-up: {{category}}',
                })}
              </div>
            )}
            {chosenCategoryId !== view.categoryId && selectedName && (
              <div className="text-[11.5px] text-muted-foreground">
                {t('inbox.category.changedFrom', {
                  category: view.categoryName,
                  defaultValue: 'Changed from {{category}}',
                })}
              </div>
            )}
          </div>
        </div>

        <QuietRow
          icon={<CircleCheck />}
          title={t('inbox.category.whatHappens', 'What happens when you apply')}
        >
          {t(
            'inbox.category.applyNote',
            'The transaction gets the category shown. The choice is remembered for this merchant next time.',
          )}
        </QuietRow>
      </section>

      <ReasonList
        title={t('inbox.reasons.whyHere', 'Why these are here')}
        reasons={reasons}
        evidence={evidence}
      />

      <QuietRow icon={<Info />}>
        {t(
          'inbox.category.learningNote',
          'Repeated same choices can prompt a rule offer that files future purchases before the assistant runs.',
        )}
      </QuietRow>

      <JsonDisclosure value={item.payload} />
    </div>
  )
}
