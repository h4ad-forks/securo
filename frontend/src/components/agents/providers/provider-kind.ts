import type { TFunction } from 'i18next'
import type { LlmConnectionKind } from '@/lib/api'

export interface ProviderKindInfo {
  label: string
  needsBaseUrl: boolean
  needsKey: boolean
  modelHint: string
  urlHint: string
  defaultModel?: string
}

/**
 * How each provider kind is shown and what its form asks for. Labels are kept
 * as English defaults so the same copy serves the row tag and the form select.
 */
export const PROVIDER_KIND_INFO: Record<LlmConnectionKind, ProviderKindInfo> = {
  ollama: {
    label: 'Ollama',
    needsBaseUrl: false,
    needsKey: false,
    modelHint: 'llama3.1:8b',
    urlHint: 'http://host.docker.internal:11434',
  },
  // OpenAI + Anthropic ship a sensible default model so non-tech users
  // don't need to know which id to type. Self-hosted kinds (Ollama,
  // OpenAI-compatible) intentionally have NO default: the right model
  // depends on what the user actually has installed/loaded.
  openai: {
    label: 'OpenAI',
    needsBaseUrl: false,
    needsKey: true,
    modelHint: 'gpt-4o-mini',
    urlHint: '',
    defaultModel: 'gpt-4o-mini',
  },
  anthropic: {
    label: 'Anthropic',
    needsBaseUrl: false,
    needsKey: true,
    modelHint: 'claude-haiku-4-5',
    urlHint: '',
    defaultModel: 'claude-haiku-4-5',
  },
  openai_compatible: {
    label: 'OpenAI-compatible (LM Studio, vLLM, Groq, Together, …)',
    needsBaseUrl: true,
    needsKey: false,
    modelHint: 'llama3.1-70b',
    urlHint: 'http://192.168.1.142:1234',
  },
}

const SINGLE_WORD_LABELS: Partial<Record<LlmConnectionKind, string>> = {
  ollama: 'Ollama',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  openai_compatible: 'OpenAI-compatible',
}

export function providerKindLabel(kind: LlmConnectionKind, t?: TFunction): string {
  const info = PROVIDER_KIND_INFO[kind]
  const fallback = SINGLE_WORD_LABELS[kind] ?? info.label
  return t ? t(`agents.providers.kind.${kind}`, fallback) : fallback
}
