/**
 * Kept path for the global assistant surface (⌘J / Ctrl+J). The docked Ask
 * panel lives in `components/assistant/ask-panel.tsx`; this wrapper keeps the
 * existing import path used by AppLayout, tests and stories.
 */
import { AskPanel, type AskPanelProps } from '@/components/assistant/ask-panel'

export type { AskPanelProps }

export function GlobalChatPanel(props: AskPanelProps) {
  return <AskPanel {...props} />
}
