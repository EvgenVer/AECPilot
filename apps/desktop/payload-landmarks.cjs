// Full review 2026-12-02 (M22): a staging that failed half-way used to give a "full"
// installer without the core or without the MCP servers' interpreter. `afterPack` in
// electron-builder.config.cjs refuses a packed app that lacks either; the check lives here
// so a test can run it without a build.
const fs = require('node:fs')
const path = require('node:path')

const PAYLOAD_LANDMARKS = ['runtime/core/manifest.json', 'runtime/mcp/python/python.exe']

/** The landmarks missing from a packed app folder. */
function absentLandmarks(appOutDir) {
  return PAYLOAD_LANDMARKS.filter((rel) => !fs.existsSync(path.join(appOutDir, ...rel.split('/'))))
}

module.exports = { PAYLOAD_LANDMARKS, absentLandmarks }
