import { useQuery } from '@tanstack/react-query'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { AlertCircle } from 'lucide-react'
import { agents, inbox } from '@/lib/api'
import type { InboxList } from '@/lib/api'
import { agentLabel } from '@/lib/agent-label'
import { useEffectiveTimezone } from '@/hooks/use-timezone'
import { useWorkspace } from '@/contexts/workspace-context'
import { Button } from '@/components/ui/button'
import { PaneHead, PaneScroll, Inspector, RoutinesShell, RoutineRail } from '@/components/routines/shell'
import { RoutineOverview } from '@/components/routines/RoutineOverview'
import { RoutineDetail } from '@/components/routines/RoutineDetail'
import { RoutineBuilder } from '@/components/routines/RoutineBuilder'
import { RoutineRunReport } from '@/components/routines/RoutineRunReport'
import { ROUTINES_KEY, useRoutineMutations } from '@/components/routines/use-routine-actions'

type RoutinesRoute =
  | { kind: 'overview' }
  | { kind: 'new' }
  | { kind: 'detail'; id: string }
  | { kind: 'edit'; id: string }
  | { kind: 'report'; id: string; runId: string }

function parseRoute(pathname: string): RoutinesRoute {
  const path = pathname.replace(/\/+$/, '') || '/'
  const rest = path.startsWith('/routines') ? path.slice('/routines'.length) : ''
  const segments = rest.split('/').filter(Boolean)
  if (segments.length === 0) return { kind: 'overview' }
  if (segments[0] === 'new' && segments.length === 1) return { kind: 'new' }
  if (segments.length === 2 && segments[1] === 'edit') return { kind: 'edit', id: segments[0] }
  if (segments.length === 3 && segments[1] === 'runs') {
    return { kind: 'report', id: segments[0], runId: segments[2] }
  }
  if (segments.length === 1) return { kind: 'detail', id: segments[0] }
  return { kind: 'overview' }
}

function waitingByRoutineFrom(inboxData: InboxList | undefined): {
  waitingByRoutine: Record<string, number>
  totalWaiting: number
} {
  const items = inboxData?.items ?? []
  const waitingByRoutine: Record<string, number> = {}
  for (const item of items) {
    if (item.routine_id) {
      waitingByRoutine[item.routine_id] = (waitingByRoutine[item.routine_id] ?? 0) + 1
    }
  }
  return {
    waitingByRoutine,
    totalWaiting: inboxData?.waiting ?? items.length,
  }
}

