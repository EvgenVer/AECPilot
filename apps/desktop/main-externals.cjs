// The packages the main process loads from `node_modules` at run time, and the check
// that the built main asks for nothing else (task T64, found on the 0.2.0 zip: the
// workbench's `yaml` and `@modelcontextprotocol/sdk` stayed external, the packed app
// has no `node_modules` for them, and the main process died before it chose its data
// folder — so Electron fell back to `%APPDATA%`).
//
// One list for both sides: electron.vite.config.ts bundles every other dependency into
// the main process, electron-builder.config.cjs copies these with their closure, and
// `afterPack` stops the build if the built main still asks for a package not here.
// @ts-check
'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { builtinModules } = require('node:module')

/** `import('exceljs')` (sheet-read) and `import('get-windows')` (os-windows): a native
 *  addon and a large lazily loaded library — everything else is bundled. */
const MAIN_RUNTIME_PACKAGES = ['exceljs', 'get-windows']

const BUILTINS = new Set(builtinModules)

/** The package name of a module request: `@scope/name/sub.js` -> `@scope/name`. */
function packageOf(request) {
  const parts = request.split('/')
  return request.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
}

/** A real `require("x")` / `import("x")` call, not text inside a string: bundled ajv
 *  carries `'require("ajv/dist/runtime/uri").default'` as code it generates. Hence no
 *  quote, backtick, backslash or name character right before the keyword, and no
 *  escaped quote inside. */
const MODULE_CALL = /(?<![\w$.'"`\\])(?:require|import)\(\s*(["'])([^"'\\./][^"'\\]*)\1\s*\)/g

/** The packages a built file asks for by bare name — `require("x")` and `import("x")` —
 *  without Node's built-ins, `electron` and relative paths. */
function bareModules(source) {
  const found = new Set()
  for (const match of source.matchAll(MODULE_CALL)) {
    const request = match[2]
    if (request.startsWith('node:') || BUILTINS.has(request) || BUILTINS.has(packageOf(request))) {
      continue
    }
    if (packageOf(request) === 'electron') continue
    found.add(packageOf(request))
  }
  return [...found].sort()
}

/** Packages the built main process (`out/main/*.js`) asks for that the packed app will
 *  not have. Empty — the build is safe to ship. */
function missingMainPackages(outMainDir, allowed = MAIN_RUNTIME_PACKAGES) {
  const asked = new Set()
  for (const name of fs.readdirSync(outMainDir)) {
    if (!name.endsWith('.js')) continue
    for (const pkg of bareModules(fs.readFileSync(path.join(outMainDir, name), 'utf-8'))) {
      asked.add(pkg)
    }
  }
  return [...asked].filter((pkg) => !allowed.includes(pkg)).sort()
}

module.exports = { MAIN_RUNTIME_PACKAGES, bareModules, missingMainPackages }
