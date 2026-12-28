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

The agent and assistant stories are under `src/components/assistant/__stories__/`,
`src/components/agents/__stories__/` and `src/components/agents/management/__stories__/`:

- `src/components/assistant/__stories__/assistant-workspace.stories.tsx` covers the Assistant
  workspace states: answer, working, proposal waiting and new thread.
- `src/components/assistant/__stories__/ask-panel.stories.tsx` covers the docked Ask panel states:
  empty, thread, history, proposal waiting, live work, managed assistant, no agent and mobile
  sheet.
- `src/components/agents/management/__stories__/management-pages.stories.tsx` covers the Agents
  directory, Agent studio tabs (Profile, Knowledge & memory, Tools, Routines) and AI providers.
- `src/components/agents/__stories__/answer-blocks.stories.tsx` covers the inline answer figures:
  stat row, ranked bars, source line and a full spending answer rendered through Markdown.
- `src/components/agents/__stories__/agent-button.stories.tsx` covers idle, working and unread
  states of the top-bar button.

Storybook uses its own `.storybook/vite.config.ts`, so the app's PWA service worker does not
intercept stories or mocked requests. The generated `.storybook/public/mockServiceWorker.js`
belongs to MSW; refresh it with `npx msw init .storybook/public --save` after upgrading `msw`.

## Layout

- `src/pages/` route-level screens, lazy loaded in `src/App.tsx`.
- `src/components/` shared and feature components, `src/components/ui/` is the shadcn-style kit.
- `src/components/agents/` agent proposals, knowledge, memory, tools, routines, attachments and
  the inline answer blocks (`answer-blocks.tsx`, rendered from fenced blocks in Markdown).
- `src/components/agents/management/` management page shell, primitives and profile panel.
- `src/components/agents/providers/` AI provider card, provider row and voice input section.
- `src/components/assistant/` Assistant workspace, docked Ask panel, thread rail, timeline,
  composer and work fold.
- `src/contexts/` auth, workspace, collection and sidebar state.
- `src/lib/` API client (`api.ts`), query invalidation, formatting, i18n and agent streams.
- `src/locales/` translation bundles; every user-facing key must be added to all locales.
- `docs/DESIGN.md` at the repo root records the interface conventions.
