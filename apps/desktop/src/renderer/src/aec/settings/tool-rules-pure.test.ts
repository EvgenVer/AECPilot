import { describe, expect, it } from 'vitest'

import { serverRule, toolRulesView, withToolRule } from './tool-rules-pure'

describe('per-tool rules', () => {
  it('shows a tool without a rule as allowed and a set one as it is', () => {
    const view = toolRulesView({ approvals: { tools: { terminal: 'ask' } } }, [
      'terminal',
      'read_file',
      'clarify'
    ])

    expect(view.tools).toEqual([
      { rule: 'terminal', verb: 'ask' },
      { rule: 'read_file', verb: 'allow' }
    ])
  })

  it('says when a wider, stricter rule decides instead', () => {
    const { tools } = toolRulesView(
      { approvals: { tools: { '*_file': 'ask', '*': 'deny', write_file: 'allow' } } },
      ['write_file']
    )

    expect(tools[0].overruledBy).toEqual({ rule: '*', verb: 'deny' })
  })

  it('covers a connected server by one rule, spelled as the core spells it', () => {
    expect(serverRule('aec-rag')).toBe('mcp__aec_rag__*')

    const view = toolRulesView(
      { mcp_servers: { 'aec-rag': {} }, approvals: { tools: { 'mcp__aec_rag__*': 'deny' } } },
      []
    )

    expect(view.servers).toEqual([{ rule: 'mcp__aec_rag__*', verb: 'deny', server: 'aec-rag' }])
    expect(view.other).toEqual([])
  })

  it('keeps hand-written rules visible, and reads an unknown verb as the core does', () => {
    const { other } = toolRulesView(
      { approvals: { tools: { 'terminal(command=rm *)': 'никогда' } } },
      ['terminal']
    )

    expect(other).toEqual([{ rule: 'terminal(command=rm *)', verb: 'deny' }])
  })

  it('sets one rule and leaves the rest of the settings alone', () => {
    const config = { approvals: { mode: 'smart', tools: { terminal: 'ask' } }, model: 'm' }

    expect(withToolRule(config, 'patch', 'deny')).toEqual({
      approvals: { mode: 'smart', tools: { terminal: 'ask', patch: 'deny' } },
      model: 'm'
    })
    expect(config.approvals.tools).toEqual({ terminal: 'ask' })
  })
})
