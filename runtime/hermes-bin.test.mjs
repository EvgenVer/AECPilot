// Task 3G.18 (D-141): our `hermes` first on the PATH of the core's processes.

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { AEC_BIN_DIR, gatewayLockDir, RUNTIME_DIR, withOurHermesOnPath } from './hermes-env.mjs'

describe('withOurHermesOnPath', () => {
  it('puts our folder first and keeps the rest in order', () => {
    const foreign = path.join('C:', 'Users', 'x', 'AppData', 'Local', 'hermes', 'bin')
    const env = withOurHermesOnPath({ PATH: [foreign, 'C:\\Windows'].join(path.delimiter) })

    expect(env.PATH.split(path.delimiter)).toEqual([AEC_BIN_DIR, foreign, 'C:\\Windows'])
  })

  it("keeps the key's spelling (Windows stores `Path`) and does not duplicate our folder", () => {
    const env = withOurHermesOnPath({ Path: ['C:\\a', AEC_BIN_DIR].join(path.delimiter), X: '1' })

    expect(Object.keys(env).filter((key) => key.toUpperCase() === 'PATH')).toEqual(['Path'])
    expect(env.Path.split(path.delimiter)).toEqual([AEC_BIN_DIR, 'C:\\a'])
    expect(env.X).toBe('1')
  })

  it('works without any PATH at all', () => {
    expect(withOurHermesOnPath({}).PATH).toBe(AEC_BIN_DIR)
  })

  // 30.09.2026: the core prepends a standard install's folders at start unless they
  // are on PATH already — a routine then ran the foreign `hermes.exe` from venv\Scripts.
  it("puts the core's known install folders that exist BEHIND ours, once", () => {
    const lad = path.join('C:', 'Users', 'x', 'AppData', 'Local')
    const venv = path.join(lad, 'hermes', 'hermes-agent', 'venv', 'Scripts')
    const winget = path.join(lad, 'Microsoft', 'WinGet', 'Links')
    const existing = new Set([venv, winget])
    const env = withOurHermesOnPath(
      { LOCALAPPDATA: lad, PATH: ['C:\\Windows', winget.toUpperCase()].join(path.delimiter) },
      (dir) => existing.has(dir)
    )

    expect(env.PATH.split(path.delimiter)).toEqual([
      AEC_BIN_DIR,
      'C:\\Windows',
      winget.toUpperCase(),
      venv
    ])
  })

  it('adds nothing that does not exist', () => {
    const env = withOurHermesOnPath({ LOCALAPPDATA: 'C:\\nowhere', PATH: 'C:\\a' }, () => false)
    expect(env.PATH.split(path.delimiter)).toEqual([AEC_BIN_DIR, 'C:\\a'])
  })

  it("mirrors the core's list — a core upgrade that changes it fails here", () => {
    const stdio = fs.readFileSync(
      path.join(RUNTIME_DIR, '.hermes-src', 'hermes_cli', 'stdio.py'),
      'utf-8'
    )
    const body = stdio.slice(stdio.indexOf('def _augment_path_with_known_tools'))
    const dirs = [
      ...body
        .slice(0, body.indexOf('existing ='))
        .matchAll(/os\.path\.join\(local_appdata, ([^)]*)\)/g)
    ].map((match) => match[1].replaceAll('"', '').split(', ').join('/'))
    expect(dirs).toEqual([
      'hermes/git/cmd',
      'hermes/git/bin',
      'hermes/git/usr/bin',
      'hermes/hermes-agent/venv/Scripts',
      'Microsoft/WinGet/Links'
    ])
  })
})

