// Where the person finds «Задачи проекта» (task T100): a row of the sidebar (also in
// the simple mode), a Ctrl+K command, and the page itself. Also starts publishing the
// main window's theme for the workbench windows.

import { PALETTE_AREA, type PaletteContribution } from '../../donor/app/command-palette/contrib'
import {
  ROUTES_AREA,
  SIDEBAR_NAV_AREA,
  type RouteContribution,
  type SidebarNavContribution
} from '../../donor/app/routes'
import { registry } from '../../donor/contrib/registry'
import { getRuntimeI18nLocale, subscribeRuntimeI18nLocale } from '../../donor/i18n/runtime'
import { translatePlugin } from '../../donor/i18n/plugin-i18n'
import { AEC_I18N_NAMESPACE } from '../../shared/i18n/aec-catalog'
import { openWorkspacePage, TASKS_PAGE } from '../workspace-pages'

import { publishThemeForWorkbench } from './publish-theme'
import TasksPage from './TasksPage'

const t = (key: string, ...args: unknown[]): string =>
  translatePlugin(AEC_I18N_NAMESPACE, getRuntimeI18nLocale(), key, args)

export function registerTasksPage(): void {
  registry.register({
    id: 'aec-tasks-page',
    area: ROUTES_AREA,
    source: 'core',
    get title() {
      return t('workbench.title')
    },
    data: { path: TASKS_PAGE } satisfies RouteContribution,
    render: () => <TasksPage />
  })

  registry.register({
    id: 'aec-tasks-open',
    area: PALETTE_AREA,
    source: 'core',
    data: {
      id: 'aec.tasks.open',
      get label() {
        return t('workbench.title')
      },
      keywords: ['tasks', 'board', 'gantt', 'canvas', 'задачи', 'доска', 'гант', 'холст'],
      run: () => openWorkspacePage(TASKS_PAGE)
    } satisfies PaletteContribution
  })

  const registerNav = (): void => {
    registry.register({
      id: 'aec-tasks-nav',
      area: SIDEBAR_NAV_AREA,
      source: 'core',
      order: 35,
      data: {
        codicon: 'checklist',
        label: t('workbench.title'),
        path: TASKS_PAGE
      } satisfies SidebarNavContribution
    })
  }
  registerNav()
  subscribeRuntimeI18nLocale(registerNav)

  publishThemeForWorkbench()
}
