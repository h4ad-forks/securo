import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Check, ChevronDown, Copy, KeyRound, Loader2, Plug } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Hint } from '@/components/ui/tooltip'
import { Tag } from '@/components/agents/management/primitives'
import { agents } from '@/lib/api'

type ClientId = 'claude' | 'openai'

const MASKED_TOKEN = '•'.repeat(24)

/**
 * Icon-only copy action. The value stays in the click closure, never rendered
 * into the DOM, so a masked token field or snippet keeps the secret masked.
 */
function CopyButton({
  value,
  label,
  className,
}: {
  value: string
  label: string
  className?: string
}) {
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)
  const copiedLabel = copied ? t('agents.mcpExternal.copied', 'Copied') : label
  return (
    <Hint label={copiedLabel}>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={copiedLabel}
        className={`size-11 text-muted-foreground sm:size-8 ${className ?? ''}`}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value)
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
          } catch {
            toast.error(t('agents.mcpExternal.copyFailed', 'Copy failed'))
          }
        }}
      >
        {copied ? <Check aria-hidden="true" className="size-3.5" /> : <Copy aria-hidden="true" className="size-3.5" />}
      </Button>
    </Hint>
  )
}

function CodeBlock({ display, copy, label }: { display: string; copy: string; label: string }) {
  return (
    <div className="relative" dir="ltr">
      <pre className="overflow-x-auto whitespace-pre rounded-lg border border-border bg-muted/40 p-3 pe-11 text-[11.5px] leading-relaxed">
        <code>{display}</code>
      </pre>
      <div className="absolute end-1 top-1">
        <CopyButton value={copy} label={label} />
      </div>
    </div>
  )
}

// Builds the per-client integration snippet. Kept as a function so the
// shapes stay co-located with their labels and easy to extend.
function clientConfigFor(client: ClientId, url: string, token: string): string {
  if (client === 'claude') {
    // Works for Claude Desktop, Claude Code (.mcp.json), and Cursor.
    return JSON.stringify(
      {
        mcpServers: {
          securo: {
            url,
            headers: { Authorization: `Bearer ${token}` },
          },
        },
      },
      null,
      2,
    )
  }
  // OpenAI Responses API tool spec, for the `tools` array of an API call.
  return JSON.stringify(
    {
      type: 'mcp',
      server_label: 'securo',
      server_url: url,
      headers: { Authorization: `Bearer ${token}` },
      require_approval: 'never',
    },
    null,
    2,
  )
}

function curlFor(url: string, token: string): string {
  return `curl -X POST ${url} \\\n  -H "Authorization: Bearer ${token}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`
}

/**
 * External access lives in the providers aside: the endpoint any MCP client
 * can reach, and a user-scoped token generated on demand. The token stays in
 * memory and is masked in the page; copy actions put the real value on the
 * clipboard. Securo never stores or shows the token again.
 */
