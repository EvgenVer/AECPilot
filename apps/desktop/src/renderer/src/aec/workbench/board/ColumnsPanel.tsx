// The board's columns (task T101, UR59): add, rename, colour, order, hide, and whether
// a card in it counts as done. Saved to `tasks/board.yaml` by the main process.

import { useState } from 'react'

import { Button } from '../../../donor/components/ui/button'
import { Input } from '../../../donor/components/ui/input'
import type { Board } from '../../../../../shared/workbench'
import type { WorkbenchT } from '../i18n'

import { addColumn, moveColumn, updateColumn } from './board-pure'

export function ColumnsPanel({
  board,
  t,
  onClose
}: {
  board: Board
  t: WorkbenchT
  onClose: () => void
}): React.JSX.Element {
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)

  const save = async (next: Board): Promise<void> => {
    const reply = await window.aecpilot.tasksSetBoard(next)
    setError(reply.ok ? null : reply.error)
  }

  return (
    <aside
      className="border-border bg-background flex w-80 shrink-0 flex-col gap-2 overflow-y-auto border-l p-3"
      data-testid="columns-panel"
    >
      <div className="flex items-center">
        <h2 className="text-sm font-semibold">{t('columns')}</h2>
        <Button size="sm" variant="ghost" className="ml-auto" onClick={onClose}>
          ✕
        </Button>
      </div>
      {error ? (
        <p className="text-destructive text-xs" role="alert">
          {error}
        </p>
      ) : null}
      {board.columns.map((column, index) => (
        <div
          key={column.id}
          className="border-border flex flex-col gap-1.5 rounded-md border p-2 text-xs"
          data-testid={`column-settings-${column.id}`}
        >
          <div className="flex items-center gap-1.5">
            <input
              type="color"
              aria-label="color"
              value={column.color}
              className="h-7 w-8 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0"
              onChange={(event) =>
                void save(updateColumn(board, column.id, { color: event.target.value }))
              }
            />
            <Input
              key={`${column.id}-${column.label}`}
              aria-label={t('columnName')}
              defaultValue={column.label}
              onBlur={(event) => {
                if (event.target.value !== column.label)
                  void save(updateColumn(board, column.id, { label: event.target.value }))
              }}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="ghost"
              disabled={index === 0}
              title={t('moveLeft')}
              onClick={() => void save(moveColumn(board, column.id, -1))}
            >
              ←
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={index === board.columns.length - 1}
              title={t('moveRight')}
              onClick={() => void save(moveColumn(board, column.id, 1))}
            >
              →
            </Button>
            <label className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={column.complete}
                onChange={(event) =>
                  void save(updateColumn(board, column.id, { complete: event.target.checked }))
                }
              />
              {t('doneColumn')}
            </label>
            <Button
              size="sm"
              variant="outline"
              className="ml-auto"
              onClick={() => void save(updateColumn(board, column.id, { hidden: !column.hidden }))}
            >
              {column.hidden ? t('show') : t('hide')}
            </Button>
          </div>
        </div>
      ))}
      <form
        className="flex gap-1.5"
        onSubmit={(event) => {
          event.preventDefault()
          const next = addColumn(board, name)
          if (next !== board) void save(next)
          setName('')
        }}
      >
        <Input
          placeholder={t('columnName')}
          value={name}
          data-testid="column-new-name"
          onChange={(event) => setName(event.target.value)}
        />
        <Button size="sm" type="submit">
          {t('addColumn')}
        </Button>
      </form>
    </aside>
  )
}
