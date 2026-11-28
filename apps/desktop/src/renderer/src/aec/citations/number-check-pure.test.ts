// Сверка чисел ответа с процитированными местами (задача T96, SPEC UR65).

import { describe, expect, it } from 'vitest'

import { checkNumbers, extractNumbers, noteLabel } from './number-check-pure'

const CITE = '[src: proj/КЖ-1.pdf#p12]'
const CITE2 = '[src: proj/АР-3.pdf#p4]'

describe('extractNumbers', () => {
  it('finds numbers with units and writes the unit one way', () => {
    const found = extractNumbers('Слой 30 мм, площадь 12,5 м2 и 40 м², нагрузка 1 200 кг.')
    expect(found.map((number) => [number.value, number.unit])).toEqual([
      [30, 'мм'],
      [12.5, 'м²'],
      [40, 'м²'],
      [1200, 'кг']
    ])
    expect(found[0].raw).toBe('30 мм')
  })

  it('splits a range into two numbers', () => {
    expect(extractNumbers('толщина 20–30 мм').map((number) => number.value)).toEqual([20, 30])
  })

  it('reads a longer unit before a shorter one', () => {
    expect(extractNumbers('момент 15 кН·м').map((number) => number.unit)).toEqual(['кН·м'])
    expect(extractNumbers('шаг 200мм').map((number) => number.unit)).toEqual(['мм'])
  })

  it('ignores a number without a unit and a class name', () => {
    expect(extractNumbers('бетон B25, пункт 5.3, 12 штук')).toEqual([])
  })

  it('does not take a word for a unit', () => {
    expect(extractNumbers('5 мест, 3 марки, 12 с учётом, в 3 ч дня')).toEqual([])
  })
})

describe('checkNumbers', () => {
  it('marks a number the document does not have and names the nearest one', () => {
    const answer = `Защитный слой 30 мм ${CITE}.`
    const notes = checkNumbers(answer, [{ index: 0, text: 'Защитный слой бетона 25 мм.' }])
    expect(notes).toHaveLength(1)
    expect(noteLabel(notes[0], 'в документе')).toBe('30 мм (в документе — 25 мм)')
    expect(notes[0].citation?.relPath).toBe('КЖ-1.pdf')
  })

  it('passes a number the document has, also in another unit', () => {
    const sources = [{ index: 0, text: 'Защитный слой 3 см, пролёт 6 м.' }]
    expect(checkNumbers(`Слой 30 мм, пролёт 6000 мм ${CITE}.`, sources)).toEqual([])
  })

  it('marks a number the agent computed: it is not in the sources', () => {
    const answer = `Пролёт 6 м ${CITE}, шаг 1,5 м — значит, 4 шага по 1,5 м дают 6 м, а площадь 36 м².`
    const notes = checkNumbers(answer, [{ index: 0, text: 'Пролёт 6 м, шаг колонн 1,5 м.' }])
    expect(notes.map((note) => note.text)).toEqual(['36 м²'])
    expect(notes[0].documentText).toBeUndefined()
  })

  it('does not check the numbers inside a citation', () => {
    const answer = `Лист 30 мм [src: proj/Узлы 30 мм.pdf#p1].`
    expect(checkNumbers(answer, [{ index: 0, text: 'толщина 30 мм' }])).toEqual([])
  })

  it('says nothing about an answer without citations', () => {
    expect(checkNumbers('Слой 30 мм.', [])).toEqual([])
  })

  it('marks one number once and opens the place of the document number', () => {
    const answer = `${CITE} Слой 30 мм. ${CITE2} Ещё раз: 30 мм.`
    const notes = checkNumbers(answer, [
      { index: 0, text: 'нагрузка 5 кН' },
      { index: 1, text: 'слой 25 мм' }
    ])
    expect(notes).toHaveLength(1)
    expect(notes[0].documentText).toBe('25 мм')
    expect(notes[0].citation?.relPath).toBe('АР-3.pdf')
  })
})
