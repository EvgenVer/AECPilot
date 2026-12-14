/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/lib/cloud-cold-start.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits:
 *   [5] their product name in user-visible strings → ours (SPEC C12)
 * (no other edits)
 */
import { isTimeoutError } from '@/lib/with-timeout'

/**
 * Whether a failed dial of a Hermes Cloud machine is its cold start: the machine (asleep, or still
 * starting) did not answer in time, or answered "not yet" (503). Only that is the "available,
 * waking" state the app parks and retries quietly. Anything else (stopped, access lost, an update
 * required, a local gateway that will not start) is a real failure the user sees with its reason.
 *
 * Main's dial errors cross IPC as their message (Electron drops custom fields), so the cold-start
 * class is read from main's own transport wording: its connect timeouts and the ticket mint's
 * unreachable-host answer. A refused connection (nothing listening) is not a cold start.
 */
const COLD_START_MARKERS = [
  'Timed out connecting to agent core',
  'Timed out reconnecting to agent core',
  'Timed out re-minting the gateway WebSocket URL',
  'the connection timed out or the host could not be resolved',
  'while refreshing its WebSocket ticket. Try reconnecting.'
] as const

/** A 503 ("not yet") from the machine, as main's API transport words it (`503: <detail>`). */
const NOT_YET = /(^|[\s:])503: |\(status 503\)/

export function isCloudColdStart(error: unknown): boolean {
  if (isTimeoutError(error)) {
    return true
  }

  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : ''

  return COLD_START_MARKERS.some(marker => message.includes(marker)) || NOT_YET.test(message)
}

/**
 * The REAL failures of a Hermes Cloud machine, by main's own wording (an IPC rejection keeps only the
 * message): stopped or failed (the listing's lifecycle; no dial wakes it) and lost access. Only these
 * make the machine read as failed. Everything else a dial can meet means it is available: asleep,
 * waking (a cold start), waiting on a sign-in, a profile this gateway does not serve, a transport
 * hiccup. An allowlist, so a new waiting state can never read as broken.
 */
const REAL_FAILURES = [
  /This Hermes Cloud machine is [a-z]+\. Start it in Hermes Cloud, then try again\./,
  /You no longer have access to this Hermes Cloud agent\.[^\n]*/
] as const

export function cloudRealFailureReason(error: unknown): null | string {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : ''

  for (const failure of REAL_FAILURES) {
    const found = message.match(failure)

    if (found) {
      return found[0]
    }
  }

  return null
}
