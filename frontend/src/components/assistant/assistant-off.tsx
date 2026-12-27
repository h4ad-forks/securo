import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Check, Copy, Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/contexts/auth-context'
import { Button } from '@/components/ui/button'

const AGENTS_SETTING = 'AGENTS_ENABLED=true'

/**
 * The quiet full-page state for `/assistant` while the server has the
 * assistant off (AGENTS_ENABLED=false). The flag lives in the server
 * environment, so there is no toggle to fake here: only an administrator sees
 * the setting to copy into the server configuration.
 */
export function AssistantOff() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const isAdmin = user?.is_superuser === true
  const [copied, setCopied] = useState(false)
  const copyLabel = t('agents.off.copy', 'Copy')

  const copySetting = async () => {
    try {
      await navigator.clipboard.writeText(AGENTS_SETTING)
      setCopied(true)
      toast.success(t('agents.off.copiedToast', 'Setting copied'))
    } catch {
      toast.error(t('agents.off.copyFailed', "Couldn't copy the setting"))
    }
  }

  return (
    <main
      className="flex min-h-dvh w-full flex-col items-center justify-center bg-background px-5 py-10 text-foreground"
      data-testid="assistant-off"
    >
      <div className="flex w-full max-w-[420px] flex-col items-center text-center">
        <span className="mb-3.5 grid size-10 place-items-center rounded-xl border border-border bg-card text-muted-foreground">
          <Sparkles className="size-5" aria-hidden="true" />
        </span>
        <h1 className="text-lg font-semibold text-foreground">
          {t('agents.off.title', 'Assistant is off')}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {t(
            'agents.off.body',
            'An administrator turned the assistant off for this server. It stays off until an administrator turns it back on in the server configuration and restarts Securo.',
          )}
        </p>

        {isAdmin ? (
          <div
            className="mt-5 w-full rounded-xl border border-border bg-card px-4 py-3 text-start"
            data-testid="assistant-off-admin"
          >
            <p className="text-xs font-medium text-muted-foreground">
              {t('agents.off.adminTitle', 'Server configuration')}
            </p>
            <p className="mt-1 text-[13px] leading-relaxed text-foreground">
              {t(
                'agents.off.adminInstruction',
                'Turn the assistant on with this setting in the server environment, then restart Securo.',
              )}
            </p>
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/50 py-1 pe-1 ps-3">
              <code className="min-w-0 break-all font-mono text-xs text-foreground">
                {AGENTS_SETTING}
              </code>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void copySetting()}
                data-testid="assistant-off-copy"
                className="h-11 shrink-0 gap-1.5 px-3 text-xs lg:h-8"
              >
                {copied ? (
                  <Check className="size-3.5" aria-hidden="true" />
                ) : (
                  <Copy className="size-3.5" aria-hidden="true" />
                )}
                {copied ? t('agents.off.copied', 'Copied') : copyLabel}
              </Button>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              {t('agents.off.adminNote', 'There is no in-app switch for the assistant.')}
            </p>
          </div>
        ) : null}

        <Button asChild variant="outline" className="mt-5 h-11 px-4 lg:h-9">
          <Link to="/" data-testid="assistant-off-back">
            {t('agents.off.back', 'Back to Securo')}
          </Link>
        </Button>
      </div>
    </main>
  )
}
