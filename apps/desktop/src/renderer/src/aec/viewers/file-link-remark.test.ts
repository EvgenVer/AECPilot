import { describe, expect, it } from 'vitest'

import { documentTargetFromHref } from './document-link-pure'
import { projectImageFromHref, remarkProjectFiles, type MdNode } from './file-link-remark'

/** Runs the plugin on one paragraph. */
function run(...children: MdNode[]): MdNode[] {
  const tree: MdNode = { type: 'root', children: [{ type: 'paragraph', children }] }
  remarkProjectFiles()(tree)
  return tree.children![0].children!
}
const text = (value: string): MdNode => ({ type: 'text', value })
const linkTo = (url: string): MdNode => ({ type: 'link', url, children: [text('файл')] })

describe('remarkProjectFiles (T138)', () => {
  it('a relative link to a document reaches the document window', () => {
    const [node] = run(
      linkTo('workspace/%D0%93%D1%80%D0%B0%D1%84%D0%B8%D0%BA%20%E2%80%94%201.xlsx')
    )
    expect(documentTargetFromHref(node.url)).toBe('workspace/График — 1.xlsx')
  })

  it('a link with plain spaces, which markdown leaves as text, becomes a link', () => {
    const nodes = run(text('Готово: [График](workspace/График РД — по сроку (v2).xlsx), смотрите.'))
    expect(nodes.map((node) => node.type)).toEqual(['text', 'link', 'text'])
    expect(documentTargetFromHref(nodes[1].url)).toBe('workspace/График РД — по сроку (v2).xlsx')
    expect(nodes[1].children).toEqual([text('График')])
    expect(nodes[2].value).toBe(', смотрите.')
  })

  it('an absolute Windows path with spaces becomes a link too', () => {
    const [node] = run(text('[План](D:\\Мой проект\\Лист 1.pdf)'))
    expect(documentTargetFromHref(node.url)).toBe('D:\\Мой проект\\Лист 1.pdf')
  })

  it('images, embedded or linked, are shown in place', () => {
    const [embedded] = run({ type: 'image', alt: 'Узел', url: 'workspace/a.png' })
    expect(projectImageFromHref(embedded.url)).toBe('workspace/a.png')
    const [linked] = run(linkTo('workspace/a%20b.png'))
    expect(projectImageFromHref(linked.url)).toBe('workspace/a b.png')
    const [raw] = run(text('![](workspace/Схема узла.png)'))
    expect(projectImageFromHref(raw.url)).toBe('workspace/Схема узла.png')
    expect(raw.children).toEqual([text('Схема узла.png')])
  })

  it('addresses, anchors and prose stay as they are', () => {
    for (const url of ['https://a.b/c.pdf', 'mailto:a@b.c', '#media:x.pdf', '//h/s.png', 'docs']) {
      expect(run(linkTo(url))[0].url).toBe(url)
    }
    const prose = 'массив [1](см. п. 3) и [x](y z)'
    expect(run(text(prose))).toEqual([text(prose)])
    expect(run({ type: 'image', url: 'https://a.b/c.png' })[0].type).toBe('image')
  })

  it('an undecodable name is taken as written', () => {
    expect(documentTargetFromHref(run(linkTo('workspace/100%.xlsx'))[0].url)).toBe(
      'workspace/100%.xlsx'
    )
  })
})

describe('remarkProjectFiles: a MEDIA path cut at a space (owner remark 2026-12-21)', () => {
  const cut = (path: string): MdNode => ({
    type: 'link',
    url: `#media:${encodeURIComponent(path)}`,
    children: [text(`File: ${path.split('/').pop()}`)]
  })

  it('takes the rest of the line back into the path', () => {
    const nodes = run(cut('D:/Проекты/ЖК'), text(' Север/Расчёты КЖ/рамка торца.dwg'))
    expect(nodes).toHaveLength(1)
    expect(decodeURIComponent(nodes[0].url!.slice('#media:'.length))).toBe(
      'D:/Проекты/ЖК Север/Расчёты КЖ/рамка торца.dwg'
    )
    expect(nodes[0].children).toEqual([text('File: рамка торца.dwg')])
  })

  it('keeps the words after the file in the text', () => {
    const nodes = run(text('Схема '), cut('D:/a/Расчёты'), text(' КЖ/рамка.dxf — проверьте.'))
    expect(nodes.map((node) => node.type)).toEqual(['text', 'link', 'text'])
    expect(decodeURIComponent(nodes[1].url!.slice('#media:'.length))).toBe(
      'D:/a/Расчёты КЖ/рамка.dxf'
    )
    expect(nodes[2].value).toBe(' — проверьте.')
  })

  it('mends a folder with a dot in its name', () => {
    const nodes = run(cut('D:/Объекты/ул.Ленина'), text(' 5/Узлы/рамка.dwg'))
    expect(decodeURIComponent(nodes[0].url!.slice('#media:'.length))).toBe(
      'D:/Объекты/ул.Ленина 5/Узлы/рамка.dwg'
    )
  })

  it('leaves a whole path and a link followed by prose alone', () => {
    const whole = run(cut('D:/a/рамка.dwg'), text(' и лист 2.pdf'))
    expect(decodeURIComponent(whole[0].url!.slice('#media:'.length))).toBe('D:/a/рамка.dwg')
    expect(whole[1].value).toBe(' и лист 2.pdf')
    const prose = run(cut('D:/a/Расчёты'), text(' готовы'))
    expect(decodeURIComponent(prose[0].url!.slice('#media:'.length))).toBe('D:/a/Расчёты')
  })
})
