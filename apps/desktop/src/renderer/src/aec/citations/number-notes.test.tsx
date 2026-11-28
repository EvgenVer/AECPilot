// Пометка о числах под ответом (задача T96, SPEC UR65): где встаёт и что
// открывает щелчок.

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { AecI18nProvider } from '../../shared/i18n'
import { $openDocument, closeAllDocuments } from '../viewers/viewer-store'

import { NumberNotesHost, placeNotes } from './NumberNotesHost'
import { checkNumbers } from './number-check-pure'
import { $numberNotes, forgetNumberNotes, rememberNumberNotes } from './number-notes'

const ANSWER = 'Защитный слой 30 мм [src: proj/КЖ-1.pdf#p12].'

function message(text: string): HTMLElement {
  const root = document.createElement('div')
  root.setAttribute('data-slot', 'aui_assistant-message-root')
  const content = document.createElement('div')
  content.setAttribute('data-slot', 'aui_assistant-message-content')
  content.textContent = text
  root.append(content)
  document.body.append(root)
  return root
}

describe('number notes under an answer', () => {
  beforeEach(() => {
    closeAllDocuments()
    forgetNumberNotes()
  })

  afterEach(() => {
    cleanup()
    document.body.innerHTML = ''
  })

  it('places the note after the text of the answer it belongs to', () => {
    const other = message('Другой ответ без чисел.')
    const mine = message('Защитный слой 30 мм КЖ-1.pdf с. 12.')
    rememberNumberNotes(ANSWER, checkNumbers(ANSWER, [{ index: 0, text: 'слой 25 мм' }]))

    const places = placeNotes($numberNotes.get())
    const [host] = [...places.values()]
    expect(host.parentElement).toBe(mine)
    expect(host.previousElementSibling?.getAttribute('data-slot')).toBe(
      'aui_assistant-message-content'
    )
    expect(other.children).toHaveLength(1)
    // Повторный поиск берёт тот же узел, а не ставит второй.
    expect([...placeNotes($numberNotes.get()).values()][0]).toBe(host)
  })

  it('shows the note and opens the cited place on click', async () => {
    message('Защитный слой 30 мм КЖ-1.pdf с. 12.')
    render(
      <AecI18nProvider>
        <NumberNotesHost />
      </AecI18nProvider>
    )
    await act(async () => {
      rememberNumberNotes(ANSWER, checkNumbers(ANSWER, [{ index: 0, text: 'слой 25 мм' }]))
    })

    const note = await screen.findByTestId('aec-number-notes')
    expect(note.textContent).toContain('Не найдены в источниках:')
    fireEvent.click(screen.getByRole('button', { name: '30 мм (в документе — 25 мм)' }))
    expect($openDocument.get()?.relPath).toBe('КЖ-1.pdf')
  })

  it('stays away from an answer of another session', async () => {
    message('Совсем другой ответ.')
    render(
      <AecI18nProvider>
        <NumberNotesHost />
      </AecI18nProvider>
    )
    await act(async () => {
      rememberNumberNotes(ANSWER, checkNumbers(ANSWER, [{ index: 0, text: 'слой 25 мм' }]))
    })
    expect(screen.queryByTestId('aec-number-notes')).toBeNull()
  })
})
