import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { agents } from '@/lib/api'
import type { LlmConnection, LlmConnectionKind } from '@/lib/api'
import { extractApiError } from '@/lib/api-errors'
import { PROVIDER_KIND_INFO, providerKindLabel } from './providers/provider-kind'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  connection?: LlmConnection | null
}

export function ConnectionFormDialog({ open, onOpenChange, connection }: Props) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const isEdit = !!connection

  const [name, setName] = useState('')
  const [kind, setKind] = useState<LlmConnectionKind>('ollama')
  const [baseUrl, setBaseUrl] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [keyTouched, setKeyTouched] = useState(false)
  const [defaultModel, setDefaultModel] = useState('')
  // Track whether the user typed in the model field. If they didn't,
  // switching kinds re-seeds the field with the new kind's default
  // model (where one exists). Once they type, we never overwrite.
  const [modelTouched, setModelTouched] = useState(false)
  const [isDefault, setIsDefault] = useState(false)

  /** Switch the connector kind and, when the user is in the create
   *  flow and hasn't customized the model field, auto-fill the new
   *  kind's preset (only OpenAI + Anthropic ship one). */
  const handleKindChange = (newKind: LlmConnectionKind) => {
    setKind(newKind)
    if (isEdit) return
    if (modelTouched) return
    setDefaultModel(PROVIDER_KIND_INFO[newKind].defaultModel ?? '')
  }

  const [formSource, setFormSource] = useState<{ connection: typeof connection; open: typeof open } | null>(null)
  if (!formSource || formSource.connection !== connection || formSource.open !== open) {
    setFormSource({ connection, open })
    if (connection) {
      setName(connection.name)
      setKind(connection.kind)
      setBaseUrl(connection.base_url ?? '')
      setApiKey('')
      setKeyTouched(false)
      setDefaultModel(connection.default_model ?? '')
      // Editing a saved connection: treat the field as already
      // user-touched so kind swaps don't clobber what's stored.
      setModelTouched(true)
      setIsDefault(connection.is_default)
    } else {
      setName('')
      setKind('ollama')
      setBaseUrl('')
      setApiKey('')
      setKeyTouched(false)
      // Seed the model field with the initial kind's default (none
      // for ollama). Switching kinds inside the form will re-seed via
      // handleKindChange.
      setDefaultModel(PROVIDER_KIND_INFO.ollama.defaultModel ?? '')
      setModelTouched(false)
      setIsDefault(false)
    }
  }

  const meta = PROVIDER_KIND_INFO[kind]

  const saveMut = useMutation({
    mutationFn: async () => {
      const payload: Parameters<typeof agents.connections.create>[0] = {
        name: name.trim(),
        kind,
        base_url: meta.needsBaseUrl ? baseUrl.trim() || null : baseUrl.trim() || null,
        default_model: defaultModel.trim() || null,
        is_default: isDefault,
      }
      // Only include api_key in the payload if user actually typed one. This
      // preserves the existing key on edits where the user didn't touch the field.
      if (!isEdit || keyTouched) {
        payload.api_key = apiKey || null
      }
      if (isEdit && connection) return agents.connections.update(connection.id, payload)
      return agents.connections.create(payload)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['agent-connections'] })
      onOpenChange(false)
      toast.success(
        isEdit
          ? t('agents.connections.updated', 'Provider updated')
          : t('agents.connections.created', 'Provider added'),
      )
    },
    onError: (err: unknown) => {
      toast.error(extractApiError(err, t('agents.connections.saveFailed', 'Save failed')))
    },
  })

  const submit = () => {
    if (!name.trim()) {
      toast.error(t('agents.connections.nameRequired', 'Name is required'))
      return
    }
    if (meta.needsBaseUrl && !baseUrl.trim()) {
      toast.error(t('agents.connections.baseUrlRequired', 'Endpoint URL is required for this provider'))
      return
    }
    saveMut.mutate()
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {isEdit
              ? t('agents.connections.editTitle', 'Edit AI provider')
              : t('agents.connections.createTitle', 'New AI provider')}
          </DialogTitle>
          <DialogDescription>
            {t(
              'agents.providers.form.description',
              'Keys stay on this server and are never shown again after saving.',
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 py-2">
          <div className="grid gap-2">
            <Label htmlFor="connection-name">{t('agents.connections.name', 'Name')}</Label>
            <Input
              id="connection-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('agents.connections.namePlaceholder', 'My Ollama (local)')}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="connection-kind">{t('agents.connections.kind', 'Provider type')}</Label>
            <Select value={kind} onValueChange={(v) => handleKindChange(v as LlmConnectionKind)} disabled={isEdit}>
              <SelectTrigger id="connection-kind" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(PROVIDER_KIND_INFO) as LlmConnectionKind[]).map((k) => (
                  <SelectItem key={k} value={k}>
                    {providerKindLabel(k, t)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="connection-base-url">
              {t('agents.connections.baseUrl', 'Endpoint URL')}
              {!meta.needsBaseUrl && (
                <span className="ms-1 text-xs text-muted-foreground">
                  ({t('agents.connections.optional', 'optional')})
                </span>
              )}
            </Label>
            <Input
              id="connection-base-url"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder={meta.urlHint || t('agents.connections.baseUrlPlaceholder', 'https://...')}
            />
            {kind === 'ollama' && (
              <p className="text-xs text-muted-foreground">
                {t(
                  'agents.connections.ollamaHint',
                  'If Ollama runs on your host machine, use http://host.docker.internal:11434 (Mac/Windows) or your host IP (Linux).',
                )}
              </p>
            )}
            {kind === 'openai_compatible' && (
              <p className="text-xs text-muted-foreground">
                {t(
                  'agents.connections.openaiCompatHint',
                  'Just paste the host:port (e.g. http://192.168.1.142:1234). The /v1 path is added automatically. From inside Docker on Mac/Windows, replace localhost with host.docker.internal.',
                )}
              </p>
            )}
          </div>
          <div className="grid gap-2">
            <Label htmlFor="connection-api-key">
              {t('agents.connections.apiKey', 'API key / token')}
              {!meta.needsKey && (
                <span className="ms-1 text-xs text-muted-foreground">
                  ({t('agents.connections.optional', 'optional')})
                </span>
              )}
            </Label>
            <Input
              id="connection-api-key"
              type="password"
              autoComplete="off"
              value={apiKey}
              onChange={(e) => {
                setApiKey(e.target.value)
                setKeyTouched(true)
              }}
              placeholder={
                isEdit && connection?.has_api_key
                  ? t('agents.connections.apiKeyPlaceholderEdit', 'Leave blank to keep the existing key')
                  : t('agents.connections.apiKeyPlaceholder', 'sk-... or leave blank for local providers')
              }
            />
            <p className="text-xs text-muted-foreground">
              {t('agents.connections.apiKeyHint', 'Stored encrypted using your instance secret. Never returned by the API.')}
            </p>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="connection-default-model">{t('agents.connections.defaultModel', 'Default model')}</Label>
            <Input
              id="connection-default-model"
              value={defaultModel}
              onChange={(e) => {
                setDefaultModel(e.target.value)
                setModelTouched(true)
              }}
              placeholder={meta.modelHint}
            />
          </div>
          <div className="flex items-start gap-2.5">
            <Switch
              id="connection-default-switch"
              checked={isDefault}
              onCheckedChange={(v) => setIsDefault(!!v)}
              aria-labelledby="connection-default-label"
            />
            <div className="min-w-0">
              <Label
                id="connection-default-label"
                htmlFor="connection-default-switch"
                className="cursor-pointer"
              >
                {t('agents.connections.setAsDefault', 'Use as default for new agents')}
              </Label>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {t(
                  'agents.providers.form.defaultHint',
                  'Agents without their own provider use this one.',
                )}
              </p>
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t('agents.connections.cancel', 'Cancel')}
          </Button>
          <Button type="button" onClick={submit} disabled={saveMut.isPending}>
            {saveMut.isPending && <Loader2 aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />}
            {saveMut.isPending
              ? t('agents.connections.saving', 'Saving…')
              : isEdit
                ? t('agents.connections.save', 'Save')
                : t('agents.connections.create', 'Create')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
