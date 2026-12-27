import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Cable, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DeleteConfirmationDialog } from '@/components/delete-confirmation-dialog'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { pluggyConfigs, type PluggyConfig } from '@/lib/api'

export function PluggyConfigsSection() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<PluggyConfig | null>(null)
  const [name, setName] = useState('')
  const [clientId, setClientId] = useState('')
  const [clientSecret, setClientSecret] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<PluggyConfig | null>(null)

  const { data: configs = [], isLoading, isError, refetch } = useQuery({
    queryKey: ['pluggy-configs'],
    queryFn: pluggyConfigs.list,
  })

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['pluggy-configs'] })
    void queryClient.invalidateQueries({ queryKey: ['connections', 'providers'] })
  }

  const save = useMutation({
    gcTime: 0,
    mutationFn: async () => {
      const trimmedName = name.trim()
      const trimmedId = clientId.trim()
      const trimmedSecret = clientSecret.trim()
      try {
        if (editing) {
          return await pluggyConfigs.update(editing.id, {
            name: trimmedName,
            ...(trimmedId ? { client_id: trimmedId } : {}),
            ...(trimmedSecret ? { client_secret: trimmedSecret } : {}),
          })
        }
        return await pluggyConfigs.create({
          name: trimmedName,
          client_id: trimmedId,
          client_secret: trimmedSecret,
        })
      } catch {
        // Never keep an Axios error that may carry the submitted credentials.
        throw new Error('Could not save Pluggy configuration')
      }
    },
    onSuccess: () => {
      refresh()
      setDialogOpen(false)
      setEditing(null)
      setName('')
      setClientId('')
      setClientSecret('')
      toast.success(t('pluggyConfigs.saved'))
    },
    onError: () => toast.error(t('pluggyConfigs.saveError')),
  })

  const remove = useMutation({
    mutationFn: (id: string) => pluggyConfigs.delete(id),
    onSuccess: () => {
      refresh()
      setDeleteTarget(null)
      toast.success(t('pluggyConfigs.deleted'))
    },
    onError: () => toast.error(t('pluggyConfigs.deleteError')),
  })

  function openCreate() {
    setEditing(null)
    setName('')
    setClientId('')
    setClientSecret('')
    setDialogOpen(true)
  }

  function openEdit(config: PluggyConfig) {
    setEditing(config)
    setName(config.name)
    setClientId('')
    setClientSecret('')
    setDialogOpen(true)
  }

  const trimmedName = name.trim()
  const canSave = !!trimmedName && (!!editing || (!!clientId.trim() && !!clientSecret.trim())) && !save.isPending

  return (
    <section className="space-y-4 rounded-xl border bg-card p-6" data-testid="pluggy-configs-section">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Cable className="h-4 w-4 text-muted-foreground" />
            <h2 className="text-base font-semibold">{t('pluggyConfigs.title')}</h2>
          </div>
          <p className="text-sm text-muted-foreground">{t('pluggyConfigs.description')}</p>
        </div>
        <Button variant="outline" size="sm" onClick={openCreate}>
          <Plus className="me-1 h-4 w-4" />
          {t('pluggyConfigs.add')}
        </Button>
      </div>

      {isLoading ? (
        <Skeleton className="h-14 w-full" />
      ) : isError && !configs.length ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm">
          <span className="text-muted-foreground">{t('pluggyConfigs.loadError')}</span>
          <Button variant="outline" size="sm" onClick={() => void refetch()}>
            {t('common.retry')}
          </Button>
        </div>
      ) : !configs.length ? (
        <p className="text-sm text-muted-foreground">{t('pluggyConfigs.empty')}</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {configs.map((config) => (
            <li key={config.id} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{config.name}</p>
                <Badge
                  variant="outline"
                  className={config.configured ? 'mt-1 text-[11px] text-primary' : 'mt-1 text-[11px] text-destructive'}
                >
                  {config.configured ? t('pluggyConfigs.configured') : t('pluggyConfigs.invalid')}
                </Badge>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => openEdit(config)}
                aria-label={t('pluggyConfigs.editConfig', { name: config.name })}
              >
                <Pencil className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setDeleteTarget(config)}
                aria-label={t('pluggyConfigs.deleteConfig', { name: config.name })}
              >
                <Trash2 className="h-4 w-4 text-destructive" />
              </Button>
            </li>
          ))}
        </ul>
      )}

      <Dialog
        open={dialogOpen}
        onOpenChange={(next) => {
          if (!next && !save.isPending) setDialogOpen(false)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? t('pluggyConfigs.editTitle') : t('pluggyConfigs.addTitle')}</DialogTitle>
            <DialogDescription>
              {editing ? t('pluggyConfigs.editDescription') : t('pluggyConfigs.addDescription')}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-1">
            <div className="space-y-1.5">
              <Label htmlFor="pluggy-config-name">{t('pluggyConfigs.name')}</Label>
              <Input
                id="pluggy-config-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={100}
                placeholder={t('pluggyConfigs.namePlaceholder')}
                autoFocus
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pluggy-config-client-id">{t('pluggyConfigs.clientId')}</Label>
              <Input
                id="pluggy-config-client-id"
                type="password"
                autoComplete="off"
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                placeholder={editing ? t('pluggyConfigs.replacementPlaceholder') : t('pluggyConfigs.clientIdPlaceholder')}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pluggy-config-client-secret">{t('pluggyConfigs.clientSecret')}</Label>
              <Input
                id="pluggy-config-client-secret"
                type="password"
                autoComplete="off"
                value={clientSecret}
                onChange={(e) => setClientSecret(e.target.value)}
                placeholder={editing ? t('pluggyConfigs.replacementPlaceholder') : t('pluggyConfigs.clientSecretPlaceholder')}
              />
              {editing && <p className="text-xs text-muted-foreground">{t('pluggyConfigs.editCredentialsHint')}</p>}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={save.isPending}>
              {t('common.cancel')}
            </Button>
            <Button onClick={() => save.mutate()} disabled={!canSave}>
              {save.isPending ? t('pluggyConfigs.saving') : t('pluggyConfigs.save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <DeleteConfirmationDialog
        open={!!deleteTarget}
        title={t('pluggyConfigs.deleteTitle')}
        description={t('pluggyConfigs.deleteDescription', { name: deleteTarget?.name ?? '' })}
        isPending={remove.isPending}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && remove.mutate(deleteTarget.id)}
      />
    </section>
  )
}
