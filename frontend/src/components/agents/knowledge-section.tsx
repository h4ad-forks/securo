import { useRef } from 'react'
import type { ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { AlertCircle, CheckCircle2, FileText, Loader2, Pin, PinOff, Trash2, Upload as UploadIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Hint } from '@/components/ui/tooltip'
import { agents } from '@/lib/api'
import type { KnowledgeDoc } from '@/lib/api'
import { useWorkspace } from '@/contexts/workspace-context'
import { cn } from '@/lib/utils'
import { EmptyLine, Tag } from '@/components/agents/management/primitives'

function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB'
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatAdded(iso: string, lang: string): string | null {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  try {
    return new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }).format(date)
  } catch {
    return date.toLocaleDateString()
  }
}

function DocStatus({ doc }: { doc: KnowledgeDoc }) {
  const { t } = useTranslation()
  const chip = (className: string, dot: string, label: string, node?: ReactNode) => (
    <span className={cn('inline-flex items-center gap-1.5 text-[11.5px] font-medium', className)}>
      {node ?? <span aria-hidden="true" className={cn('size-1.5 rounded-full bg-current', dot)} />}
      {label}
    </span>
  )
  if (doc.status === 'ready') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-emerald-700 dark:text-emerald-400">
        <CheckCircle2 aria-hidden="true" className="size-3.5" />
        {t('agents.knowledge.statusReady', 'Ready')}
      </span>
    )
  }
  if (doc.status === 'failed') {
    const status = (
      <span
        tabIndex={0}
        className="inline-flex items-center gap-1.5 rounded-sm text-[11.5px] font-medium text-rose-700 outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-rose-400"
      >
        <AlertCircle aria-hidden="true" className="size-3.5" />
        {t('agents.knowledge.statusFailed', 'Failed')}
      </span>
    )
    return doc.error ? (
      <Hint label={doc.error}>{status}</Hint>
    ) : (
      status
    )
  }
  if (doc.status === 'processing') {
    return chip(
      'text-blue-700 dark:text-blue-400',
      '',
      t('agents.knowledge.statusProcessing', 'Processing'),
      <Loader2 aria-hidden="true" className="size-3.5 animate-spin motion-reduce:animate-none" />,
    )
  }
  return chip(
    'text-muted-foreground',
    '',
    t('agents.knowledge.statusPending', 'Pending'),
    <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />,
  )
}

