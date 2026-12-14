/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/i18n/types_sandbox.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
/** Copy for a profile a plugin runs in a sandbox on this computer (host.setProfileBackend). */
export interface SandboxCopy {
  /** While the plugin starts the profile's sandbox (this computer's backend keeps serving it). */
  starting: string
  /** While the sandbox stops and the profile moves back to this computer's backend. */
  stopping: string
  /** A planned restart of the sandboxed backend. */
  restarting: string
}
