/**
 * `corepack pnpm check:quick`: what a hook runs before the agent stops, so it has to end
 * within the hook's 150 seconds. Lint and ruff cover everything; the tests are only those of
 * the files that the last commit and the uncommitted changes touch.
 *
 * Types are checked only when a change can affect them, and for at most TYPES_LIMIT_S: the
 * same check took 36 s with its files in memory and 436 s without (measured 2026-12-29).
 * Past the limit it says so and does not fail; `corepack pnpm lint` always checks all types.
 *
 * Tests are chosen by NAME (`foo.ts` -> `foo.test.ts`), not by `vitest --changed`: that one
 * transforms every test file to build the import graph and took 210 s with nothing to run
 * (measured 2026-12-25). A test that only imports a changed file is left to the full run, and
 * so are the donor's tests: they compile through React Compiler, up to minutes per file.
 */
import { execFileSync, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const APP = join(ROOT, 'apps', 'desktop')
const TESTED = /^(apps\/desktop\/src|runtime)\/.+\.(ts|tsx|mjs)$/
const TYPED = /^apps\/desktop\/(src\/.+\.(ts|tsx|json)|[^/]+\.(ts|json))$|^pnpm-lock\.yaml$/
const TYPES_LIMIT_S = 110
const DONOR = 'apps/desktop/src/renderer/src/donor/'

/** The test files, relative to the repository, that belong to the changed files. */
export function testsFor(changed, exists) {
  const tests = new Set()
  for (const file of changed) {
    if (!TESTED.test(file) || file.startsWith(DONOR)) continue
    const stem = file.replace(/(\.test)?\.(ts|tsx|mjs)$/, '')
    for (const end of ['.test.ts', '.test.tsx', '.test.mjs']) {
      if (exists(stem + end)) tests.add(stem + end)
    }
  }
  return [...tests].sort()
}

/** Whether the changed files can change the result of the type check. */
export function touchesTypes(changed) {
  return changed.some((file) => TYPED.test(file))
}

function changedFiles() {
  const git = (...args) =>
    execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean)
  return [
    ...git('diff', '--name-only', '-z', 'HEAD~1'),
    ...git('ls-files', '--others', '--exclude-standard', '-z')
  ]
}

/**
 * Runs one check and prints its output in one piece, so parallel checks do not mix. A check
 * stopped at its limit counts as not run, not as failed.
 */
function run(name, command, args, cwd, limitSeconds) {
  const started = Date.now()
  return new Promise((done) => {
    const child = spawn(command, args, { cwd, windowsHide: true })
    let output = ''
    let stopped = false
    const timer =
      limitSeconds &&
      setTimeout(() => {
        stopped = true
        child.kill()
      }, limitSeconds * 1000)
    child.stdout.on('data', (chunk) => (output += chunk))
    child.stderr.on('data', (chunk) => (output += chunk))
    const finish = (ok) => {
      clearTimeout(timer)
      if (stopped) {
        console.log(`SKIP ${name}: not finished in ${limitSeconds} s, run corepack pnpm lint`)
        done(true)
        return
      }
      const seconds = Math.round((Date.now() - started) / 1000)
      console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} (${seconds} s)`)
      if (!ok) console.log(output.trimEnd())
      done(ok)
    }
    child.on('error', (error) => {
      output += error.message
      finish(false)
    })
    child.on('close', (code) => finish(code === 0))
  })
}

async function main() {
  const changed = changedFiles()
  const tests = testsFor(changed, (file) => existsSync(join(ROOT, file)))
  const tool = (path) => join(APP, 'node_modules', path)
  const cache = 'node_modules/.cache'
  const node = process.execPath
  const checks = [
    run('eslint', node, [tool('eslint/bin/eslint.js'), '--cache', '--cache-location', `${cache}/eslint/`, '.'], APP),
    run('ruff check', 'uv', ['run', 'ruff', 'check', '.'], ROOT),
    run('ruff format', 'uv', ['run', 'ruff', 'format', '--check', '.'], ROOT)
  ]
  if (!touchesTypes(changed)) console.log('ok   types: no typed file changed')
  else {
    checks.push(run('types', node, [tool('typescript/bin/tsc'), '--noEmit', '--incremental', '--tsBuildInfoFile', `${cache}/tsc/app.tsbuildinfo`], APP, TYPES_LIMIT_S))
  }
  if (tests.length === 0) console.log('ok   tests: none beside the changed files')
  else {
    const paths = tests.map((file) => join(ROOT, file).replaceAll('\\', '/'))
    checks.push(run(`tests: ${tests.join(', ')}`, node, [tool('vitest/vitest.mjs'), 'run', ...paths], APP))
  }
  if ((await Promise.all(checks)).includes(false)) process.exitCode = 1
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main()
