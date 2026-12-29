/**
 * «Allow / ask / deny» for each tool of the agent (UR78): the core enforces `approvals.tools`
 * itself, before any model decides, but its own window has no control for it. The rows save
 * through the settings page they stand on, so the page's autosave and errors apply.
 */
import type { ReactNode } from 'react'

import type { ProfileScope } from '@/api/client'
import { SegmentedControl } from '@/components/ui/segmented-control'
import type { HermesConfigRecord } from '@/types/hermes'

import { useToolsetsQuery } from '../../donor/app/capabilities/toolsets/toolsets-data'
import { ListRow } from '../../donor/app/settings/primitives'
import {
  SettingsCard,
  SettingsDisclosure,
  SettingsGroup
} from '../../donor/app/settings/settings-card'
import { useAecT } from '../../shared/i18n'
import {
  TOOL_RULE_VERBS,
  type ToolRuleRow,
  toolRulesView,
  type ToolRuleVerb,
  withToolRule
} from './tool-rules-pure'

export function ToolRulesSetting({
  config,
  onChange,
  scope
}: {
  config: HermesConfigRecord
  onChange: (config: HermesConfigRecord) => void
  scope: ProfileScope
}) {
  const t = useAecT()
  const toolsets = useToolsetsQuery(scope)

  const names = (toolsets.data ?? [])
    .filter((toolset) => toolset.enabled)
    .flatMap((toolset) => toolset.tools)
  const view = toolRulesView(config, names)
  const rows = [...view.tools, ...view.servers, ...view.other]
  const limited = rows.filter((row) => row.verb !== 'allow').length

  const verbLabels: Record<ToolRuleVerb, string> = {
    allow: t('toolRules.allow'),
    ask: t('toolRules.ask'),
    deny: t('toolRules.deny')
  }

  const known = (key: string, fallback: string): string => {
    const text = t(key)

    return text === key || text.endsWith(key) ? fallback : text
  }

  const renderRow = (row: ToolRuleRow, title: string, description?: ReactNode) => (
    <ListRow
      action={
        <div aria-label={title} role="group">
          <SegmentedControl
            onChange={(verb: ToolRuleVerb) => onChange(withToolRule(config, row.rule, verb))}
            options={TOOL_RULE_VERBS.map((id) => ({ id, label: verbLabels[id] }))}
            value={row.verb}
          />
        </div>
      }
      description={
        row.overruledBy
          ? t(
              'toolRules.overruled',
              row.overruledBy.rule,
              verbLabels[row.overruledBy.verb].toLowerCase()
            )
          : description
      }
      id={`tool-rule-${row.rule}`}
      key={row.rule}
      title={title}
    />
  )

  return (
    <SettingsDisclosure
      className="aec-tool-rules"
      count={limited}
      description={
        view.unusable ? (
          <span className="text-destructive" role="alert">
            {t('toolRules.unusable', view.unusable)}
          </span>
        ) : (
          t('toolRules.description')
        )
      }
      title={t('toolRules.title')}
    >
      {view.tools.length > 0 && (
        <SettingsGroup title={t('toolRules.tools')}>
          <SettingsCard>
            {view.tools.map((row) => {
              const title = known(`toolRules.names.${row.rule}`, row.rule)

              return renderRow(row, title, title === row.rule ? undefined : <code>{row.rule}</code>)
            })}
          </SettingsCard>
        </SettingsGroup>
      )}
      {view.servers.length > 0 && (
        <SettingsGroup title={t('toolRules.servers')}>
          <SettingsCard>
            {view.servers.map((row) => {
              const title = known(`toolRules.serverNames.${row.server}`, row.server)

              return renderRow(
                row,
                title,
                title === row.server ? undefined : <code>{row.server}</code>
              )
            })}
          </SettingsCard>
        </SettingsGroup>
      )}
      {view.other.length > 0 && (
        <SettingsGroup title={t('toolRules.other')}>
          <SettingsCard>{view.other.map((row) => renderRow(row, row.rule))}</SettingsCard>
        </SettingsGroup>
      )}
    </SettingsDisclosure>
  )
}
