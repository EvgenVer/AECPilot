// Отдаёт действия с проектом списку в боковой панели, палитре и командам донора
// (`project-list.ts`, задача T125) и держит их диалог создания.

import { useEffect } from 'react'

import { notify } from '../../donor/store/notifications'

import { provideProjectActions } from './project-list'
import { useProjectActions } from './use-project-actions'

export function ProjectActionsHost() {
  const { create, dialogs, error, open, pickAndOpen } = useProjectActions()

  useEffect(() => provideProjectActions({ create, open, pickAndOpen }), [create, open, pickAndOpen])
  useEffect(() => {
    if (error) notify({ kind: 'error', message: error })
  }, [error])

  return dialogs
}
