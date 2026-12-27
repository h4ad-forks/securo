import { http, HttpResponse } from 'msw'
import type { AgentMessage } from '@/lib/api'

export type StreamScenario =
  | 'text'
  | 'tool'
  | 'tool-result'
  | 'thinking'
  | 'error'
  | 'stopped'
  | 'quota'
  | 'connection-lost'

interface SseEvent {
  event: string
  data: Record<string, unknown>
}

export function sseText(events: SseEvent[]): string {
  return events
    .map(({ event, data }) => `id: ${crypto.randomUUID()}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
    .join('')
}

export function conversationMessages(
  conversationId: string,
  messages: AgentMessage[] | (() => AgentMessage[]),
) {
  return [
    http.get('/api/agents/conversations/:id/messages', ({ params }) => {
      if (params.id !== conversationId) return HttpResponse.json([])
      return HttpResponse.json(typeof messages === 'function' ? messages() : messages)
    }),
    http.get('/api/agents/conversations/:id/run', () => HttpResponse.json({ run_id: null, status: null })),
    http.post('/api/agents/conversations/:id/read', () => HttpResponse.json({ ok: true })),
    http.post('/api/agents/conversations/:id/generate-title', () => HttpResponse.json({ id: conversationId })),
    http.get('/api/agents/conversations', () => HttpResponse.json([])),
    http.get('/api/agents/conversations/unread', () => HttpResponse.json({ count: 0, items: [] })),
  ]
}

const encoder = new TextEncoder()

function neverEndingStream(events: SseEvent[], closeAfterMs = 60_000): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(sseText(events)))
      setTimeout(() => {
        try {
          controller.close()
        } catch {
          // Already cancelled by an abort.
        }
      }, closeAfterMs)
    },
  })
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' },
  })
}

function pending(signal?: AbortSignal | null): Promise<Response> {
  return new Promise((_, reject) => {
    signal?.addEventListener(
      'abort',
      () => reject(new DOMException('The operation was aborted.', 'AbortError')),
      { once: true },
    )
  })
}

type FetchInput = Parameters<typeof fetch>[0]

function requestUrl(input: FetchInput): string {
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.toString()
  return input.url
}

let restoreFetch: (() => void) | null = null

/** Sends the composer's message into a controlled SSE stream. */
export function installStreamFetch(scenario: StreamScenario): void {
  restoreFetch?.()
  const original = window.fetch.bind(window)
  const conversation = { conversation_id: 'conv-live' }

  window.fetch = (input, init) => {
    const url = requestUrl(input)
    const method = (init?.method ?? (typeof input === 'object' && 'method' in input ? input.method : 'GET')).toUpperCase()

    if (url.includes('/agents/runs/') && url.includes('/events') && method === 'GET') {
      return Promise.reject(new TypeError('Failed to fetch'))
    }
    if (!url.includes('/chat') || method !== 'POST') return original(input, init)

    if (scenario === 'thinking') return pending(init?.signal)
    if (scenario === 'quota') {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            detail: {
              code: 'quota_exceeded',
              counter: 'max_assistant_messages_per_month',
              current: 50,
              maximum: 50,
            },
          }),
          { status: 403, headers: { 'Content-Type': 'application/json' } },
        ),
      )
    }

    const base: SseEvent[] = [
      { event: 'conversation', data: conversation },
      { event: 'run', data: { run_id: 'run-live' } },
    ]

    if (scenario === 'text') {
      return Promise.resolve(
        neverEndingStream([
          ...base,
          { event: 'text_delta', data: { text: 'Let me look at your November spending. ' } },
          {
            event: 'text_delta',
            data: {
              text: 'Dining out came to **R$ 842.30**, with iFood as the biggest payee.',
            },
          },
        ]),
      )
    }

    if (scenario === 'tool' || scenario === 'tool-result') {
      const events: SseEvent[] = [
        ...base,
        { event: 'text_delta', data: { text: `I'll check that for you.` } },
        {
          event: 'tool_call',
          data: {
            tool_name: 'securo__list_transactions',
            tool_args: { category: 'Dining', from: '2026-11-01', to: '2026-11-30' },
          },
        },
      ]
      if (scenario === 'tool-result') {
        events.push(
          {
            event: 'tool_result',
            data: {
              tool_name: 'securo__list_transactions',
              tool_result: {
                ok: true,
                data: { items: [{ description: 'iFood', amount: 64.9 }], total: 14 },
              },
            },
          },
          {
            event: 'text_delta',
            data: {
              text: 'You spent **R$ 842.30** on dining out in November across 14 transactions.',
            },
          },
        )
      }
      return Promise.resolve(neverEndingStream(events))
    }

    if (scenario === 'error' || scenario === 'stopped') {
      const message = scenario === 'stopped' ? 'Stopped.' : 'Agent reached its tool-call limit.'
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            encoder.encode(
              sseText([
                ...base,
                {
                  event: 'error',
                  data: { error_code: scenario === 'stopped' ? 'cancelled' : 'tool_limit', error_message: message },
                },
                { event: 'done', data: { finish_reason: scenario === 'stopped' ? 'cancelled' : 'error' } },
              ]),
            ),
          )
          setTimeout(() => controller.close(), 150)
        },
      })
      return Promise.resolve(new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }))
    }

    if (scenario === 'connection-lost') {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            encoder.encode(
              sseText([
                ...base,
                { event: 'text_delta', data: { text: 'Your dining spend in November was ' } },
              ]),
            ),
          )
          setTimeout(() => controller.close(), 150)
        },
      })
      return Promise.resolve(new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }))
    }

    return pending(init?.signal)
  }
  restoreFetch = () => {
    window.fetch = original
    restoreFetch = null
  }
}