export function McpExternalPanel({ canWrite = true }: { canWrite?: boolean }) {
  const { t } = useTranslation()
  const { data: info, isLoading, isError, refetch } = useQuery({
    queryKey: ['agents-info'],
    queryFn: () => agents.info(),
  })
  const [result, setResult] = useState<{ token: string; expiresInDays: number } | null>(null)
  const [client, setClient] = useState<ClientId>('claude')

  const mintMut = useMutation({
    mutationFn: () => agents.mcpTokens.create(),
    onSuccess: (res) => {
      setResult({ token: res.token, expiresInDays: res.expires_in_days })
      setClient('claude')
    },
    onError: () => toast.error(t('agents.mcpExternal.mintFailed', 'Could not mint token')),
  })

  const header = (
    <div className="flex items-center gap-2">
      <span
        aria-hidden="true"
        className="grid size-[26px] place-items-center rounded-[7px] bg-accent text-accent-foreground"
      >
        <Plug className="size-3.5" />
      </span>
      <h2 id="external-access-title" className="text-[13.5px] font-semibold tracking-tight text-foreground">
        {t('agents.providers.external.title', 'External access')}
      </h2>
    </div>
  )

  if (isLoading) {
    return (
      <section
        aria-labelledby="external-access-title"
        data-testid="external-access"
        className="rounded-xl border border-border bg-card p-4 shadow-sm"
      >
        {header}
        <p className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 aria-hidden="true" className="size-3.5 animate-spin motion-reduce:animate-none" />
          {t('agents.loading', 'Loading…')}
        </p>
      </section>
    )
  }

  if (isError || !info) {
    return (
      <section
        aria-labelledby="external-access-title"
        data-testid="external-access"
        className="rounded-xl border border-border bg-card p-4 shadow-sm"
      >
        {header}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <p className="min-w-0 flex-1 text-xs leading-relaxed text-muted-foreground">
            {t('agents.providers.external.unavailable', "External access settings aren't available right now.")}
          </p>
          <Button type="button" size="sm" variant="outline" className="h-11 px-2.5 text-xs sm:h-8" onClick={() => refetch()}>
            {t('common.retry', 'Retry')}
          </Button>
        </div>
      </section>
    )
  }

  // Prefer the backend-configured URL (AGENTS_EXTERNAL_MCP_URL) so deployments
  // behind an ingress/reverse proxy can point at a custom host/subpath/port.
  // Fall back to the direct :8765 endpoint derived from the browser location,
  // which matches the default Docker Compose setup.
  const url = info.external_mcp_url || `${window.location.protocol}//${window.location.hostname}:8765/mcp`
  const ttlDays = info.mcp_external_ttl_days ?? result?.expiresInDays ?? 30
  const token = result?.token ?? null

  return (
    <section
      aria-labelledby="external-access-title"
      data-testid="external-access"
      className="rounded-xl border border-border bg-card p-4 shadow-sm"
    >
      {header}
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
        {t(
          'agents.providers.external.description',
          "Connect Claude Desktop, ChatGPT or your own client to Securo's MCP server.",
        )}
      </p>

      <div className="mt-3">
        <div className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.04em] text-muted-foreground">
          {t('agents.providers.external.endpoint', 'Endpoint')}
        </div>
        <div className="flex min-h-9 items-center gap-1 rounded-lg border border-border bg-muted/40 ps-2.5 pe-0.5">
          <code dir="ltr" className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-muted-foreground">
            {url}
          </code>
          <CopyButton
            value={url}
            label={t('agents.providers.external.copyEndpoint', 'Copy endpoint URL')}
          />
        </div>
      </div>

      {canWrite ? (
        <div className="mt-3">
          <div className="mb-1.5 flex items-center gap-1.5">
            <span className="text-[11px] font-medium uppercase tracking-[0.04em] text-muted-foreground">
              {t('agents.providers.external.token', 'Token')}
            </span>
            <Tag>{t('agents.providers.external.shownOnce', 'Shown once')}</Tag>
          </div>
          <div className="flex min-h-9 items-center gap-1 rounded-lg border border-border bg-muted/40 ps-2.5 pe-0.5">
            <code
              dir="ltr"
              aria-label={token ? t('agents.providers.external.tokenMasked', 'Generated token (masked)') : undefined}
              className="min-w-0 flex-1 truncate font-mono text-[11.5px] tracking-[0.06em] text-muted-foreground"
            >
              {MASKED_TOKEN}
            </code>
            {token ? (
              <CopyButton value={token} label={t('agents.providers.external.copyToken', 'Copy token')} />
            ) : (
              <span className="grid size-7 place-items-center text-muted-foreground" aria-hidden="true">
                <KeyRound className="size-3.5" />
              </span>
            )}
          </div>
          {!token ? (
            <>
              <Button
                type="button"
                size="sm"
                className="mt-2 h-11 w-full gap-1.5 text-xs sm:h-9"
                disabled={mintMut.isPending}
                onClick={() => mintMut.mutate()}
              >
                {mintMut.isPending ? (
                  <Loader2 aria-hidden="true" className="size-3.5 animate-spin motion-reduce:animate-none" />
                ) : (
                  <KeyRound aria-hidden="true" className="size-3.5" />
                )}
                {mintMut.isPending
                  ? t('agents.mcpExternal.minting', 'Generating…')
                  : t('agents.mcpExternal.mint', 'Generate token')}
              </Button>
              <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted-foreground">
                {t(
                  'agents.providers.external.ttlHint',
                  'Tokens expire in {{days}} days and are scoped to your user.',
                  { days: ttlDays },
                )}
              </p>
            </>
          ) : (
            <>
              <p role="status" className="mt-1.5 text-[11.5px] leading-relaxed text-muted-foreground">
                {t(
                  'agents.providers.external.tokenWarning',
                  'Copy the token now. Securo does not store it, so it cannot be shown again.',
                )}
              </p>
              <details className="group mt-2 rounded-lg border border-border bg-muted/20">
                <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium text-muted-foreground [&::-webkit-details-marker]:hidden">
                  <ChevronDown
                    aria-hidden="true"
                    className="size-3.5 transition-transform group-open:rotate-180 motion-reduce:transition-none"
                  />
                  {t('agents.providers.external.clientSetup', 'Client setup')}
                </summary>
                <div className="space-y-2.5 border-t border-border p-2.5">
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    {t(
                      'agents.providers.external.maskedNote',
                      'The token is masked here; copying a snippet copies the full configuration.',
                    )}
                  </p>
                  <div>
                    <div className="mb-1 text-[11px] font-medium text-muted-foreground">
                      {t('agents.mcpExternal.snippets.clientConfig', 'Client integration')}
                    </div>
                    <Tabs value={client} onValueChange={(value) => setClient(value as ClientId)}>
                      <TabsList className="h-8">
                        <TabsTrigger value="claude" className="px-2 py-1 text-[11px]">
                          {t('agents.mcpExternal.clients.claude', 'Claude Desktop / Code / Cursor')}
                        </TabsTrigger>
                        <TabsTrigger value="openai" className="px-2 py-1 text-[11px]">
                          {t('agents.mcpExternal.clients.openai', 'OpenAI Responses API')}
                        </TabsTrigger>
                      </TabsList>
                      {(['claude', 'openai'] as const).map((id) => (
                        <TabsContent key={id} value={id} className="mt-1.5">
                          <CodeBlock
                            display={clientConfigFor(id, url, '•'.repeat(12))}
                            copy={clientConfigFor(id, url, token)}
                            label={t('agents.providers.external.copySnippet', 'Copy snippet')}
                          />
                        </TabsContent>
                      ))}
                    </Tabs>
                  </div>
                  <div>
                    <div className="mb-1 text-[11px] font-medium text-muted-foreground">
                      {t('agents.mcpExternal.snippets.curl', 'curl example')}
                    </div>
                    <CodeBlock
                      display={curlFor(url, '•'.repeat(12))}
                      copy={curlFor(url, token)}
                      label={t('agents.providers.external.copySnippet', 'Copy snippet')}
                    />
                  </div>
                </div>
              </details>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-2 h-11 w-full text-xs sm:h-8"
                disabled={mintMut.isPending}
                onClick={() => mintMut.mutate()}
              >
                {t('agents.mcpExternal.regenerate', 'Generate another')}
              </Button>
              <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted-foreground">
                {t(
                  'agents.providers.external.ttlHint',
                  'Tokens expire in {{days}} days and are scoped to your user.',
                  { days: ttlDays },
                )}
              </p>
            </>
          )}
        </div>
      ) : (
        <p className="mt-3 text-[11.5px] leading-relaxed text-muted-foreground">
          {t(
            'agents.providers.external.writeOnly',
            'A workspace editor or owner can generate a token.',
          )}
        </p>
      )}
    </section>
  )
}
