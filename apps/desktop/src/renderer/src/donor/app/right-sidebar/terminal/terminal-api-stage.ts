/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/right-sidebar/terminal/terminal-api-stage.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { useStore } from '@nanostores/react'
import { computed } from 'nanostores'
import { useEffect, useMemo, useState } from 'react'

import { $connectionsRegistry } from '@/store/connection-registry-state'

import { awaitsConnectionList } from './remote-terminal-api'
import { terminalGatewayOf } from './terminal-gateway'
import { $terminals } from './terminals'

/** Where a tab is in picking its terminal API:
 *  - `pending`: a remote tab waits for the connection list before it binds one;
 *  - `unresolved`: the list never came, so the tab says so and binds once it does;
 *  - `removed`: its machine left the list, so its socket ends;
 *  - `ready`: bind the tab's machine's API. */
export type TerminalApiStage = 'pending' | 'ready' | 'removed' | 'unresolved'

/** How long a restored remote tab waits for the connection list before it reports why it is not open. */
export const CONNECTION_LIST_WAIT_MS = 15_000

export function useTerminalApiStage(id: string): TerminalApiStage {
  const registry = useStore($connectionsRegistry)

  const $removed = useMemo(
    () => computed($terminals, list => Boolean(list.find(term => term.id === id)?.gatewayRemoved)),
    [id]
  )

  const removed = useStore($removed)

  const waits = awaitsConnectionList(terminalGatewayOf($terminals.get().find(term => term.id === id)), registry)

  const [late, setLate] = useState(false)

  useEffect(() => {
    if (!waits) {
      return
    }

    const timer = window.setTimeout(() => setLate(true), CONNECTION_LIST_WAIT_MS)

    return () => window.clearTimeout(timer)
  }, [waits])

  if (removed) {
    return 'removed'
  }

  if (waits) {
    return late ? 'unresolved' : 'pending'
  }

  return 'ready'
}
