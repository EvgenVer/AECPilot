// Task T154 (UR85) on the REAL core: every settings page, row by row, has no English label left.
// The core's own schema draws most of these pages, so only a real core shows what a person sees.
// The lines found are written to test-results/t154/english.json next to a picture of each page.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { desktopDir } from '../lib/app'
import { launchStubStand, type StubStand } from '../lib/stub-stand'

let at: StubStand
const OUT = join(desktopDir, 'test-results', 't154')

test.beforeAll(async () => {
  test.setTimeout(400_000)
  at = await launchStubStand('live-t154')
})
test.afterAll(async () => {
  test.setTimeout(200_000)
  await at?.close()
})

const PAGES: Record<string, string[]> = {
  'config:appearance': ['general', 'theme', 'typography', 'window-layout', 'chat-display'],
  'config:model': ['main', 'auxiliary', 'delegation', 'moa'],
  'config:chat': ['behavior', 'attachments'],
  'config:workspace': ['projects', 'shell', 'files'],
  'config:safety': ['approvals', 'privacy', 'checkpoints'],
  'config:browser': ['network'],
  'config:memory': ['persistent', 'context'],
  'config:advanced': ['desktop', 'runtime', 'tools', 'terminal', 'output'],
  providers: [''],
  gateway: ['connection', 'devices'],
  keybinds: ['shortcuts', 'hud-gesture', 'screen-capture'],
  notifications: ['alerts', 'sounds'],
  sessions: ['archived'],
  keys: [''],
  mcp: [''],
  system: [''],
  backup: [''],
  about: ['updates']
}

/** Names, keys and paths: the same in every language, or written by the person. */
const NAMES = [
  /^AECPilot( Portal)?$/,
  // The chats and the files of the test profile.
  /^(Short hello greeting|Call (MCP )?sources_list)/,
  /^(templates|wiki|workspace|AGENTS\.md|Makefile)$/,
  // Colour themes and the sample of a terminal prompt.
  /^(Nous( Alt)?|GitHub|Catppuccin|Everforest|Solarized|Classic AECPilot|Midnight|Ember|Mono|Noir|Slate|Cyberpunk)$/,
  /^~\/project git:main/,
  // Keys of the keyboard.
  /^(Ctrl|Alt|Shift|Esc|PgUp|PgDn)( |$)/,
  // Models, services and their keys; tools the core has no words for.
  /^(stub-model|default|openai-codex|openrouter|gpt-[\w.-]+|[a-z]+\/[\w.-]+)$/,
  /^(MCP|ChatGPT|[Mm]em0|https:\/\/…|[A-Z0-9 ]+)$/,
  /^kanban_\w+$/,
  /^Aec (Rag|Roster|Sources|Workbench)$/
]

test('T154 no settings page has an English label', async () => {
  test.setTimeout(600_000)
  const { page } = at
  mkdirSync(OUT, { recursive: true })
  const report: Record<string, string[]> = {}
  for (const [tab, subpages] of Object.entries(PAGES)) {
    for (const subpage of subpages) {
      const name = `${tab.replace(':', '-')}${subpage ? `-${subpage}` : ''}`
      await page.evaluate(
        ([target, child]) => {
          window.location.hash = `#/settings?tab=${target}${child ? `&page=${child}` : ''}`
        },
        [tab, subpage]
      )
      await page.waitForTimeout(1500)
      await page.screenshot({ path: join(OUT, `${name}.png`) })
      report[name] = await page.evaluate(() => {
        const lines = new Set<string>()
        const keep = (value: null | string | undefined) => {
          const text = (value ?? '').replace(/\s+/g, ' ').trim()
          // A line with a Russian word is translated; a name inside it stays as it is.
          if (/[A-Za-z]{3,}/.test(text) && !/[а-яё]{2,}/i.test(text)) lines.add(text)
        }
        const seen = (element: Element) => {
          const box = element.getBoundingClientRect()
          return box.width > 0 && box.height > 0
        }
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const parent = node.parentElement
          if (parent && !parent.closest('script,style,code,kbd') && seen(parent))
            keep(node.textContent)
        }
        for (const element of document.querySelectorAll('[aria-label],[title],[placeholder]')) {
          if (!seen(element)) continue
          for (const name of ['aria-label', 'title', 'placeholder'])
            keep(element.getAttribute(name))
        }
        return [...lines]
      })
    }
  }
  writeFileSync(join(OUT, 'english.json'), JSON.stringify(report, null, 2), 'utf8')
  const labels = Object.entries(report).flatMap(([name, lines]) =>
    lines
      .filter((line) => !NAMES.some((pattern) => pattern.test(line)))
      .map((line) => `${name}: ${line}`)
  )
  expect(labels).toEqual([])
})
