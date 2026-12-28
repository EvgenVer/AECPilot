/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/lib/docs.ts
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
/**
 * docs.ts — canonical docs-site links used by the renderer's recovery and
 * setup surfaces. Single authority so the "reinstall the app" affordance
 * (bundled installs with a damaged payload) and any future doc links point
 * at the same place.
 */
export const DESKTOP_DOCS_URL = 'https://hermes-agent.nousresearch.com/docs/user-guide/desktop'

/** The way back for saved work this version can't read (older release on a newer install's data). */
export const ROLLBACK_DOCS_URL =
  'https://hermes-agent.nousresearch.com/docs/getting-started/updating#rolling-back-to-an-older-release'

/** The docs home, for a general "Documentation" link. */
export const DOCS_URL = 'https://hermes-agent.nousresearch.com/docs/'
