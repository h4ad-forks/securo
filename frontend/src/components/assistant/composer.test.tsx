import { useState } from 'react'
import { fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Agent } from '@/lib/api'
import { addAttachments, type ChatAttachmentFile } from '@/lib/chat-attachments'
import { renderWithProviders } from '@/test/utils'
import { AssistantComposer, type AssistantComposerProps } from './composer'

const finance: Agent = {
  id: 'agent-finance',
  name: 'Finance assistant',
  description: null,
  system_prompt: '',
  icon: 'sparkles',
  color: '#6366F1',
  connection_id: null,
  provider: null,
  model: 'gpt-4.1-mini',
  temperature: 0.4,
  max_history_messages: 20,
  top_n: 5,
  similarity_threshold: 0.3,
  extra: {},
  auto_context: true,
  is_default: true,
  is_archived: false,
  conversation_count: 0,
  knowledge_count: 0,
  created_at: '2026-12-01T10:00:00Z',
  updated_at: '2026-12-01T10:00:00Z',
}
const budget: Agent = { ...finance, id: 'agent-budget', name: 'Budget watcher', is_default: false, color: '#0EA5E9' }

type Props = Omit<AssistantComposerProps, 'input' | 'onInputChange' | 'inputRef'>

function Harness(props: Partial<Props> & { initialInput?: string }) {
  const [input, setInput] = useState(props.initialInput ?? '')
  const [attachments, setAttachments] = useState<ChatAttachmentFile[]>([])
  const inputRef = { current: null as HTMLTextAreaElement | null }
  const merged: AssistantComposerProps = {
    agent: finance,
    agents: [finance, budget],
    input,
    onInputChange: setInput,
    inputRef,
    onSend: vi.fn(),
    onStop: vi.fn(),
    streaming: false,
    canStop: false,
    voiceInputEnabled: false,
    voiceState: 'idle',
    onVoiceText: vi.fn(),
    onVoiceError: vi.fn(),
    onVoiceStateChange: vi.fn(),
    attachments,
    onAttach: (files) => setAttachments((current) => addAttachments(current, files).next),
    onDetach: (index) => setAttachments((current) => current.filter((_, i) => i !== index)),
    ...props,
  }
  return <AssistantComposer {...merged} />
}

describe('AssistantComposer', () => {
  it('disables Send until there is text, then sends with Enter and keeps Shift+Enter for a newline', async () => {
    const onSend = vi.fn()
    const { user } = renderWithProviders(<Harness onSend={onSend} />)
    const textarea = screen.getByRole('textbox', { name: 'Message Finance assistant' })
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled()
    await user.type(textarea, 'How much did I spend?')
    const send = screen.getByRole('button', { name: 'Send message' })
    expect(send).toBeEnabled()
    fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: true })
    expect(onSend).not.toHaveBeenCalled()
    fireEvent.keyDown(textarea, { key: 'Enter' })
    expect(onSend).toHaveBeenCalledTimes(1)
    await user.click(send)
    expect(onSend).toHaveBeenCalledTimes(2)
  })

  it('swaps Send for a red square Stop while streaming and stops with Escape', () => {
    const onStop = vi.fn()
    renderWithProviders(<Harness streaming canStop onStop={onStop} initialInput="Question" />)
    expect(screen.queryByRole('button', { name: 'Send message' })).not.toBeInTheDocument()
    const stop = screen.getByRole('button', { name: 'Stop the answer' })
    expect(stop).toBeEnabled()
    expect(stop.className).toContain('bg-rose-600')
    fireEvent.click(stop)
    expect(onStop).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Message Finance assistant' }), { key: 'Escape' })
    expect(onStop).toHaveBeenCalledTimes(2)
    expect(screen.getByText('Esc')).toBeInTheDocument()
  })

  it('shows an error surface that can be dismissed', () => {
    const onDismissError = vi.fn()
    renderWithProviders(
      <Harness error="This month's limit has been reached." onDismissError={onDismissError} />,
    )
    expect(screen.getByRole('alert')).toHaveTextContent("This month's limit has been reached.")
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(onDismissError).toHaveBeenCalled()
  })

  it('attaches files from the picker, shows them and removes them', async () => {
    const { user } = renderWithProviders(<Harness />)
    const input = screen.getByTestId('assistant-attachment-input') as HTMLInputElement
    fireEvent.change(input, {
      target: { files: [new File(['hello'], 'receipt.pdf', { type: 'application/pdf' })] },
    })
    expect(await screen.findByText('receipt.pdf')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Remove receipt.pdf' }))
    expect(screen.queryByText('receipt.pdf')).not.toBeInTheDocument()
  })

  it('picks another agent from the composer pill', async () => {
    const onPickAgent = vi.fn()
    const { user } = renderWithProviders(<Harness onPickAgent={onPickAgent} />)
    await user.click(screen.getByRole('button', { name: 'Agent: Finance assistant' }))
    await user.click(await screen.findByRole('menuitem', { name: /Budget watcher/ }))
    expect(onPickAgent).toHaveBeenCalledWith('agent-budget')
  })

  it('shows the voice button and its transcribing placeholder when voice input is on', () => {
    renderWithProviders(<Harness voiceInputEnabled voiceState="transcribing" />)
    expect(screen.getByRole('textbox', { name: 'Message Finance assistant' })).toHaveAttribute(
      'placeholder',
      'Transcribing…',
    )
    expect(screen.getByRole('button', { name: 'Speak your message' })).toBeInTheDocument()
  })
})
