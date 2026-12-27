# Securo frontend

React 19, TypeScript, Vite 8, Tailwind 4, TanStack Query and react-router. The app is served on
`:3000` by Docker Compose; this package also runs on its own for development.

## Commands

```bash
npm ci                 # install (the lockfile is the source of truth)
npm run dev            # Vite dev server on :5173, proxies /api to :8000
npm run lint           # ESLint
npm run typecheck      # TypeScript project build
npm test               # Vitest (node + jsdom projects)
npm run build          # typecheck + production build + PWA precache check
```

## Storybook

Storybook renders agent chat states and other components against mocked API responses with MSW.
The configuration lives in `.storybook/`; stories sit next to the code as `*.stories.tsx`.

```bash
npm run storybook        # dev server on :6006
npm run build-storybook  # static build in ./storybook-static
```

The agent chat stories are under `src/components/agents/__stories__/`:

- `chat-panel.stories.tsx` covers the chat panel states: empty, history, proposals, navigation,
  memory, streaming, tools, errors, attachments, voice, mobile and RTL.
- `global-chat-panel.stories.tsx` covers the docked, floating, history, no-agent and managed
  assistant states.
- `agent-button.stories.tsx` covers idle, working and unread states of the top-bar button.

Storybook uses its own `.storybook/vite.config.ts`, so the app's PWA service worker does not
intercept stories or mocked requests. The generated `.storybook/public/mockServiceWorker.js`
belongs to MSW; refresh it with `npx msw init .storybook/public --save` after upgrading `msw`.

## Layout

- `src/pages/` route-level screens, lazy loaded in `src/App.tsx`.
- `src/components/` shared and feature components, `src/components/ui/` is the shadcn-style kit.
- `src/components/agents/` agent chat, proposals, knowledge, memory, tools and routines.
- `src/contexts/` auth, workspace, collection and sidebar state.
- `src/lib/` API client (`api.ts`), query invalidation, formatting, i18n and agent streams.
- `src/locales/` translation bundles; every user-facing key must be added to all locales.
- `docs/DESIGN.md` at the repo root records the interface conventions.