export function KnowledgeSection({ agentId }: { agentId: string }) {
  const { t, i18n } = useTranslation()
  const qc = useQueryClient()
  const { canWrite } = useWorkspace()
  const fileRef = useRef<HTMLInputElement>(null)

  const { data, isLoading } = useQuery({
    queryKey: ['agent-knowledge', agentId],
    queryFn: () => agents.knowledge.list(agentId),
    refetchInterval: (q) => {
      const items = q.state.data?.items || []
      return items.some((d) => d.status !== 'ready' && d.status !== 'failed') ? 3000 : false
    },
  })

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['agent-knowledge', agentId] })
    qc.invalidateQueries({ queryKey: ['agents'] })
  }

  const upload = useMutation({
    mutationFn: (file: File) => agents.knowledge.upload(agentId, file, false),
    onSuccess: () => {
      refresh()
      toast.success(t('agents.knowledge.uploaded', 'Uploaded, processing in the background'))
    },
    onError: (err: unknown) => {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail
      toast.error(detail || t('agents.knowledge.uploadFailed', 'Upload failed'))
    },
  })

  const pin = useMutation({
    mutationFn: ({ id, pinned }: { id: string; pinned: boolean }) => agents.knowledge.pin(agentId, id, pinned),
    onSuccess: refresh,
    onError: () => toast.error(t('agents.knowledge.pinFailed', "Couldn't update the file")),
  })

  const remove = useMutation({
    mutationFn: (id: string) => agents.knowledge.remove(agentId, id),
    onSuccess: refresh,
    onError: () => toast.error(t('agents.knowledge.removeFailed', "Couldn't remove the file")),
  })

  const items = data?.items ?? []

  return (
    <section aria-labelledby="knowledge-base-title" className="mt-0">
      <div className="mb-2.5 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="knowledge-base-title" className="text-[13px] font-semibold tracking-tight">
            {t('agents.knowledge.title', 'Knowledge base')}
          </h2>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            {t('agents.knowledge.pinnedNote', "Pinned files always go into the agent's context.")}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept=".pdf,.md,.markdown,.txt,.rst"
            className="hidden"
            data-testid="knowledge-upload-input"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) upload.mutate(f)
              if (fileRef.current) fileRef.current.value = ''
            }}
          />
          {canWrite && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 gap-1.5 px-3 text-xs"
              onClick={() => fileRef.current?.click()}
              disabled={upload.isPending}
            >
              {upload.isPending ? (
                <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
              ) : (
                <UploadIcon aria-hidden="true" className="size-3.5" />
              )}
              {upload.isPending
                ? t('agents.knowledge.uploading', 'Uploading…')
                : t('agents.knowledge.upload', 'Upload')}
            </Button>
          )}
        </div>
      </div>

      {isLoading ? (
        <p className="text-sm text-muted-foreground">{t('agents.knowledge.loading', 'Loading…')}</p>
      ) : items.length === 0 ? (
        <EmptyLine>
          {t(
            'agents.knowledge.emptyQuiet',
            'No knowledge files yet. Upload a PDF, Markdown or text file to give this agent a reference.',
          )}
        </EmptyLine>
      ) : (
        <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          {items.map((doc) => {
            const added = formatAdded(doc.created_at, i18n.language)
            return (
              <div key={doc.id} className="flex items-center gap-3 px-4 py-2.5">
                <span
                  aria-hidden="true"
                  className="grid size-[34px] shrink-0 place-items-center rounded-[9px] border border-border bg-muted/40 text-muted-foreground"
                >
                  <FileText className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-[13px] font-medium leading-snug">{doc.title}</span>
                    {doc.pinned && (
                      <Tag tone="primary">{t('agents.knowledge.pinned', 'Pinned')}</Tag>
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] leading-snug text-muted-foreground">
                    <DocStatus doc={doc} />
                    <span aria-hidden="true">·</span>
                    <span>{formatSize(doc.size_bytes)}</span>
                    {doc.status === 'ready' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{t('agents.knowledge.chunks', { count: doc.chunk_count, defaultValue: '{{count}} chunks' })}</span>
                      </>
                    )}
                    {added && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{t('agents.knowledge.addedOn', 'Added {{date}}', { date: added })}</span>
                      </>
                    )}
                  </div>
                </div>
                {canWrite && (
                  <div className="flex shrink-0 items-center gap-0.5">
                    <Hint
                      label={
                        doc.pinned
                          ? t('agents.knowledge.unpin', 'Unpin')
                          : t('agents.knowledge.pin', 'Pin (always include in context)')
                      }
                    >
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className={cn(
                          'size-11 sm:size-8',
                          doc.pinned ? 'bg-accent text-accent-foreground hover:bg-accent' : 'text-muted-foreground',
                        )}
                        aria-label={
                          doc.pinned
                            ? t('agents.knowledge.unpinAria', 'Unpin {{title}}', { title: doc.title })
                            : t('agents.knowledge.pinAria', 'Pin {{title}}', { title: doc.title })
                        }
                        aria-pressed={doc.pinned}
                        onClick={() => pin.mutate({ id: doc.id, pinned: !doc.pinned })}
                      >
                        {doc.pinned ? <Pin className="size-4" /> : <PinOff className="size-4" />}
                      </Button>
                    </Hint>
                    <Hint label={t('agents.knowledge.remove', 'Remove')}>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-11 text-muted-foreground hover:bg-rose-500/10 hover:text-rose-700 dark:hover:text-rose-300 sm:size-8"
                        aria-label={t('agents.knowledge.removeAria', 'Remove {{title}}', { title: doc.title })}
                        onClick={() => remove.mutate(doc.id)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </Hint>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