export default function RoutinesPage() {
  const { t } = useTranslation()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const route = parseRoute(location.pathname)
  const workspace = useWorkspace()
  const workspaceName = workspace.current?.name || t('routines.workspaceFallback', 'Workspace')
  const canWrite = workspace.canWrite
  const tz = useEffectiveTimezone()
  const agentParam = searchParams.get('agent')
  const templateParam = searchParams.get('template')
  const { runNow, toggle } = useRoutineMutations()

  const routinesQuery = useQuery({
    queryKey: [ROUTINES_KEY],
    queryFn: () => agents.routines.list(),
    refetchInterval: (q) =>
      q.state.data?.some(
        (routine) =>
          routine.last_run && (routine.last_run.status === 'running' || routine.last_run.status === 'queued'),
      )
        ? 4000
        : false,
  })
  const agentsQuery = useQuery({
    queryKey: ['agents'],
    queryFn: () => agents.list(false),
  })
  const inboxQuery = useQuery({
    queryKey: ['inbox'],
    queryFn: () => inbox.list(),
    retry: false,
    staleTime: 15_000,
  })

  const routines = routinesQuery.data ?? []
  const agentsList = agentsQuery.data ?? []
  const inboxData = inboxQuery.data
  const { waitingByRoutine, totalWaiting } = waitingByRoutineFrom(inboxData)
  const agentFilter = agentParam ? agentsList.find((agent) => agent.id === agentParam) ?? null : null
  const agentFilterName = agentParam
    ? agentFilter
      ? agentLabel(agentFilter, t)
      : t('routines.unknownAgent', 'Agent')
    : null
  const overviewRoutines = agentParam ? routines.filter((routine) => routine.agent_id === agentParam) : routines

  const selectedId =
    route.kind === 'detail' || route.kind === 'edit' || route.kind === 'report' ? route.id : null

  const rail = (options?: { overviewActive?: boolean; railRoutines?: typeof routines; newHref?: string }) => (
    <RoutineRail
      workspaceName={workspaceName}
      routines={options?.railRoutines ?? routines}
      waitingByRoutine={waitingByRoutine}
      totalWaiting={totalWaiting}
      agentsCount={agentsList.length}
      selectedRoutineId={selectedId}
      overviewActive={options?.overviewActive}
      canWrite={canWrite}
      newHref={options?.newHref ?? '/routines/new'}
    />
  )

  if (route.kind === 'new') {
    if (routinesQuery.isLoading || agentsQuery.isLoading) {
      return (
        <RoutinesShell
          rail={rail()}
          center={
            <>
              <PaneHead
                crumbs={[
                  { label: t('routines.title', 'Routines'), to: '/routines' },
                  { label: t('routines.newTitle', 'New routine') },
                ]}
              />
              <PaneScroll>
                <p className="text-[13px] text-muted-foreground">{t('common.loading', 'Loading…')}</p>
              </PaneScroll>
            </>
          }
          inspector={<Inspector />}
        />
      )
    }
    return (
      <RoutineBuilder
        key={`new-${templateParam ?? ''}-${agentParam ?? ''}`}
        workspaceName={workspaceName}
        agents={agentsList}
        routine={null}
        templateParam={templateParam}
        agentParam={agentParam}
        tz={tz}
        canWrite={canWrite}
      />
    )
  }

  if (routinesQuery.isLoading || agentsQuery.isLoading) {
    return (
      <RoutinesShell
        rail={rail({ overviewActive: route.kind === 'overview' })}
        center={
          <>
            <PaneHead crumbs={[{ label: t('routines.title', 'Routines') }]} />
            <PaneScroll>
              <p className="text-[13px] text-muted-foreground">{t('common.loading', 'Loading…')}</p>
            </PaneScroll>
          </>
        }
        inspector={<Inspector />}
      />
    )
  }

  if (routinesQuery.isError && !routinesQuery.data) {
    return (
      <RoutinesShell
        rail={rail({ overviewActive: route.kind === 'overview' })}
        center={
          <>
            <PaneHead crumbs={[{ label: t('routines.title', 'Routines') }]} />
            <PaneScroll>
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-border px-4 py-3 text-[12.5px] text-muted-foreground">
                <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  {t('routines.loadFailed', "Couldn't load the routines.")}
                </span>
                <Button size="sm" variant="outline" className="h-8 px-2.5 text-xs" onClick={() => routinesQuery.refetch()}>
                  {t('routines.retry', 'Try again')}
                </Button>
              </div>
            </PaneScroll>
          </>
        }
        inspector={<Inspector />}
      />
    )
  }

  if (route.kind === 'overview') {
    const newHref = agentParam
      ? `/routines/new?agent=${encodeURIComponent(agentParam)}`
      : '/routines/new'
    return (
      <RoutineOverview
        rail={rail({ overviewActive: true, railRoutines: overviewRoutines, newHref })}
        workspaceName={workspaceName}
        routines={overviewRoutines}
        allRoutines={routines}
        agents={agentsList}
        inbox={inboxData}
        waitingByRoutine={waitingByRoutine}
        totalWaiting={totalWaiting}
        agentFilterId={agentParam}
        agentFilterName={agentFilterName}
        tz={tz}
        canWrite={canWrite}
        onRunNow={(routine) => runNow.mutate(routine)}
        onToggle={(routine) => toggle.mutate(routine)}
        runNowPendingId={runNow.isPending ? runNow.variables?.id ?? null : null}
        togglePendingId={toggle.isPending ? toggle.variables?.id ?? null : null}
      />
    )
  }

  const routine = routines.find((item) => item.id === route.id) ?? null

  if (!routine) {
    return (
      <RoutinesShell
        rail={rail()}
        center={
          <>
            <PaneHead
              crumbs={[
                { label: t('routines.title', 'Routines'), to: '/routines' },
                { label: t('routines.notFoundCrumb', 'Not found') },
              ]}
            />
            <PaneScroll>
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-border px-4 py-3 text-[12.5px] text-muted-foreground">
                <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1">{t('routines.notFound', 'Routine not found.')}</span>
                <Button size="sm" variant="outline" className="h-8 px-2.5 text-xs" asChild>
                  <Link to="/routines">{t('routines.backToRoutines', 'Back to Routines')}</Link>
                </Button>
              </div>
            </PaneScroll>
          </>
        }
        inspector={<Inspector />}
      />
    )
  }

  if (route.kind === 'edit') {
    return (
      <RoutineBuilder
        key={`edit-${routine.id}`}
        workspaceName={workspaceName}
        agents={agentsList}
        routine={routine}
        tz={tz}
        canWrite={canWrite}
      />
    )
  }

  if (route.kind === 'report') {
    return (
      <RoutineRunReport
        key={`run-${route.runId}`}
        rail={rail()}
        routine={routine}
        agents={agentsList}
        runId={route.runId}
        totalWaiting={totalWaiting}
        tz={tz}
      />
    )
  }

  return (
    <RoutineDetail
      key={`detail-${routine.id}`}
      rail={rail()}
      routine={routine}
      agents={agentsList}
      inbox={inboxData}
      waitingByRoutine={waitingByRoutine}
      totalWaiting={totalWaiting}
      tz={tz}
      canWrite={canWrite}
      onRunNow={(target) => runNow.mutate(target)}
      onToggle={(target) => toggle.mutate(target)}
      runNowPendingId={runNow.isPending ? runNow.variables?.id ?? null : null}
    />
  )
}
