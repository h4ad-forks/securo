import { delay, http, HttpResponse } from 'msw'
import type {
  Agent,
  AgentConversation,
  AgentMessage,
  AgentRunNow,
  ConversationProposalResolution,
  PendingProposal,
} from '@/lib/api'
import { budgetAgent, financeAgent, organizeStoryThread } from './compat-fixtures'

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

export interface BaseHandlerOptions {
  managed?: boolean
  agents?: Agent[]
  /** `null` makes the default-agent lookup answer 404. */
  defaultAgent?: Agent | null
  conversations?: AgentConversation[]
  /** Threads answered by the detail endpoint but not listed in the rail. */
  details?: AgentConversation[]
  messages?: Record<string, AgentMessage[] | (() => AgentMessage[])>
  resolutions?: Record<string, ConversationProposalResolution[]>
  pending?: PendingProposal[]
  activeRuns?: AgentRunNow[]
  runEvents?: Record<string, SseEvent[]>
  voiceEnabled?: boolean
  quotaExceeded?: boolean
}

const DOC_TIME = '2026-12-27T10:00:00.000Z'

export function sseText(events: SseEvent[]): string {
  return events
    .map(({ event, data }) => `id: ${crypto.randomUUID()}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
    .join('')
}

function sseStream(events: SseEvent[], closeAfterMs = 60_000): Response {
  const encoder = new TextEncoder()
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

/** Every endpoint the workspace and Ask panel read, with per-story overrides. */
export function baseHandlers(options: BaseHandlerOptions = {}) {
  const agentList = options.agents ?? [financeAgent, budgetAgent]
  const defaultAgent = options.defaultAgent === undefined ? financeAgent : options.defaultAgent
  const conversationList = options.conversations ?? []
  const detailList = options.details ?? []
  const messageMap = options.messages ?? {}
  const resolutionMap = options.resolutions ?? {}
  const activeRuns = options.activeRuns ?? []
  const runEvents = options.runEvents ?? {}
  const allConversations = [...conversationList, ...detailList]

  return [
    http.get('/api/info', () =>
      HttpResponse.json({
        features: {
          agents: true,
          performance_benchmarks: true,
          plugins: false,
          document_ai: false,
          voice_input: options.voiceEnabled ?? false,
          category_fallback: false,
          category_fallback_settings: false,
          managed: options.managed ?? false,
        },
        account_management_url: null,
      }),
    ),
    http.get('/api/agents/voice-input/status', () =>
      HttpResponse.json({
        enabled: options.voiceEnabled ?? false,
        connection_name: options.voiceEnabled ? 'OpenAI' : null,
        model: options.voiceEnabled ? 'whisper-1' : null,
      }),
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
    http.get('/api/agents/default', () =>
      defaultAgent
        ? HttpResponse.json(defaultAgent)
        : HttpResponse.json({ detail: 'No agents' }, { status: 404 }),
    ),
    http.get('/api/agents', () => HttpResponse.json(agentList)),
    http.get('/api/agents/conversations/unread', () =>
      HttpResponse.json({ count: 0, items: [] }),
    ),
    http.get('/api/agents/conversations/:id/messages', ({ params }) => {
      const entry = messageMap[String(params.id)]
      return HttpResponse.json(typeof entry === 'function' ? entry() : entry ?? [])
    }),
    http.get('/api/agents/conversations/:id/run', ({ params }) => {
      const run = activeRuns.find((item) => item.conversation_id === params.id)
      return HttpResponse.json(
        run ? { run_id: run.run_id, status: 'running' } : { run_id: null, status: null },
      )
    }),
    http.post('/api/agents/conversations/:id/read', () => HttpResponse.json({ ok: true })),
    http.post('/api/agents/conversations/:id/generate-title', ({ params }) =>
      HttpResponse.json({ id: params.id }),
    ),
    http.post('/api/agents/conversations/:id/messages/:messageId/feedback', async ({ params, request }) => {
      const body = (await request.json()) as { rating?: 'up' | 'down' | null }
      return HttpResponse.json({ id: params.messageId, feedback: body.rating ?? null })
    }),
    http.post('/api/agents/conversations/:id/regenerate', ({ params }) =>
      sseStream([
        { event: 'conversation', data: { conversation_id: params.id } },
        { event: 'run', data: { run_id: 'run-regenerate' } },
        { event: 'text_delta', data: { text: 'A fresh answer.' } },
        { event: 'done', data: { finish_reason: 'stop' } },
      ]),
    ),
    http.get('/api/agents/conversations/:id/proposals', ({ params }) =>
      HttpResponse.json({ items: resolutionMap[String(params.id)] ?? [] }),
    ),
    http.patch('/api/agents/conversations/:id', ({ params }) => {
      const found = allConversations.find((item) => item.id === params.id)
      return found
        ? HttpResponse.json(found)
        : HttpResponse.json({ detail: 'Not found' }, { status: 404 })
    }),
    http.delete('/api/agents/conversations/:id', () => HttpResponse.json({ ok: true })),
    http.get('/api/agents/conversations/:id', ({ params }) => {
      const found = allConversations.find((item) => item.id === params.id)
      return found
        ? HttpResponse.json(found)
        : HttpResponse.json({ detail: 'Not found' }, { status: 404 })
    }),
    http.get('/api/agents/conversations', ({ request }) => {
      const params = new URL(request.url).searchParams
      const includeArchived = params.get('include_archived') === 'true'
      const archivedOnly = params.get('archived_only') === 'true'
      const search = params.get('query')?.toLowerCase()
      return HttpResponse.json(conversationList.filter((thread) => {
        if (archivedOnly && !thread.archived_at) return false
        if (!includeArchived && !archivedOnly && thread.archived_at) return false
        return !search || thread.title?.toLowerCase().includes(search)
      }))
    }),
    http.post('/api/agents/conversations/:id/organize', async ({ params, request }) => {
      const thread = conversationList.find((item) => item.id === params.id)
      if (!thread) return HttpResponse.json({ detail: 'Not found' }, { status: 404 })
      const updated = organizeStoryThread(thread, await request.json() as {
        action: string
        snoozed_until?: string
        auto_settle?: boolean
      })
      conversationList.splice(
        0,
        conversationList.length,
        ...conversationList.map((item) => item.id === updated.id ? updated : item),
      )
      return HttpResponse.json(updated)
    }),
    http.get('/api/agents/proposals/pending', () =>
      HttpResponse.json({ items: options.pending ?? [] }),
    ),
    http.post(
      '/api/agents/conversations/:conversationId/proposals/:toolCallId/:action',
      ({ params, request }) => {
        const action = String(params.action)
        const status =
          action === 'applied' ? 'applied' : action === 'dismissed' ? 'dismissed' : 'undone'
        return request.json().then((body) => {
          const createdRef =
            body && typeof body === 'object' && 'created_ref' in body
              ? (body as { created_ref?: string | null }).created_ref ?? null
              : null
          return HttpResponse.json({
            tool_call_id: String(params.toolCallId),
            status,
            created_ref: createdRef,
            resolved_at: new Date().toISOString(),
            resolved_by: 'user-story',
          })
        })
      },
    ),
    http.get('/api/agents/runs/active', () => HttpResponse.json({ items: activeRuns })),
    http.post('/api/agents/runs/:id/cancel', () =>
      HttpResponse.json({ ok: true }, { status: 202 }),
    ),
    http.get('/api/agents/runs/:id/events', ({ params }) =>
      sseStream(
        runEvents[String(params.id)] ?? [{ event: 'run', data: { run_id: params.id } }],
      ),
    ),
    http.get('/api/agents/:id/knowledge', () =>
      HttpResponse.json({
        items: [
          {
            id: 'doc-1',
            agent_id: financeAgent.id,
            title: 'Household budget rules.md',
            source: null,
            mime: 'text/markdown',
            size_bytes: 1200,
            status: 'ready',
            error: null,
            chunk_count: 4,
            pinned: true,
            created_at: DOC_TIME,
            updated_at: DOC_TIME,
          },
          {
            id: 'doc-2',
            agent_id: financeAgent.id,
            title: 'Tax notes 2026.pdf',
            source: null,
            mime: 'application/pdf',
            size_bytes: 48_000,
            status: 'ready',
            error: null,
            chunk_count: 12,
            pinned: false,
            created_at: DOC_TIME,
            updated_at: DOC_TIME,
          },
        ],
        total: 2,
      }),
    ),
    http.get('/api/agents/memory', () =>
      HttpResponse.json({
        enabled: true,
        general: [
          {
            id: 'mem-general-1',
            scope: 'general',
            agent_only: false,
            content: 'The Home category covers rent and utilities.',
            source: 'person',
            created_at: DOC_TIME,
            updated_at: DOC_TIME,
          },
        ],
        mine: [],
        can_edit_general: true,
        mine_used: 0,
        general_used: 1,
        max_entries: 100,
        max_chars: 4000,
      }),
    ),
    http.get('/api/agents/:id/tools', () =>
      HttpResponse.json({
        servers: [{ name: 'securo' }],
        tools: Array.from({ length: 11 }, (_, index) => ({
          server: 'securo',
          name: `tool_${index}`,
          description: 'Reads data',
          is_proposal: index < 2,
          enabled: true,
        })),
      }),
    ),
    http.get('/api/agents/routines', () =>
      HttpResponse.json([
        {
          id: 'routine-1',
          agent_id: financeAgent.id,
          name: 'Monthly review',
          instructions: 'Summarize the month.',
          schedule: { frequency: 'monthly', day: 1, time: '08:00' },
          notify: 'new',
          active: true,
          paused_reason: null,
          next_run_at: null,
          last_run_at: null,
          created_by: 'user-story',
          mine: true,
          can_manage: true,
          last_run: null,
        },
        {
          id: 'routine-2',
          agent_id: financeAgent.id,
          name: 'Budget watch',
          instructions: 'Check budgets.',
          schedule: { frequency: 'weekly', weekdays: [1], time: '08:00' },
          notify: 'new',
          active: true,
          paused_reason: null,
          next_run_at: null,
          last_run_at: null,
          created_by: 'user-story',
          mine: true,
          can_manage: true,
          last_run: null,
        },
      ]),
    ),
    http.get('/api/quotas/mine', () =>
      HttpResponse.json({
        enforced: true,
        info_url: null,
        above: false,
        effective_at: null,
        in_effect: false,
        sync_paused: false,
        counters: [
          {
            counter: 'max_assistant_messages_per_month',
            current: options.quotaExceeded ? 50 : 18,
            maximum: 50,
            excess: 0,
          },
        ],
      }),
    ),
    http.get('/api/admin/number-format', () => HttpResponse.json({ format: 'auto' })),
    http.get('/api/admin/date-format', () => HttpResponse.json({ format: 'auto' })),
  ]
}

function neverEndingStream(events: SseEvent[], closeAfterMs = 60_000): Response {
  const encoder = new TextEncoder()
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

/**
 * Sends the composer's message into a controlled SSE stream. The connection
 * lost scenario also compresses the reconnect delays so the product's own
 * retry-and-give-up path settles immediately for the screenshot.
 */
export function installStreamFetch(scenario: StreamScenario): void {
  restoreFetch?.()
  const original = window.fetch.bind(window)
  const originalSetTimeout = window.setTimeout
  let timerPatched = false

  if (scenario === 'connection-lost') {
    const patchedSetTimeout = (handler: TimerHandler, timeout?: number, ...args: unknown[]) => {
      const delayMs =
        timeout === 1000 || timeout === 2000 || timeout === 3000 ? 15 : timeout
      const nativeSetTimeout = originalSetTimeout as unknown as (
        this: Window,
        handler: TimerHandler,
        timeout?: number,
        ...args: unknown[]
      ) => number
      return nativeSetTimeout.call(window, handler, delayMs, ...args)
    }
    window.setTimeout = patchedSetTimeout as unknown as typeof window.setTimeout
    timerPatched = true
  }

  const conversation = { conversation_id: 'conv-live' }

  window.fetch = (input, init) => {
    const url = requestUrl(input)
    const method = (
      init?.method ??
      (typeof input === 'object' && 'method' in input ? input.method : 'GET')
    ).toUpperCase()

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
              text: 'Dining out came to **R$ 842,30**, with Café Lumen as the biggest payee.',
            },
          },
        ]),
      )
    }

    if (scenario === 'tool' || scenario === 'tool-result') {
      const events: SseEvent[] = [
        ...base,
        { event: 'text_delta', data: { text: "I'll check that for you." } },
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
                data: { items: [{ description: 'Café Lumen', amount: 64.9 }], total: 14 },
              },
            },
          },
          {
            event: 'text_delta',
            data: {
              text: 'You spent **R$ 842,30** on dining out in November across 14 transactions.',
            },
          },
        )
      }
      return Promise.resolve(neverEndingStream(events))
    }

    if (scenario === 'error' || scenario === 'stopped') {
      const encoder = new TextEncoder()
      const message = scenario === 'stopped' ? 'Stopped.' : 'Agent reached its tool-call limit.'
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            encoder.encode(
              sseText([
                ...base,
                {
                  event: 'error',
                  data: {
                    error_code: scenario === 'stopped' ? 'cancelled' : 'tool_limit',
                    error_message: message,
                  },
                },
                { event: 'done', data: { finish_reason: scenario === 'stopped' ? 'cancelled' : 'error' } },
              ]),
            ),
          )
          setTimeout(() => controller.close(), 150)
        },
      })
      return Promise.resolve(
        new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }),
      )
    }

    if (scenario === 'connection-lost') {
      const encoder = new TextEncoder()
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
      return Promise.resolve(
        new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }),
      )
    }

    return pending(init?.signal)
  }

  restoreFetch = () => {
    window.fetch = original
    if (timerPatched) {
      window.setTimeout = originalSetTimeout
      timerPatched = false
    }
    restoreFetch = null
  }
}

export function resetStreamFetch(): void {
  restoreFetch?.()
}

export function transcribeHandlers() {
  return [
    http.post('/api/agents/transcriptions', async () => {
      await delay(60_000)
      return HttpResponse.json({ text: 'How much did I spend on dining out in November?' })
    }),
  ]
}

export async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms))
}

/** Wait for an element in the story document, for plays that depend on a query settling. */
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
    await sleep(40)
  }
}

export async function waitForText(
  root: HTMLElement,
  text: string,
  timeoutMs = 5000,
): Promise<boolean> {
  const started = Date.now()
  for (;;) {
    if (root.ownerDocument.body.textContent?.includes(text)) return true
    if (Date.now() - started > timeoutMs) return false
    await sleep(40)
  }
}

/** Fill the workspace composer and press Send, waiting for React to enable it. */
export async function sendComposerMessage(root: HTMLElement, text: string): Promise<void> {
  const textarea = await waitForSelector<HTMLTextAreaElement>(root, 'textarea')
  if (!textarea) throw new Error('composer textarea not found')
  const setter = Object.getOwnPropertyDescriptor(
    window.HTMLTextAreaElement.prototype,
    'value',
  )?.set
  if (setter) setter.call(textarea, text)
  else textarea.value = text
  textarea.dispatchEvent(new Event('input', { bubbles: true }))
  const started = Date.now()
  let send: HTMLButtonElement | null = null
  while (Date.now() - started < 5000) {
    send = root.querySelector<HTMLButtonElement>('button[aria-label="Send message"]')
    if (send && !send.disabled) break
    await sleep(20)
  }
  if (!send || send.disabled) throw new Error('enabled send button not found')
  send.click()
}

/** Drop files on the composer as a person would. */
export async function dropFilesOnComposer(root: HTMLElement, files: File[]): Promise<void> {
  const textarea = await waitForSelector<HTMLTextAreaElement>(root, 'textarea')
  if (!textarea) throw new Error('composer textarea not found')
  const dataTransfer = new DataTransfer()
  for (const file of files) dataTransfer.items.add(file)
  textarea.dispatchEvent(
    new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }),
  )
  await sleep(160)
}

export function pdfFile(name = 'coffee-lumen-receipt.pdf'): File {
  return new File([new Uint8Array(128 * 1024)], name, { type: 'application/pdf' })
}

const PNG_1X1 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

export function pngFile(name = 'receipt-photo.png'): File {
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