describe('the wrappers', () => {
  it("both go through the gate with the pinned core's Python, nowhere else", () => {
    const sh = fs.readFileSync(path.join(AEC_BIN_DIR, 'hermes'), 'utf-8')
    const cmd = fs.readFileSync(path.join(AEC_BIN_DIR, 'hermes.cmd'), 'utf-8')
    const gate = fs.readFileSync(path.join(AEC_BIN_DIR, 'hermes_gate.py'), 'utf-8')

    expect(sh.startsWith('#!/bin/sh\n')).toBe(true)
    // Task T21.2: the staged core payload's own Python first, the development venv after.
    expect(sh).toContain('"$here"/../core/tools/python-*/python.exe')
    expect(sh.indexOf('/../core/tools/python-')).toBeLessThan(
      sh.indexOf('venv="$here/../.hermes-venv"')
    )
    expect(sh).toContain('"$here/hermes_gate.py" "$@"')
    expect(cmd).toContain('set "AEC_GATE_PY=%~dp0..\\.hermes-venv\\Scripts\\python.exe"')
    expect(cmd).toContain('for /d %%P in ("%~dp0..\\core\\tools\\python-*")')
    expect(cmd).toContain('"%AEC_GATE_PY%" -s "%~dp0hermes_gate.py" %*')
    expect(cmd).toContain('exit /b %ERRORLEVEL%')
    // …and the gate runs the launcher the payload's manifest names, else the venv's.
    expect(gate).toContain('json.load(handle)["runtime"]["commands"]["hermes"]')
    expect(gate).toContain('os.path.join(venv, "Scripts", "hermes.exe")')
    expect(path.dirname(AEC_BIN_DIR)).toBe(RUNTIME_DIR)
  })

  // D-165: 30.09.2026 агент поставил MCP-сервер через `printf 'y' | hermes mcp add …`.
  // T108 (решение владельца 2026-11-30): `mcp` снова открыт, остальное — нет.
  const venvPython = path.join(RUNTIME_DIR, '.hermes-venv', 'Scripts', 'python.exe')
  it.skipIf(!fs.existsSync(venvPython))(
    'the gate lets through only routines and MCP servers',
    () => {
      const code = [
        'import sys',
        `sys.path.insert(0, ${JSON.stringify(AEC_BIN_DIR)})`,
        'from hermes_gate import allowed',
        'cases = [',
        "  ['-p', 'smeta-kopiya', 'chat', '-c', 'Routine: x', '-q', 'mcp add config set'],",
        "  ['--profile=smeta', 'chat'], ['chat', '-q', 'hi'], ['--version'], ['-h'],",
        "  ['mcp', 'add', 'fs'], ['-p', 'default', 'mcp', 'add', 'fs'], ['mcp', 'remove', 'fs'],",
        "  ['config', 'set', 'a', 'b'], ['plugins', 'install', 'x'], ['skills', 'install', 'x'],",
        "  ['--yolo', 'chat'], ['--yolo', 'mcp', 'add', 'fs'], [], ['-p'],",
        // Stage 5 security review: never another specialist's profile, never a secret
        // written into config.yaml; `--env` after `--args` is the server's own argument.
        "  ['mcp', 'add', 'x', '--command', 'npx', '--env', 'TOKEN=abc'],",
        "  ['mcp', 'add', 'x', '--env=TOKEN=abc'], ['mcp', 'add', 'x', '--url', 'u', '--auth', 'header'],",
        "  ['mcp', 'add', 'x', '--url', 'u', '--auth=header'], ['--profile=smeta', 'mcp', 'list'],",
        "  ['mcp', 'add', 'x', '--command', 'npx', '--args', 'srv', '--env', 'dev'],",
        "  ['mcp', 'add', 'x', '--url', 'u', '--auth', 'oauth'],",
        ']',
        "print(''.join('1' if allowed(c) else '0' for c in cases))"
      ].join('\n')
      const out = execFileSync(venvPython, ['-c', code], { encoding: 'utf-8' }).trim()

      expect(out).toBe('11111' + '101' + '00000' + '00' + '00000' + '11')
    }
  )

  // T21.2 (D-165): in a payload the core puts `runtime/core/bin` first on the agent's
  // terminal PATH, so the payload carries a `hermes` script that hands over to the gate.
  const payloadHermes = path.join(RUNTIME_DIR, 'core', 'bin', 'hermes')
  it.skipIf(!fs.existsSync(path.join(RUNTIME_DIR, 'core', 'manifest.json')))(
    "the staged payload's bin/hermes hands the agent's commands to our gate",
    () => {
      const script = fs.readFileSync(payloadHermes, 'utf-8')
      expect(script.startsWith('#!/bin/sh\n')).toBe(true)
      expect(script).toContain('exec "$(dirname "$0")/../../bin/hermes" "$@"')
      expect(path.resolve(path.dirname(payloadHermes), '..', '..', 'bin')).toBe(AEC_BIN_DIR)
    }
  )

  it('carry no key and set no HERMES_HOME — both come from the calling process', () => {
    for (const name of ['hermes', 'hermes.cmd']) {
      const text = fs.readFileSync(path.join(AEC_BIN_DIR, name), 'utf-8')
      expect(text).not.toMatch(/API_KEY|HERMES_HOME=/)
    }
  })
})

