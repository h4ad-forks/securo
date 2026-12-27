import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { agents } from '@/lib/api'
import type { AgentRoutine } from '@/lib/api'
import { extractApiError } from '@/lib/api-errors'

export const ROUTINES_KEY = 'agent-routines'

/** Mutations shared by the overview, detail and builder dialogs. */
export function useRoutineMutations() {
  const { t } = useTranslation()
  const qc = useQueryClient()

  const invalidate = (routineId?: string) => {
    void qc.invalidateQueries({ queryKey: [ROUTINES_KEY] })
    if (routineId) void qc.invalidateQueries({ queryKey: [ROUTINES_KEY, 'runs', routineId] })
    void qc.invalidateQueries({ queryKey: ['inbox'] })
  }

  const runNow = useMutation({
    mutationFn: (routine: AgentRoutine) => agents.routines.runNow(routine.id),
    onSuccess: (_run, routine) => {
      toast.success(t('routines.started', 'Started: the report shows up here when it ends'))
      invalidate(routine.id)
    },
    onError: (err) => toast.error(extractApiError(err, t('routines.runFailed', "Couldn't start the routine"))),
  })

  const toggle = useMutation({
    mutationFn: (routine: AgentRoutine) => agents.routines.update(routine.id, { active: !routine.active }),
    onSuccess: (_routine, routine) => {
      toast.success(
        routine.active
          ? t('routines.pausedToast', 'Routine paused')
          : t('routines.resumedToast', 'Routine resumed'),
      )
      invalidate(routine.id)
    },
    onError: (err) => toast.error(extractApiError(err, t('routines.saveFailed', "Couldn't save the routine"))),
  })

  const remove = useMutation({
    mutationFn: (routine: AgentRoutine) => agents.routines.remove(routine.id),
    onSuccess: (_result, routine) => {
      toast.success(t('routines.removedToast', 'Routine removed'))
      invalidate(routine.id)
    },
    onError: (err) => toast.error(extractApiError(err, t('routines.saveFailed', "Couldn't save the routine"))),
  })

  return { runNow, toggle, remove }
}
