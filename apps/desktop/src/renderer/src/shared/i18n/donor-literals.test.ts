// Their catalogs are covered by `ru-coverage.test.ts`; this gate covers the text
// Hermes writes past them, straight into a component (task T124). It parses the
// donor zone and fails on a visible English string that is not wrapped in
// `aecLit(...)`, on a wrapped one without a Russian pair, and on a pair nobody
// uses — so the next pin lift shows the new strings instead of shipping them.
//
// «Visible» means: JSX text, the attributes and fields that hold a label
// (`title`, `aria-label`, `placeholder`…) and the arguments of `notify*`. Strings
// returned from a plain function are not tracked: too many of them are ids.
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

import ts from 'typescript'
import { describe, expect, it } from 'vitest'

import { bindAecLocale } from './aec-translate'
import { aecLit } from './donor-literals'
import { DONOR_LITERALS_RU } from './donor-literals-ru'

const ZONE = join(__dirname, '..', '..', 'donor')

/** Files whose strings are translated another way, are not for a person, or are not on screen. */
const SKIP = [
  // Their own per-language tables: every locale side by side, Russian included.
  /^i18n\//,
  /-copy(-\w+)?\.ts$/,
  /locales\.ts$/,
  /\/i18n\.ts$/,
  /redesign-wording|group-surface/,
  // Labels translated where they are shown: themes, layouts, slash commands, config fields.
  /^themes\/(presets|portal|vscode|install|skin|context)/,
  /layout-presets/,
  /desktop-slash-commands|settings\/constants/,
  // Text for the model, the core or a log, not for a person.
  /voice-live|voice-progress|voice-conversation|gemini-live|preview-act|preview-annotate/,
  /^lib\/tour\/|group-(round|turns|chat)|rewind\.ts|prompt-actions\/submit\.ts/,
  /approval-request|device-requests|server-request-context|hermes-shared|hermes-electron/,
  /use-gateway-boot|runtime-loader|plugin-files|gateway-events|generated/,
  // Names of services and API protocols: the same in every language.
  /embeds\/providers\//,
  /custom-endpoints-settings/,
  // `title` is the classic view's tab; the product shows only the new one (HX40), which reads
  // the translated `label` next to it.
  /chat\/route-tile/,
  // Surfaces the product does not mount (docs/PRODUCT.md, HX entries).
  /design-system|\/dev\/|credits|billing|cloud-machines|free-tier|right-sidebar\/terminal/,
  /local-models|window-controls|desktop-install-overlay|store\/updates|project-idea/,
  /page-header-skeleton|chat\/wing|bot-chat|canonical-chat|create-dialog|model-picker/,
  /realtime-socket|browser-notifications|mcp-dashboard|send-diagnostics|update-error-report/,
  /version-details|avatar-image|preview-targets|commit-changelog|use-slash-completions/
]

const LABEL = new Set([
  'aria-label',
  'title',
  'label',
  'placeholder',
  'description',
  'tooltip',
  'alt',
  'confirmLabel',
  'cancelLabel',
  'busyLabel',
  'doneLabel',
  'hint',
  'subtitle',
  'heading',
  'message'
])

/** Names, paths and codes: the same in every language. */
const NOT_PROSE =
  /^(SOUL\.md|AECPilot( Market| \(default\))?|Claude Code|Codex|Ctrl K|Tab|Git Bash|Markdown|Git|OpenRouter|Fireworks AI|MoA:|HTML|SVG)$|^(CF-|@|hermes |~\/|https|every 1d|·|— SOUL|omnirouter)|^[^\s]+$(?<![A-Z][a-z]+)|SKILL\.md|\/Mtok|^(GPU|RAM|PR) /

const isProse = (text: string): boolean => {
  const bare = text.replace(/\{\d+\}/g, '').trim()
  return (
    /[A-Za-z]{2,}/.test(bare) &&
    !/[а-яё]/i.test(bare) &&
    !NOT_PROSE.test(text.trim()) &&
    // A label starts with a capital letter or is a sentence; `idle`, `tool:x` are ids.
    /^[^a-z]*[A-Z][a-z]/.test(bare)
  )
}

const unescape = (text: string): string =>
  text
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')

interface Scan {
  bare: string[]
  wrapped: Set<string>
  strings: Set<string>
}

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return sources(path)
    return /\.tsx?$/.test(entry.name) && !/\.(test|stories)\.|test-utils/.test(entry.name)
      ? [path]
      : []
  })
}

