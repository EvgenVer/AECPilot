/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/electron/connection-target.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
/**
 * Where a registry connection id currently leads, as one comparable value. An id is only a name: an
 * edit can point it at another machine while a dialog that listed it is still open. An action the
 * user confirmed against a connection binds to this key and is refused when the key changed.
 *
 * Non-secret dial fields only, so the renderer computes the same key from its sanitized registry
 * row. Standalone (no `import 'electron'`) so both processes and `node --test` load it.
 */
export interface ConnectionTargetFields {
  kind: string
  url?: null | string
  authMode?: null | string
  org?: null | string
  host?: null | string
  user?: null | string
  port?: null | number
  keyPath?: null | string
  remoteHermesPath?: null | string
  remoteProfile?: null | string
}

export function connectionTargetKey(connection: ConnectionTargetFields): string {
  return JSON.stringify([
    connection.kind,
    connection.url ?? null,
    connection.authMode ?? null,
    connection.org ?? null,
    connection.host ?? null,
    connection.user ?? null,
    connection.port ?? null,
    connection.keyPath ?? null,
    connection.remoteHermesPath ?? null,
    connection.remoteProfile ?? null
  ])
}
