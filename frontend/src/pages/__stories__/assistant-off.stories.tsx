import type { Meta, StoryObj } from '@storybook/react-vite'
import { useContext } from 'react'
import { http, HttpResponse } from 'msw'
import { AuthContext } from '@/contexts/auth-context'
import { useFeatureFlags } from '@/hooks/use-feature-flags'
import { AssistantOff } from '@/components/assistant/assistant-off'

function AssistantOffWithRole({ superuser }: { superuser: boolean }) {
  const auth = useContext(AuthContext)
  const { isKnown, agentsEnabled } = useFeatureFlags()
  if (!auth?.user) throw new Error('Expected a signed-in Storybook user')
  if (!isKnown || agentsEnabled) return null

  return (
    <AuthContext.Provider value={{ ...auth, user: { ...auth.user, is_superuser: superuser } }}>
      <AssistantOff />
    </AuthContext.Provider>
  )
}

const meta = {
  title: 'Agents/Pages/Assistant off',
  component: AssistantOff,
  parameters: {
    layout: 'fullscreen',
    route: '/assistant',
    msw: {
      handlers: [
        http.get('/api/info', () => HttpResponse.json({
          features: { agents: false },
          account_management_url: null,
        })),
      ],
    },
  },
} satisfies Meta<typeof AssistantOff>

export default meta
type Story = StoryObj<typeof meta>

export const AssistantOffSuperuser: Story = {
  render: () => <AssistantOffWithRole superuser />,
}

export const AssistantOffUser: Story = {
  render: () => <AssistantOffWithRole superuser={false} />,
}
