// The two buttons of the project column (UR89): one in the bar above the chat, always there, and
// one in the column itself. They enter through the donor's zone-header slot.

import { useStore } from '@nanostores/react'

import { usePortalZoneHeader } from '../../donor/app/redesign/portal-conversation-header'
import { TitlebarIcon } from '../../donor/app/shell/titlebar-icon'
import {
  provideZoneHeader,
  type ZoneHeaderHook
} from '../../donor/components/pane-shell/tree/renderer/zone-header-provider'
import { $narrowViewport } from '../../donor/components/pane-shell/tree/store'
import { Button } from '../../donor/components/ui/button'
import { Tip } from '../../donor/components/ui/tooltip'
import { cn } from '../../donor/lib/utils'
import { useAecT } from '../../shared/i18n'

import {
  $projectColumnShown,
  hideProjectColumn,
  PROJECT_PANES,
  toggleProjectColumn
} from './project-column'

function ProjectColumnToggle({ floating = false }: { floating?: boolean }) {
  const t = useAecT()
  const shown = useStore($projectColumnShown)
  const label = t(shown ? 'explorer.hideColumn' : 'explorer.showColumn')
  const icon = <TitlebarIcon name={shown ? 'folder-opened' : 'folder'} />

  return (
    <Tip label={label} placement="toolbar">
      {floating ? (
        <button
          aria-label={label}
          aria-pressed={shown}
          className="portal-simple-panel-toggle aec-project-column-toggle"
          data-active={shown}
          onClick={toggleProjectColumn}
          type="button"
        >
          {icon}
        </button>
      ) : (
        <Button
          aria-label={label}
          aria-pressed={shown}
          className="portal-chrome-button aec-project-column-toggle [-webkit-app-region:no-drag]"
          onClick={toggleProjectColumn}
          size="icon-titlebar"
          type="button"
          variant="ghost"
        >
          {icon}
        </Button>
      )}
    </Tip>
  )
}

function HideColumnButton() {
  const label = useAecT()('explorer.hideColumn')
  return (
    <Tip label={label} placement="toolbar">
      <Button
        aria-label={label}
        className={cn('portal-chrome-button', '[-webkit-app-region:no-drag]')}
        data-slot="aec-hide-project-column"
        onClick={hideProjectColumn}
        size="icon-titlebar"
        type="button"
        variant="ghost"
      >
        <TitlebarIcon name="close" />
      </Button>
    </Tip>
  )
}

const isOurs = (id: string): boolean => (PROJECT_PANES as readonly string[]).includes(id)

const useZoneHeaderWithProjectColumn: ZoneHeaderHook = (node, zone) => {
  const chrome = usePortalZoneHeader(node, zone)
  const narrow = useStore($narrowViewport)

  if (zone.shown.some(isOurs)) {
    return narrow
      ? chrome
      : {
          ...chrome,
          stripTrailing: (
            <>
              {chrome.stripTrailing}
              <HideColumnButton />
            </>
          )
        }
  }

  // The bar above the chat, in its three shapes: with tabs, stacked, and the bare band of the
  // simple mode. The donor's own right button is there only when this zone owns the corner.
  if (!chrome.conversationHeader || !zone.active || node.minimized) return chrome
  if (!isChatZone(zone.active)) return chrome

  return {
    ...chrome,
    conversationHeader: chrome.conversationBar ? (
      <div className="aec-chat-tools">
        <ProjectColumnToggle />
        {chrome.conversationHeader}
      </div>
    ) : (
      <div className="aec-chat-band portal-simple-panel-toggle-wrap" data-window-drag="">
        {chrome.conversationHeader}
        <ProjectColumnToggle floating />
      </div>
    )
  }
}

const isChatZone = (active: string): boolean =>
  active === 'workspace' || !active.startsWith('portal-')

/** After the donor's own call on load of its controller, before the first render. */
export function installProjectColumnButtons(): void {
  provideZoneHeader(useZoneHeaderWithProjectColumn)
}
