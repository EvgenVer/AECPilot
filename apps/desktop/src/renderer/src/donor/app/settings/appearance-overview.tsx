/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/settings/appearance-overview.tsx
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits:
 *   [3] dropped the classic-view rollback (HX40: the new view is the only one)
 *   [3] dropped the artwork picker (HX40: their artworks are not taken)
 * (no other edits)
 */
import '../discovery/discovery.css'
import './appearance-overview.css'

import { useStore } from '@nanostores/react'
import type { ReactNode } from 'react'

import { LanguageSwitcher } from '@/components/language-switcher'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useI18n } from '@/i18n'
import { triggerHaptic } from '@/lib/haptics'
import { $chatTextScale, CHAT_TEXT_SCALE_PRESETS, setChatTextScale } from '@/store/chat-text-scale'
import { $composerAutopredict, setComposerAutopredict } from '@/store/composer-autopredict'
import { $edgeHoverReveal, setEdgeHoverReveal } from '@/store/edge-hover-reveal'
import { $spentTipCount, $tipsEnabled, resetTips, setTipsEnabled } from '@/store/tips'
import { $toursEnabled, setToursEnabled } from '@/store/tours'

import { appearanceOverviewCopy } from './appearance-overview-copy'
import { AccentRow, ColorModeRow, SidebarViewRow } from './appearance-theme-rows'
import { InterfaceModeSettings } from './interface-mode-settings'
import { ListRow, RowFootnoteAction, SettingsContent, ToggleRow } from './primitives'
import { SettingsCard, SettingsGroup, SettingsPageDescription } from './settings-card'
import { SETTING_IDS, settingElementId } from './settings-manifest'
import {
  SettingsPageSearchField,
  SettingsPageSearchResults,
  type SettingsPageSearchState
} from './settings-page-search'
import { forHost, useSettingsPagesCopy } from './settings-pages-copy'
import { useSettingDeepLink } from './use-setting-deep-link'

const ids = SETTING_IDS.appearance

interface AppearanceOverviewProps {
  advanced: ReactNode
  search: SettingsPageSearchState
}

export function AppearanceOverview({ advanced, search }: AppearanceOverviewProps) {
  const { t, locale, isSavingLocale } = useI18n()
  const copy = appearanceOverviewCopy(locale)
  const pages = useSettingsPagesCopy()
  const chatTextScale = useStore($chatTextScale)
  const composerAutopredict = useStore($composerAutopredict)
  const edgeHoverReveal = useStore($edgeHoverReveal)
  const tipsEnabled = useStore($tipsEnabled)
  const toursEnabled = useStore($toursEnabled)
  const spentTips = useStore($spentTipCount)
  useSettingDeepLink('config:appearance')

  return (
    <SettingsContent>
      <SettingsPageDescription className="appearance-overview-intro">{copy.intro}</SettingsPageDescription>
      <SettingsPageSearchField
        onChange={search.setQuery}
        placeholder={t.settings.search.appearancePlaceholder}
        value={search.query}
      />
      {search.isSearching ? (
        <SettingsPageSearchResults
          entries={search.results}
          onSelect={() => search.setQuery('')}
          query={search.query}
        />
      ) : (
      <div className="appearance-overview" data-slot="appearance-overview">
        <section
          aria-label={t.settings.appearance.themeTitle}
          className="appearance-mode-section appearance-make-it-yours"
          id={settingElementId(ids.theme)}
        >
          <div className="portal-section-head global-settings-section-head">
            <h3>{t.settings.appearance.themeTitle}</h3>
            <div className="portal-section-trailing">
              <span className="portal-section-meta">{forHost(pages.savedHere)}</span>
            </div>
          </div>
          {/* Color mode, accent and sidebar view as titled rows (HADESK-644); Spacing stays in Layout
              below, since it also sizes every other list. */}
          <SettingsCard>
            <ColorModeRow />
            <AccentRow />
            <SidebarViewRow />
          </SettingsCard>
        </section>

        <SettingsGroup meta={forHost(pages.savedHere)} title={copy.reading}>
          <SettingsCard>
            {/* Simple | Advanced sits near the top of the page so switching modes is immediate. */}
            <InterfaceModeSettings includeShellToggle={false} />
            <ToggleRow
              checked={edgeHoverReveal}
              description={t.settings.appearance.edgeHoverRevealDesc}
              id={settingElementId(ids.edgeHoverReveal)}
              label={t.settings.appearance.edgeHoverRevealTitle}
              onChange={setEdgeHoverReveal}
            />
            <ToggleRow
              checked={composerAutopredict}
              description={t.settings.appearance.composerAutopredictDesc}
              id={settingElementId(ids.composerAutopredict)}
              label={t.settings.appearance.composerAutopredictTitle}
              onChange={setComposerAutopredict}
            />
            <ListRow
              action={
                <SegmentedControl
                  className="appearance-text-size-control"
                  onChange={value => {
                    triggerHaptic('selection')
                    setChatTextScale(Number(value))
                  }}
                  options={CHAT_TEXT_SCALE_PRESETS.map(value => ({ id: String(value), label: `${value}%` }))}
                  value={String(chatTextScale)}
                />
              }
              className="appearance-text-size-row"
              description={copy.sizeDescription}
              id={settingElementId(ids.chatTextScale)}
              title={copy.size}
            />
            <ListRow
              action={<LanguageSwitcher />}
              description={isSavingLocale ? t.language.saving : copy.languageDescription}
              id={settingElementId(ids.language)}
              title={t.language.label}
            />
            {/* The one tips switch: it answers both tips and tours deep links and keeps the spent-tip reset. */}
            <div id={settingElementId(ids.tours)}>
              <ToggleRow
                below={
                  spentTips > 0 && (
                    <RowFootnoteAction onClick={resetTips}>
                      {t.settings.appearance.tipsReset(spentTips)}
                    </RowFootnoteAction>
                  )
                }
                checked={tipsEnabled || toursEnabled}
                description={copy.tipsDescription}
                id={settingElementId(ids.tips)}
                label={copy.tips}
                onChange={enabled => {
                  setTipsEnabled(enabled)
                  setToursEnabled(enabled)
                }}
              />
            </div>
          </SettingsCard>
        </SettingsGroup>

        {/* Every remaining appearance row is a sibling group on this page: no disclosure to open. */}
        {advanced}
      </div>
      )}
    </SettingsContent>
  )
}
