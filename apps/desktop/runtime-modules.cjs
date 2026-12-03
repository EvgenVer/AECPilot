// The `runtime/*.mjs` modules the installed app runs: the ones the main process imports
// (`src/main/index.ts`, by path at run time) and what they import in turn. Everything
// else in `runtime/` is development tooling — setup, probes, contract and parity
// checks, `reset-clean.mjs` that kills Electron and deletes the app's data — and stays
// out of the installer (full review 2026-12-02, L31). `runtime-modules.test.ts` checks
// this list against the imports, so a new module cannot be forgotten.
const RUNTIME_MODULES = [
  'default-soul.mjs',
  'hermes-env.mjs',
  'memory-config.mjs',
  'narrowed-toolsets.mjs',
  'register-aec-rag.mjs',
  'register-aec-roster.mjs',
  'register-aec-sources.mjs',
  'register-aec-workbench.mjs',
  'register-delegation-plugin.mjs',
  'register-mem0-plugin.mjs',
  'register-secret-filter.mjs',
  'serve.mjs'
]

module.exports = { RUNTIME_MODULES }
