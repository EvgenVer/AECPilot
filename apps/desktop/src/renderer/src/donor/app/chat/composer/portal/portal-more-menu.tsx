/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/chat/composer/portal/portal-more-menu.tsx
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits:
 *   [3] the wake-word row, the spoken-replies row and the voice settings link are
 *       gone — SPEC HX19 (owner decision 2026-10-07); with them the props, hooks and
 *       imports only they used (`autoSpeak`, `onToggleAutoSpeak`, `profile`)
 * (no other edits)
 */
import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  dropdownMenuRow,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { cn } from '@/lib/utils'
import { setModelPickerOpen } from '@/store/session'

import { GHOST_ICON_BTN } from '../control-classes'
import type { ChatBarState } from '../types'
import { usePaneGatedMenu } from '../use-pane-gated-menu'

import { PORTAL_TIP_DELAY } from './tip'

interface PortalMoreMenuProps {
  disabled: boolean
  model: ChatBarState['model']
}

/** The narrow width's `…`: the effort pill and the voice options fold here, so the model name and
 *  its picker keep their room in the lane. */
export function PortalMoreMenu({ disabled, model }: PortalMoreMenuProps) {
  const { t } = useI18n()
  const c = t.composer
  const menu = usePaneGatedMenu()

  return (
    <DropdownMenu onOpenChange={menu.setOpen} open={menu.open}>
      <Tip delayDuration={PORTAL_TIP_DELAY} hoverable label={c.moreOptions} placement="control">
        <DropdownMenuTrigger asChild>
          <Button
            aria-label={c.moreOptions}
            className={cn(GHOST_ICON_BTN, 'portal-composer-more')}
            disabled={disabled}
            size="icon"
            type="button"
            variant="ghost"
          >
            <Codicon name="ellipsis" size="1rem" />
          </Button>
        </DropdownMenuTrigger>
      </Tip>
      <DropdownMenuContent
        align="end"
        className="min-w-56"
        onCloseAutoFocus={event => {
          if (!menu.paneVisible) {
            event.preventDefault()
          }
        }}
      >
        <DropdownMenuItem className={dropdownMenuRow} onSelect={() => setModelPickerOpen(true)}>
          <Codicon name="chip" size="0.875rem" />
          <span>{c.changeModel}</span>
        </DropdownMenuItem>
        {/* EDIT [3]: the wake-word and spoken-replies rows are SPEC HX19. */}
        {model.reasoningMenuContent && model.supportsReasoning !== false && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuSub>
              <DropdownMenuSubTrigger className={dropdownMenuRow}>
                <Codicon name="brain" size="0.875rem" />
                <span>{t.shell.modelOptions.effort}</span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-52 p-0" data-model-picker-surface="true">
                {model.reasoningMenuContent}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          </>
        )}
        {/* EDIT [3]: the voice settings link is SPEC HX19. */}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