function scanZone(): Scan {
  const found: Scan = { bare: [], wrapped: new Set(), strings: new Set() }
  for (const path of sources(ZONE)) {
    const rel = relative(ZONE, path).replaceAll('\\', '/')
    const file = ts.createSourceFile(
      path,
      readFileSync(path, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
      path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    )
    const skipped = SKIP.some((pattern) => pattern.test(rel))
    const report = (node: ts.Node, text: string): void => {
      if (skipped || !isProse(text)) return
      // A table declared at module level is translated where it is shown.
      if (!ts.findAncestor(node.parent, ts.isFunctionLike) && text in DONOR_LITERALS_RU) return
      const { line } = file.getLineAndCharacterOfPosition(node.getStart())
      found.bare.push(`${rel}:${line + 1} ${text}`)
    }
    const visible = (node: ts.Expression): void => {
      if (ts.isStringLiteralLike(node)) report(node, node.text)
      else if (ts.isTemplateExpression(node)) {
        report(
          node,
          node.head.text +
            node.templateSpans.map((span, i) => `{${i}}${span.literal.text}`).join('')
        )
      } else if (ts.isConditionalExpression(node)) {
        visible(node.whenTrue)
        visible(node.whenFalse)
      } else if (ts.isParenthesizedExpression(node)) visible(node.expression)
      else if (ts.isBinaryExpression(node)) {
        const operator = node.operatorToken.kind
        if (
          operator === ts.SyntaxKind.AmpersandAmpersandToken ||
          operator === ts.SyntaxKind.BarBarToken ||
          operator === ts.SyntaxKind.QuestionQuestionToken
        )
          visible(node.right)
      }
    }
    const visit = (node: ts.Node): void => {
      if (ts.isStringLiteralLike(node)) found.strings.add(node.text)
      if (ts.isJsxText(node)) report(node, unescape(node.text).replace(/\s+/g, ' ').trim())
      else if (ts.isJsxAttribute(node) && LABEL.has(node.name.getText()) && node.initializer) {
        if (ts.isStringLiteral(node.initializer)) visible(node.initializer)
        else if (ts.isJsxExpression(node.initializer) && node.initializer.expression)
          visible(node.initializer.expression)
      } else if (ts.isJsxExpression(node) && node.expression && !ts.isJsxAttribute(node.parent))
        visible(node.expression)
      else if (ts.isPropertyAssignment(node) && LABEL.has(node.name.getText().replaceAll("'", '')))
        visible(node.initializer)
      else if (ts.isCallExpression(node)) {
        const callee = node.expression.getText()
        if (/(^|\.)notify\w*$/.test(callee)) node.arguments.forEach(visible)
        if (callee === 'aecLit') {
          const collect = (arg: ts.Node): void => {
            if (ts.isStringLiteralLike(arg)) found.wrapped.add(arg.text)
            else if (ts.isConditionalExpression(arg)) {
              collect(arg.whenTrue)
              collect(arg.whenFalse)
            }
          }
          collect(node.arguments[0])
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(file)
  }
  return found
}

describe('inline English of the donor zone', () => {
  const zone = scanZone()

  it('has no visible string outside the dictionary', () => {
    expect(zone.bare).toEqual([])
  })

  it('has a Russian pair for every wrapped string', () => {
    expect([...zone.wrapped].filter((text) => !(text in DONOR_LITERALS_RU))).toEqual([])
  })

  it('keeps no pair their code no longer uses', () => {
    expect(Object.keys(DONOR_LITERALS_RU).filter((text) => !zone.strings.has(text))).toEqual([])
  })

  it('keeps the placeholders of the original', () => {
    const marks = (text: string): string[] => [...new Set(text.match(/\{\d+\}/g) ?? [])].sort()
    // Russian needs no plural ending, so it may drop the English one.
    const broken = Object.entries(DONOR_LITERALS_RU).filter(
      ([en, ru]) => !en.includes('process{1}') && marks(en).join() !== marks(ru).join()
    )
    expect(broken).toEqual([])
  })

  it('follows the language of the window and fills the values', () => {
    let locale = 'ru'
    bindAecLocale(() => locale)
    expect(aecLit('Close {0}', 'План')).toBe('Закрыть «План»')
    expect(aecLit('A theme from a plugin')).toBe('A theme from a plugin')
    locale = 'en'
    expect(aecLit('Close {0}', 'Plan')).toBe('Close Plan')
  })
})
