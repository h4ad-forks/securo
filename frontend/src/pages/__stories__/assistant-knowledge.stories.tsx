import type { Meta, StoryObj } from '@storybook/react-vite'
import { delay, http, HttpResponse } from 'msw'
import type { AgentMemoryList, KnowledgeDoc } from '@/lib/api'
import AssistantKnowledgePage from '@/pages/assistant-knowledge'
import { financeAgent, storyDate } from './assistant-story-fixtures'

const docs: KnowledgeDoc[] = [
  {
    id: 'story-budget-notes',
    agent_id: financeAgent.id,
    title: 'Household budget notes.md',
    source: 'file',
    mime: 'text/markdown',
    size_bytes: 2_400,
    status: 'ready',
    error: null,
    chunk_count: 3,
    pinned: true,
    created_at: storyDate,
    updated_at: storyDate,
  },
]

const emptyMemory: AgentMemoryList = {
  enabled: true,
  general: [],
  mine: [],
  can_edit_general: true,
  mine_used: 0,
  general_used: 0,
  max_entries: 100,
  max_chars: 2_000,
}

const memory: AgentMemoryList = {
  ...emptyMemory,
  general: [{
    id: 'story-household-memory',
    scope: 'general',
    agent_only: false,
    content: 'Use the household grocery budget for purchases from Cedar Market.',
    source: 'person',
    created_at: storyDate,
    updated_at: storyDate,
  }],
  mine: [{
    id: 'story-alex-memory',
    scope: 'person',
    agent_only: false,
    content: 'Alex Example prefers spending summaries grouped by category.',
    source: 'agent',
    created_at: storyDate,
    updated_at: storyDate,
  }],
  mine_used: 1,
  general_used: 1,
}

function managedHandlers(state: 'populated' | 'empty' | 'loading') {
  const documents = state === 'empty' ? [] : docs

  return [
    http.get('/api/info', () => HttpResponse.json({
      features: { agents: true, managed: true, plugins: false },
      account_management_url: null,
    })),
    http.get('/api/admin/default-colors', () => HttpResponse.json({ light: null, dark: null })),
    http.get('/api/agents/default', async () => {
      if (state === 'loading') await delay('infinite')
      return HttpResponse.json({ ...financeAgent, knowledge_count: documents.length })
    }),
    http.get('/api/agents/story-finance/knowledge', () =>
      HttpResponse.json({ items: documents, total: documents.length })),
    http.get('/api/agents/memory', () => HttpResponse.json(state === 'empty' ? emptyMemory : memory)),
  ]
}

const meta = {
  title: 'Agents/Pages/Assistant knowledge',
  component: AssistantKnowledgePage,
  parameters: { layout: 'fullscreen', route: '/assistant/knowledge' },
} satisfies Meta<typeof AssistantKnowledgePage>

export default meta
type Story = StoryObj<typeof meta>

export const AssistantKnowledgePopulated: Story = {
  parameters: { msw: { handlers: managedHandlers('populated') } },
}

export const AssistantKnowledgeEmpty: Story = {
  parameters: { msw: { handlers: managedHandlers('empty') } },
}

export const AssistantKnowledgeLoading: Story = {
  parameters: { msw: { handlers: managedHandlers('loading') } },
}
