/* eslint-disable react-refresh/only-export-components */
import React, { useEffect, useMemo, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { withThemeByClassName } from '@storybook/addon-themes'
import type { Decorator, Preview } from '@storybook/react-vite'
import { http, HttpResponse } from 'msw'
import { setupWorker } from 'msw/browser'
import { mswLoader } from 'msw-storybook-addon/csf3'
import { I18nextProvider } from 'react-i18next'
import { MemoryRouter } from 'react-router-dom'

import '../src/index.css'
import i18n from '../src/lib/i18n'
import { AuthContext } from '../src/contexts/auth-context'
import { WorkspaceContext } from '../src/contexts/workspace-context'

type AuthContextType = NonNullable<React.ContextType<typeof AuthContext>>
type WorkspaceContextType = NonNullable<React.ContextType<typeof WorkspaceContext>>
import { SidebarStateProvider } from '../src/contexts/sidebar-state-provider'
import { TooltipProvider } from '../src/components/ui/tooltip'
import { Toaster } from '../src/components/ui/sonner'
import type { User, Workspace } from '../src/types'

const storyUser: User = {
  id: 'user-story',
  email: 'alex@example.com',
  is_active: true,
  is_superuser: false,
  is_verified: true,
  is_2fa_enabled: false,
  preferences: {
    language: 'en',
    currency_display: 'BRL',
    display_name: 'Alex Example',
    onboarding_completed: true,
    first_access_confirmed: true,
  },
}

const storyWorkspace: Workspace = {
  id: 'workspace-story',
  name: 'Personal',
  kind: 'personal',
  is_archived: false,
  status: 'active',
  default_currency: 'BRL',
  locale: 'en',
  timezone: 'America/Sao_Paulo',
  tax_jurisdiction: 'BR',
  icon: null,
  color: null,
  created_at: '2026-01-01T12:00:00Z',
  created_by_user_id: storyUser.id,
  managed_by_user_id: null,
  role: 'owner',
  enabled_modules: [],
}

const noop = () => undefined

const storyAuth: AuthContextType = {
  user: storyUser,
  token: 'story-token',
  isLoading: false,
  sessionUnreachable: false,
  retrySession: noop,
  login: async () => ({ requires_2fa: false }),
  verify2fa: async () => undefined,
  loginWithToken: noop,
  register: async () => undefined,
  updateUser: noop,
  logout: noop,
}

const storyWorkspaces: WorkspaceContextType = {
  current: storyWorkspace,
  requestWorkspaceId: storyWorkspace.id,
  workspaces: [storyWorkspace],
  isLoading: false,
  loadFailed: false,
  switchWorkspace: async () => undefined,
  refresh: async () => undefined,
  role: 'owner',
  canManage: true,
  canWrite: true,
  enabledModules: [],
  hasModule: () => true,
}

/** Endpoints every agent story reads; a story can override any of them. */
const defaultHandlers = [
  http.get('/api/info', () =>
    HttpResponse.json({
      features: {
        agents: true,
        performance_benchmarks: true,
        plugins: false,
        document_ai: false,
        voice_input: false,
        category_fallback: false,
        category_fallback_settings: false,
        managed: false,
      },
      account_management_url: null,
    }),
  ),
  http.get('/api/agents/voice-input/status', () =>
    HttpResponse.json({ enabled: false, connection_name: null, model: null }),
  ),
  http.get('/api/agents/connections', () =>
    HttpResponse.json([
      {
        id: 'conn-openai',
        name: 'OpenAI',
        kind: 'openai',
        base_url: null,
        default_model: 'gpt-4.1-mini',
        extra: {},
        is_default: true,
        has_api_key: true,
        created_at: '2026-01-02T12:00:00Z',
        updated_at: '2026-01-02T12:00:00Z',
      },
    ]),
  ),
  http.get('/api/quotas/mine', () => HttpResponse.json({ counters: [], info_url: null })),
  http.get('/api/admin/number-format', () => HttpResponse.json({ format: 'auto' })),
  http.get('/api/admin/date-format', () => HttpResponse.json({ format: 'auto' })),
]

type DecoratorArgs = Parameters<Decorator>

function StoryProviders({ story: Story, context }: { story: DecoratorArgs[0]; context: DecoratorArgs[1] }) {
  const globalLocale = typeof context.globals.locale === 'string' ? context.globals.locale : undefined
  const locale = (context.parameters.locale as string | undefined) ?? globalLocale ?? 'en'
  const direction = (context.parameters.direction as 'ltr' | 'rtl' | undefined) ?? i18n.dir(locale)
  const route = (context.parameters.route as string | undefined) ?? '/agents'
  const queryClient = useMemo(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: false, gcTime: 0, staleTime: 0, refetchOnWindowFocus: false },
          mutations: { retry: false },
        },
      }),
    // A fresh cache per story keeps one story's mocked responses out of the next.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [context.id],
  )

  useEffect(() => {
    void i18n.changeLanguage(locale)
    document.documentElement.lang = locale
    document.documentElement.dir = direction
  }, [direction, locale])

  const body: ReactNode = (
    <div className="min-h-screen bg-background text-foreground">
      <Story />
      <Toaster />
    </div>
  )

  return (
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <AuthContext.Provider value={storyAuth}>
          <WorkspaceContext.Provider value={storyWorkspaces}>
            <SidebarStateProvider>
              <TooltipProvider>
                <MemoryRouter initialEntries={[route]}>{body}</MemoryRouter>
              </TooltipProvider>
            </SidebarStateProvider>
          </WorkspaceContext.Provider>
        </AuthContext.Provider>
      </QueryClientProvider>
    </I18nextProvider>
  )
}

const withProviders: Decorator = (Story, context) => (
  <StoryProviders story={Story} context={context} />
)

const preview: Preview = {
  loaders: [
    mswLoader(async () => {
      const worker = setupWorker(...defaultHandlers)
      await worker.start({
        onUnhandledRequest: 'bypass',
        serviceWorker: { url: '/mockServiceWorker.js' },
      })
      return worker
    }),
  ],
  decorators: [
    withThemeByClassName({
      themes: { light: '', dark: 'dark' },
      defaultTheme: 'light',
      parentSelector: 'html',
    }),
    withProviders,
  ],
  initialGlobals: { locale: 'en' },
  globalTypes: {
    locale: {
      name: 'Locale',
      description: 'Interface language',
      toolbar: {
        icon: 'globe',
        items: [
          { value: 'en', title: 'English' },
          { value: 'pt-BR', title: 'Português (BR)' },
          { value: 'he', title: 'עברית' },
        ],
      },
    },
  },
  parameters: {
    options: {
      storySort: {
        order: ['Agents', ['Ask panel', 'Assistant workspace', 'Agent button', 'Pages']],
      },
    },
    layout: 'fullscreen',
    controls: { expanded: true },
  },
}

export default preview
