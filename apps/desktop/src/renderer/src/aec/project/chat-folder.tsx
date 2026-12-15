// The folder of the chat in front (task T125). Their new view keeps it in the status-bar
// workspace menu, which is gone here because it also listed projects of its own; these are the
// chat's half of that menu, inside our project menu.

import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'
import { useEffect } from 'react'

import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator
} from '../../donor/components/ui/dropdown-menu'
import { useI18n } from '../../donor/i18n'
import { isDesktopFsRemoteMode, selectDesktopPaths } from '../../donor/lib/desktop-fs'
import { copyFilePath, revealFile } from '../../donor/store/file-actions'
import { revealFileInTree } from '../../donor/store/layout'
import { $currentCwd, $selectedStoredSessionId } from '../../donor/store/session'
import { $focusedStoredSessionId } from '../../donor/store/session-focus'
import { $focusedRuntimeId, $focusedSessionState } from '../../donor/store/session-states'
import { useAecT } from '../../shared/i18n'

type ChangeCwd = (cwd: string, sessionId?: string) => Promise<void>

const $changeCwd = atom<{ run: ChangeCwd } | null>(null)

/** Their re-home action lives in a hook of the window's wiring; the status bar hands it over. */
export function useProvideChatFolder(changeCwd: ChangeCwd): void {
  useEffect(() => {
    const provided = { run: changeCwd }
    $changeCwd.set(provided)
    return () => {
      if ($changeCwd.get() === provided) $changeCwd.set(null)
    }
  }, [changeCwd])
}

/** Which chat is in front, and its folder: a focused tile never borrows the main chat's. */
function useFrontChat(): { cwd: string; busy: boolean; runtimeId?: string; movable: boolean } {
  const stored = useStore($focusedStoredSessionId)
  const runtimeId = useStore($focusedRuntimeId)
  const state = useStore($focusedSessionState)
  const selected = useStore($selectedStoredSessionId)
  const mainCwd = useStore($currentCwd)
  const main = !stored || stored === selected
  return {
    cwd: (state?.cwd || (main ? mainCwd : '')).trim(),
    busy: state?.busy ?? false,
    runtimeId: main ? undefined : (runtimeId ?? undefined),
    // A tile that has not started yet has nothing to move.
    movable: main || Boolean(runtimeId)
  }
}

export function ChatFolderItems() {
  const t = useAecT()
  const donor = useI18n().t
  const change = useStore($changeCwd)
  const { cwd, busy, runtimeId, movable } = useFrontChat()
  if (!cwd) return null

  const pick = async (): Promise<void> => {
    const [dir] = await selectDesktopPaths({
      defaultPath: cwd,
      directories: true,
      multiple: false,
      title: donor.rightSidebar.changeCwdTitle
    })
    if (dir) await change?.run(dir, runtimeId)
  }

  return (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuLabel className="max-w-72 truncate" title={cwd}>
        {t('project.chatFolder')}
      </DropdownMenuLabel>
      {change && movable && (
        <DropdownMenuItem disabled={busy} onSelect={() => void pick()}>
          {donor.rightSidebar.changeCwdTitle}
        </DropdownMenuItem>
      )}
      <DropdownMenuItem onSelect={() => void copyFilePath(cwd)}>
        {donor.fileMenu.copyPath}
      </DropdownMenuItem>
      {!isDesktopFsRemoteMode() && (
        <DropdownMenuItem onSelect={() => void revealFile(cwd)}>
          {donor.fileMenu.revealFileManager}
        </DropdownMenuItem>
      )}
      <DropdownMenuItem onSelect={() => revealFileInTree(cwd)}>
        {donor.fileMenu.revealInSidebar}
      </DropdownMenuItem>
    </>
  )
}
