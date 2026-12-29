/**
 * Per-tool rules «allow / ask / deny» of the core (`approvals.tools`, core v1.1.2,
 * `approval/tool_policy.py`) as the rows of our settings card (UR78). The strictest matching
 * rule wins in the core, so a row also knows when a wider rule overrules its own choice.
 */
export const TOOL_RULE_VERBS = ['allow', 'ask', 'deny'] as const

export type ToolRuleVerb = (typeof TOOL_RULE_VERBS)[number]

const STRICTNESS: Record<ToolRuleVerb, number> = { allow: 0, ask: 1, deny: 2 }

export interface ToolRuleRow {
  /** The key in `approvals.tools`: a tool name, or `mcp__<server>__*` for a connected server. */
  rule: string
  verb: ToolRuleVerb
  /** What applies in fact when another rule is stricter than this row's own. */
  overruledBy?: { rule: string; verb: ToolRuleVerb }
}

export interface ToolRulesView {
  tools: ToolRuleRow[]
  servers: (ToolRuleRow & { server: string })[]
  /** Rules written by hand that no row stands for (a glob, an argument): shown as they are. */
  other: ToolRuleRow[]
  /** The entry the core cannot read. One such entry blocks EVERY tool there, whatever the
   *  other rules say (`ToolPolicyUnavailable`). */
  unusable?: string
}

/** No row: asking whether it may ask makes no sense, and our plugin always refuses the browser's
 * password vault (HX24), so «allow» there would be a promise we do not keep. */
const NO_ROW = new Set(['clarify', 'browser_vault'])

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isVerb = (value: unknown): value is ToolRuleVerb =>
  TOOL_RULE_VERBS.some((verb) => verb === value)

const TARGETED = /^[^()=]*[^()=\s][^()=]*\([A-Za-z_]\w*=.*\)$/

/** The first entry the core would refuse to read (`_policy_rules`, `_parse_rule`). */
function unusableEntry(config: Record<string, unknown>): string | undefined {
  const approvals = config.approvals ?? {}
  if (!isRecord(approvals)) return 'approvals'
  const tools = approvals.tools ?? {}
  if (!isRecord(tools)) return 'approvals.tools'
  const bad = Object.entries(tools).find(([key, value]) => {
    const rule = key.trim()
    const named = rule !== '' && (!/[()]/.test(rule) || TARGETED.test(rule))
    return !named || !isVerb(typeof value === 'string' ? value.trim().toLowerCase() : value)
  })
  return bad && `approvals.tools: ${bad[0]}`
}

/** `approvals.tools` as rules; a verb the core would refuse reads as «deny», which is what it does. */
export function configuredRules(config: Record<string, unknown>): Record<string, ToolRuleVerb> {
  const approvals = isRecord(config.approvals) ? config.approvals : {}
  const tools = isRecord(approvals.tools) ? approvals.tools : {}

  return Object.fromEntries(
    Object.entries(tools).map(([rule, value]) => {
      const verb = typeof value === 'string' ? value.trim().toLowerCase() : value

      return [rule, isVerb(verb) ? verb : 'deny']
    })
  )
}

/** The rule that covers every tool of one connected server (the core's `mcp_prefixed_tool_name`). */
export const serverRule = (server: string): string =>
  `mcp__${server.replace(/[^A-Za-z0-9_]/g, '_')}__*`

/** `fnmatch` without the bracket classes: enough to say which rows a hand-written glob covers. */
function globCovers(glob: string, name: string): boolean {
  if (/[[\]()]/.test(glob)) {
    return false
  }

  const pattern = glob
    .trim()
    .toLowerCase()
    .replace(/[.+^${}|\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.')

  return new RegExp(`^${pattern}$`).test(name.toLowerCase())
}

function rowOf(rule: string, rules: Record<string, ToolRuleVerb>): ToolRuleRow {
  const verb = Object.hasOwn(rules, rule) ? rules[rule] : 'allow'

  const overruledBy = Object.entries(rules)
    .filter(
      ([other, stricter]) =>
        other !== rule && STRICTNESS[stricter] > STRICTNESS[verb] && globCovers(other, rule)
    )
    .map(([other, stricter]) => ({ rule: other, verb: stricter }))
    .sort((a, b) => STRICTNESS[b.verb] - STRICTNESS[a.verb])[0]

  return overruledBy ? { rule, verb, overruledBy } : { rule, verb }
}

export function toolRulesView(
  config: Record<string, unknown>,
  toolNames: readonly string[]
): ToolRulesView {
  const rules = configuredRules(config)
  const unusable = unusableEntry(config)
  const tools = [...new Set(toolNames)]
    .filter((name) => !NO_ROW.has(name))
    .map((name) => rowOf(name, rules))

  const servers = Object.keys(isRecord(config.mcp_servers) ? config.mcp_servers : {})
    .sort((a, b) => a.localeCompare(b))
    .map((server) => ({ ...rowOf(serverRule(server), rules), server }))

  const shown = new Set([...tools, ...servers].map((row) => row.rule))

  return {
    ...(unusable ? { unusable } : {}),
    tools,
    servers,
    other: Object.keys(rules)
      .filter((rule) => !shown.has(rule))
      .map((rule) => rowOf(rule, rules))
  }
}

/** The config with one rule set. «Allow» is written, not removed: the settings route of the core
 *  merges and cannot drop an entry, and to the core «allow» and no rule are the same. */
export function withToolRule<T extends Record<string, unknown>>(
  config: T,
  rule: string,
  verb: ToolRuleVerb
): T {
  const approvals = isRecord(config.approvals) ? config.approvals : {}
  const tools = isRecord(approvals.tools) ? approvals.tools : {}

  return { ...config, approvals: { ...approvals, tools: { ...tools, [rule]: verb } } }
}
