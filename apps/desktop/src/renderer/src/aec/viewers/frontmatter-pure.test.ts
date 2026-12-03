import { describe, expect, it } from 'vitest'

import { splitFrontmatter } from './frontmatter-pure'

describe('splitFrontmatter (full review H6)', () => {
  it('cuts the YAML header off and gives it back verbatim', () => {
    const header =
      '---\ntitle: Кабельный журнал\ntags: [kr, cable]\nsources:\n  - src-1/КЖ.pdf\n---\n\n'
    const body = '# Кабельный журнал\n\nтекст'
    expect(splitFrontmatter(header + body)).toEqual({ header, body })
    expect(splitFrontmatter(header + body).header + body).toBe(header + body)
  })

  it('keeps Windows line ends and the YAML document end', () => {
    const header = '---\r\ntype: concept\r\n...\r\n'
    expect(splitFrontmatter(`${header}текст`)).toEqual({ header, body: 'текст' })
  })

  it('a file that is only a header has an empty body', () => {
    expect(splitFrontmatter('---\na: 1\n---')).toEqual({ header: '---\na: 1\n---', body: '' })
  })

  // Review of the H6 fix: an empty header went to the editor and came back as two rules.
  it('an empty header is a header too', () => {
    expect(splitFrontmatter('---\n---\n# Т\n')).toEqual({ header: '---\n---\n', body: '# Т\n' })
  })

  it('a rule further down the page is not a header', () => {
    const text = '# Заголовок\n\n---\n\nтекст\n---\n'
    expect(splitFrontmatter(text)).toEqual({ header: '', body: text })
  })

  it('an unclosed header is left to the editor as text', () => {
    const text = '---\ntitle: без конца\n\nтекст'
    expect(splitFrontmatter(text)).toEqual({ header: '', body: text })
  })
})
