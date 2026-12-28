import type { Agent } from '@/lib/api'

export const storyDate = '2026-12-25T12:00:00Z'

export const financeAgent: Agent = {
  id: 'story-finance',
  name: 'Finance assistant',
  description: 'Reviews spending and budgets.',
  system_prompt: '',
  icon: 'sparkles',
  color: '#4f46e5',
  connection_id: null,
  provider: null,
  model: 'gpt-4.1-mini',
  temperature: 0.4,
  max_history_messages: 20,
  top_n: 5,
  similarity_threshold: 0.3,
  extra: {},
  auto_context: true,
  memory_enabled: true,
  is_archived: false,
  is_default: true,
  conversation_count: 1,
  knowledge_count: 1,
  created_at: storyDate,
  updated_at: storyDate,
}