// Task T66 (owner 2026-11-12): the document skills get their interpreter from the gate,
// a separate environment of the payload — never the core's, never from the network.
describe('the documents environment (T66)', () => {
  const venvPython = path.join(RUNTIME_DIR, '.hermes-venv', 'Scripts', 'python.exe')
  it.skipIf(!fs.existsSync(venvPython))("the gate answers only the skills' exact command", () => {
    const code = [
      'import sys',
      `sys.path.insert(0, ${JSON.stringify(AEC_BIN_DIR)})`,
      'from hermes_gate import allowed, docs_request',
      'D = ["pm", "environment", "documents"]',
      'cases = [',
      '  D + ["--extra", "documents", "--extra", "documents-pdf"],',
      '  D + ["--extra", "documents-pdf", "--extra", "documents"],',
      '  D + ["--extra", "documents"],',
      '  D + ["--extra", "documents", "--extra", "documents-pdf", "--extra", "mcp"],',
      '  D + ["--requirement", "requests", "--extra", "documents-pdf"],',
      '  ["pm", "environment", "other", "--extra", "documents", "--extra", "documents-pdf"],',
      '  ["pm", "install", "--extra", "documents", "--extra", "documents-pdf"],',
      '  ["-p", "x", "pm", "environment", "documents", "--extra", "documents", "--extra", "documents-pdf"],',
      ']',
      "print(''.join('1' if docs_request(c) else '0' for c in cases))",
      // The rest of `pm` stays refused.
      "print(''.join('1' if allowed(c) else '0' for c in cases))"
    ].join('\n')
    const out = execFileSync(venvPython, ['-c', code], { encoding: 'utf-8' }).trim().split(/\r?\n/)

    expect(out[0]).toBe('11' + '000000')
    expect(out[1]).toBe('00000000')
  })

  const core = path.join(RUNTIME_DIR, 'core')
  const gitDir = fs.existsSync(path.join(core, 'tools'))
    ? fs.readdirSync(path.join(core, 'tools')).find((name) => name.startsWith('git-'))
    : undefined
  const bash = gitDir && path.join(core, 'tools', gitDir, 'bin', 'bash.exe')
  const ready =
    !!bash && fs.existsSync(bash) && fs.existsSync(path.join(core, 'docs-env', 'python'))

  it.skipIf(!ready)(
    "the skill's own block finds the interpreter offline and builds .docx and .xlsx",
    () => {
      const skill = path.join(
        RUNTIME_DIR,
        '.hermes-src',
        'skills',
        'productivity',
        'microsoft-office'
      )
      const text = fs.readFileSync(path.join(skill, 'SKILL.md'), 'utf-8').replace(/\r\n/g, '\n')
      const start = text.indexOf('  ```bash\n  python -c "import docx, pptx, openpyxl"')
      expect(
        start,
        "the skill's Prerequisites block (a core upgrade that changes it fails here)"
      ).toBeGreaterThan(0)
      const body = text.slice(text.indexOf('\n', start) + 1, text.indexOf('  ```\n', start + 10))
      const block = body.replace(/^ {2}/gm, '')
      expect(block).toContain(
        'PY="$(hermes pm environment documents --extra documents --extra documents-pdf)"'
      )

      // A copy of the skill: its scripts would write bytecode into the core checkout.
      const work = fs.mkdtempSync(path.join(os.tmpdir(), 'aec-t66-'))
      try {
        fs.cpSync(path.join(skill, 'scripts'), path.join(work, 'scripts'), { recursive: true })
        fs.writeFileSync(
          path.join(work, 'doc.json'),
          JSON.stringify({
            blocks: [
              { type: 'heading', text: 'Пояснительная записка', level: 1 },
              { type: 'table', header: ['Марка', 'Класс'], rows: [['КЖ', 'B25']] }
            ]
          })
        )
        fs.writeFileSync(
          path.join(work, 'book.json'),
          JSON.stringify({
            sheets: [
              {
                name: 'Смета',
                rows: [
                  ['Позиция', 'Сумма'],
                  ['Плиты', 120]
                ]
              }
            ]
          })
        )
        const script = [
          block,
          '"$PY" scripts/docx_create.py doc.json out.docx',
          '"$PY" scripts/xlsx_create.py book.json out.xlsx',
          '"$PY" scripts/docx_read.py --text out.docx',
          '"$PY" -c "import importlib.util as u; print(\'core:\', u.find_spec(\'hermes_cli\'))"',
          'echo "PY=$PY"'
        ].join('\n')
        fs.writeFileSync(path.join(work, 'run.sh'), script)
        const usrBin = path.join(core, 'tools', gitDir, 'usr', 'bin')
        const out = execFileSync(bash, ['run.sh'], {
          cwd: work,
          encoding: 'utf-8',
          env: {
            SYSTEMROOT: process.env.SYSTEMROOT,
            TEMP: work,
            TMP: work,
            // No `python` of the machine: the block must take the `hermes` branch.
            PATH: [AEC_BIN_DIR, usrBin].join(path.delimiter),
            // Any download would fail here.
            HTTP_PROXY: 'http://127.0.0.1:9',
            HTTPS_PROXY: 'http://127.0.0.1:9',
            UV_OFFLINE: '1',
            PYTHONDONTWRITEBYTECODE: '1',
            // As the core's terminal sets it (`tools/environments/local.py`).
            PYTHONUTF8: '1'
          }
        })

        expect(out).toMatch(/PY=.*\/core\/docs-env\/python\s*$/m)
        expect(out).toContain('Пояснительная записка')
        expect(out).toContain('core: None')
        expect(fs.statSync(path.join(work, 'out.docx')).size).toBeGreaterThan(1000)
        expect(fs.statSync(path.join(work, 'out.xlsx')).size).toBeGreaterThan(1000)
      } finally {
        fs.rmSync(work, { recursive: true, force: true })
      }
    },
    60000
  )
})

describe('gatewayLockDir (D-164)', () => {
  it('lives inside the profile, not in the shared ~/.local/state/hermes', () => {
    const home = path.join('D:', 'aec', 'profile')
    expect(path.dirname(gatewayLockDir(home))).toBe(home)
  })
})
