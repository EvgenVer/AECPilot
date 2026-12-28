/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/settings/host-gated-config-field.tsx
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits:
 *   [3] the row of the person's own signed-in browser is dropped (PRODUCT HX36)
 * (no other edits)
 */
import type { ComponentType } from 'react'

import { getTerminalBackends, type ProfileScope } from '@/hermes'
import type { TerminalBackendInfo } from '@/types/hermes'

import { useHostScopedQuery } from '../hooks/use-host-support'

import { ConfigField, type ConfigFieldProps } from './config-field'

type HostGatedFieldProps = ConfigFieldProps & {
  /** Saves dotted keys through the page's own draft (`ownedConfigWrites().runOwnedSave`). */
  onOwnedSave?: (owned: Record<string, unknown>) => Promise<unknown>
  profile?: ProfileScope
}

/** Backends to show dimmed: the ones whose probe says they cannot run on that machine. The current
 *  value is never one of them, so a user already on it can still read and change the field. */
export function blockedTerminalBackends(
  backends: readonly TerminalBackendInfo[],
  current: string
): TerminalBackendInfo[] {
  return backends.filter(backend => backend.status === 'unavailable' && backend.name !== current)
}

/** `terminal.backend`: the same probes as the Capabilities backend picker, so a backend that cannot
 *  run on that machine (Docker inside a container with no engine) is dimmed, with its reason. */
function TerminalBackendField({ onOwnedSave: _onOwnedSave, profile, ...props }: HostGatedFieldProps) {
  const { data } = useHostScopedQuery('terminal-backends', profile, getTerminalBackends, { staleTime: 30_000 })

  const current = String(props.value ?? '')
  const backends = data?.backends ?? []
  const blocked = blockedTerminalBackends(backends, current)
  const options = props.enumOptions ?? (props.schema.options ?? []).map(String)

  return (
    <ConfigField
      {...props}
      descriptionExtra={
        blocked.length > 0 ? (
          <span className="grid gap-0.5">
            {blocked.map(backend => (
              <span key={backend.name}>
                {backend.label}: {backend.detail}
              </span>
            ))}
          </span>
        ) : (
          props.descriptionExtra
        )
      }
      disabledOptions={blocked.map(backend => backend.name)}
      enumOptions={current && !options.includes(current) ? [...options, current] : options}
      optionLabels={props.optionLabels ?? Object.fromEntries(backends.map(backend => [backend.name, backend.label]))}
    />
  )
}

const HOST_GATED_FIELDS: Record<string, ComponentType<HostGatedFieldProps>> = {
  'terminal.backend': TerminalBackendField
}

/** A config row whose control depends on what the machine running Hermes can do; every other key
 *  renders the plain ConfigField. */
export function HostGatedConfigField(props: HostGatedFieldProps) {
  const Field = HOST_GATED_FIELDS[props.schemaKey]

  if (Field) {
    return <Field {...props} />
  }

  const { onOwnedSave: _onOwnedSave, profile: _profile, ...fieldProps } = props

  return <ConfigField {...fieldProps} />
}
