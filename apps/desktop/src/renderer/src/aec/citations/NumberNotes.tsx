// Строка под ответом: «Не найдены в источниках: 30 мм (в документе — 25 мм)»
// (задача T96, SPEC UR65). Каждое число — кнопка: щелчок открывает место, где
// лежит число из документа, или ближайшую к числу ссылку.

import { openDocument } from '../viewers/viewer-store'
import { useAecT } from '../../shared/i18n'

import { noteLabel, type NumberNote } from './number-check-pure'

export function NumberNotes({ notes }: { notes: readonly NumberNote[] }): React.JSX.Element {
  const t = useAecT()
  return (
    <div
      className="flex flex-wrap items-baseline gap-1 px-(--message-text-indent) pt-1 text-xs text-amber-600 dark:text-amber-400"
      data-testid="aec-number-notes"
      title={t('citations.numbersHint')}
    >
      <span className="codicon codicon-warning self-center" aria-hidden />
      <span>{t('citations.numbersNotFound')}</span>
      {notes.map((note, index) => {
        const label = noteLabel(note, t('citations.numbersInDocument'))
        const citation = note.citation
        return (
          <span key={`${note.text}-${index}`}>
            {citation ? (
              <button
                className="rounded px-0.5 underline decoration-dotted underline-offset-2 hover:bg-amber-500/10"
                onClick={() =>
                  openDocument({
                    locator: citation.locator,
                    relPath: citation.relPath,
                    sourceId: citation.sourceId
                  })
                }
                type="button"
              >
                {label}
              </button>
            ) : (
              label
            )}
            {index < notes.length - 1 ? ',' : ''}
          </span>
        )
      })}
    </div>
  )
}