export function resetStreamFetch(): void {
  restoreFetch?.()
}

/** Wait for an element inside the story document, for play functions that
 *  depend on a query settling first. */
export async function waitForSelector<T extends Element = HTMLElement>(
  root: HTMLElement,
  selector: string,
  timeoutMs = 5000,
): Promise<T | null> {
  const doc = root.ownerDocument
  const started = Date.now()
  for (;;) {
    const found = doc.querySelector<T>(selector)
    if (found) return found
    if (Date.now() - started > timeoutMs) return null
    await new Promise((resolve) => setTimeout(resolve, 40))
  }
}

/** Drop files on the composer as a person would. */
export async function dropFilesOnComposer(root: HTMLElement, files: File[]): Promise<void> {
  const textarea = root.querySelector('textarea')
  if (!textarea) throw new Error('composer textarea not found')
  const dataTransfer = new DataTransfer()
  for (const file of files) dataTransfer.items.add(file)
  textarea.dispatchEvent(
    new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }),
  )
  await new Promise((resolve) => setTimeout(resolve, 120))
}

export function pdfFile(name = 'statement-november.pdf'): File {
  return new File([new Uint8Array(128 * 1024)], name, { type: 'application/pdf' })
}

const PNG_1X1 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

export function pngFile(name = 'coffee-receipt.png'): File {
  const bytes = Uint8Array.from(atob(PNG_1X1), (char) => char.charCodeAt(0))
  return new File([bytes], name, { type: 'image/png' })
}

export function installFakeRecorder(): () => void {
  const originalRecorder = window.MediaRecorder
  const originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices')

  class FakeMediaRecorder {
    static isTypeSupported() {
      return true
    }
    state: 'inactive' | 'recording' = 'inactive'
    mimeType = 'audio/webm'
    ondataavailable: ((event: { data: Blob }) => void) | null = null
    onstop: (() => void) | null = null
    start() {
      this.state = 'recording'
      setTimeout(() => {
        if (this.state === 'recording') {
          this.ondataavailable?.({ data: new Blob(['story-audio'], { type: 'audio/webm' }) })
        }
      }, 120)
    }
    stop() {
      if (this.state === 'inactive') return
      this.state = 'inactive'
      setTimeout(() => {
        this.ondataavailable?.({ data: new Blob(['story-audio'], { type: 'audio/webm' }) })
        this.onstop?.()
      }, 10)
    }
  }

  Object.defineProperty(window, 'MediaRecorder', {
    configurable: true,
    writable: true,
    value: FakeMediaRecorder,
  })
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia: async () => ({ getTracks: () => [{ stop: () => undefined }] }),
    },
  })

  return () => {
    Object.defineProperty(window, 'MediaRecorder', {
      configurable: true,
      writable: true,
      value: originalRecorder,
    })
    if (originalMediaDevices) Object.defineProperty(navigator, 'mediaDevices', originalMediaDevices)
    else delete (navigator as { mediaDevices?: unknown }).mediaDevices
  }
}
