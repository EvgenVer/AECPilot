/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/settings/portal-safety-fields.tsx
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits:
 *   [3] the «Passwords & logins» row is not registered: it opened the Credential Vault view (HX24)
 * (no other edits)
 */
import './portal-safety-fields.css'

import { useEffect, useId, useRef } from 'react'
import { useSearchParams } from 'react-router'

import { Codicon } from '@/components/ui/codicon'
import { useI18n } from '@/i18n'
import type { ConfigFieldSchema, HermesConfigRecord } from '@/types/hermes'

import { useAgentSettingsLayoutCopy } from '../agent-settings/settings-layout-copy'
import { PageCard } from '../redesign/page-section'

import { ConfigField } from './config-field'
import { configFieldValue, enumOptionsFor, setConfigField } from './helpers'
import { SettingsCard, SettingsDisclosure, SettingsGroup, SettingsOverview } from './settings-card'
import { SharedMetricsSettings } from './shared-metrics-settings'

const APPROVAL_MODES = ['smart', 'manual', 'off'] as const

const MODE_ICONS: Record<(typeof APPROVAL_MODES)[number], string> = {
  smart: 'shield',
  manual: 'checklist',
  off: 'circle-slash'
}

/** Everyday safety controls shown on the page; only the remaining plumbing stays folded. */
const PRIMARY_SAFETY_FIELDS: Record<string, true> = {
  'approvals.mode': true,
  command_allowlist: true,
  'checkpoints.enabled': true,
  'security.redact_secrets': true
}

interface PortalSafetyFieldsProps {
  config: HermesConfigRecord
  fields: [string, ConfigFieldSchema][]
  onChange: (config: HermesConfigRecord) => void
  advancedOpen: boolean
}

/** Presentation only; the parent retains scoped autosave, validation and error handling. */
export function PortalSafetyFields({
  config,
  fields,
  onChange,
  advancedOpen
}: PortalSafetyFieldsProps) {
  const { t } = useI18n()
  const copy = t.shell.approvalMode
  const groupName = useId()
  const advancedRef = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    if (advancedOpen && advancedRef.current) {
      advancedRef.current.open = true
    }
  }, [advancedOpen])
  const approval = fields.find(([key]) => key === 'approvals.mode')
  const allowlist = fields.filter(([key]) => key === 'command_allowlist')
  const checkpoints = fields.filter(([key]) => key === 'checkpoints.enabled')
  const privacy = fields.filter(([key]) => key === 'security.redact_secrets')
  const advanced = fields.filter(([key]) => !PRIMARY_SAFETY_FIELDS[key])
  const layout = useAgentSettingsLayoutCopy()
  const descriptions = { smart: copy.smartDescription, manual: copy.manualDescription, off: copy.offDescription }

  const renderField = ([key, schema]: [string, ConfigFieldSchema]) => (
    <div className="scroll-mt-6" id={`setting-field-${key}`} key={key}>
      <ConfigField
        enumOptions={enumOptionsFor(key, configFieldValue(config, key), config)}
        onChange={value => onChange(setConfigField(config, key, value))}
        schema={schema}
        schemaKey={key}
        value={configFieldValue(config, key)}
      />
    </div>
  )

  return (
    <SettingsOverview>
      {(approval || allowlist.length > 0) && (
        <SettingsGroup title={copy.title}>
          {approval && (
            <PageCard
              as="fieldset"
              className="portal-safety-options global-settings-card"
              id="setting-field-approvals.mode"
            >
              <legend className="sr-only">{copy.title}</legend>
              {APPROVAL_MODES.map(mode => (
                <label className="portal-safety-mode" key={mode}>
                  <input
                    checked={configFieldValue(config, 'approvals.mode') === mode}
                    className="portal-safety-radio"
                    name={groupName}
                    onChange={() => onChange(setConfigField(config, 'approvals.mode', mode))}
                    type="radio"
                    value={mode}
                  />
                  <span aria-hidden className="portal-safety-icon">
                    <Codicon name={MODE_ICONS[mode]} />
                  </span>
                  <span className="portal-safety-mode-title">{copy[mode]}</span>
                  <span className="portal-safety-mode-description">{descriptions[mode]}</span>
                </label>
              ))}
            </PageCard>
          )}
          {allowlist.length > 0 && <SettingsCard>{allowlist.map(renderField)}</SettingsCard>}
        </SettingsGroup>
      )}
      <SettingsGroup title={t.settings.subpages.safetyPrivacy}>
        <SettingsCard>
          {privacy.map(renderField)}
        </SettingsCard>
      </SettingsGroup>
      {checkpoints.length > 0 && (
        <SettingsGroup title={t.settings.subpages.safetyCheckpoints}>
          <SettingsCard>{checkpoints.map(renderField)}</SettingsCard>
        </SettingsGroup>
      )}
      {advanced.length > 0 && (
        <SettingsDisclosure
          description={layout.summaries.safety}
          ref={advancedRef}
          title={t.settings.sections.advanced}
        >
          <SettingsCard>{advanced.map(renderField)}</SettingsCard>
        </SettingsDisclosure>
      )}
    </SettingsOverview>
  )
}

export function PortalSafetySettings({
  config,
  fields = [],
  onChange,
  usageStats = false
}: {
  config: HermesConfigRecord
  fields?: [string, ConfigFieldSchema][]
  onChange: (config: HermesConfigRecord) => void
  /** Global Settings' usage-stats switch: this one page carries it for every subpage. */
  usageStats?: boolean
}) {
  const [searchParams] = useSearchParams()
  const targetField = searchParams.get('field')

  return (
    <>
      <PortalSafetyFields
        advancedOpen={Boolean(targetField && !PRIMARY_SAFETY_FIELDS[targetField])}
        config={config}
        fields={fields}
        onChange={onChange}
      />
      {usageStats && <SharedMetricsSettings />}
    </>
  )
}
