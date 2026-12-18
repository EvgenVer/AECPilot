// Разбор XLSX для просмотрщика (задача 4.3).
//
// Здесь, в главном процессе, а не в окне: exceljs — библиотека Node, и в
// браузерной сборке она тянет за собой полифилы потоков и архиватора. Окну
// достаётся готовая таблица строк, а не файл и разборщик к нему.
//
// Только чтение. Запись exceljs умеет, но источники read-only по SPEC UR2/AC6,
// а редактора ячейки у нас нет — см. docs/plan-details.md §зависимости.

import { readFile, stat } from 'node:fs/promises'

import type { SheetData, SheetReadResult } from '../shared/ipc'
import { mainT } from './i18n'
import { MAX_SHEET_FILE_BYTES, sheetTooBig } from './sheet-limits-pure'

/** Потолок на лист. Ведомость на сто тысяч строк существует, но переслать её в
 *  окно одним куском значит подвесить и мост, и отрисовку; а показать первые
 *  двадцать тысяч и честно сказать, что это не всё, — рабочий ответ. */
const MAX_ROWS = 20_000

/** Потолок на столбцы: у листа бывает «хвост» из тысяч пустых колонок, которые
 *  Excel помнит, а человеку они не нужны. */
const MAX_COLUMNS = 200

/** Sheet parts the viewer never shows. Skipping them is what opens the agent's books
 *  (T137): openpyxl names the parts by absolute paths (`/xl/tables/table1.xml`), exceljs
 *  4.4.0 looks them up by relative ones and throws. It also spares a sheet with a rule on
 *  a million empty cells, which exceljs unrolls cell by cell. */
const IGNORED_NODES = [
  'tableParts',
  'drawing',
  'picture',
  'dataValidations',
  'conditionalFormatting',
  'extLst'
]

/** The part of exceljs's parsed package `withoutUnreadParts` touches. */
interface ParsedPackage {
  drawings?: Record<string, unknown>
  worksheetRels?: ({ Type?: string }[] | undefined)[]
}

/** Comments have no node to ignore: exceljs reaches them through the sheet's relationships,
 *  so only the hyperlinks stay there. `reconcile` is not in exceljs's types; its version is
 *  pinned, and `sheet-read-agent-books.test.ts` fails if it moves. */
function withoutUnreadParts(xlsx: import('exceljs').Xlsx): void {
  const inner = xlsx as unknown as {
    reconcile: (model: ParsedPackage, options: unknown) => void
  }
  const reconcile = inner.reconcile.bind(xlsx)
  inner.reconcile = (model, options) => {
    model.drawings = {}
    model.worksheetRels = model.worksheetRels?.map((rels) =>
      rels?.filter((rel) => rel.Type?.endsWith('/hyperlink'))
    )
    reconcile(model, options)
  }
}

/** Значение ячейки как строка. exceljs отдаёт разнородное: число, дату,
 *  объект формулы с кешем, объект форматированного текста. Показываем то, что
 *  человек увидел бы в Excel, а не внутреннее представление. */
function cellText(value: unknown, formula?: string): string {
  if (value === null || value === undefined) return ''
  if (value instanceof Date) {
    // Дата без времени — обычный случай в ведомостях; время показывается,
    // только если оно там есть.
    const iso = value.toISOString()
    return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso.replace('T', ' ').slice(0, 19)
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>
    // Формула: показываем посчитанное значение, а не саму формулу — сверяют
    // цитату, а не пересчитывают книгу. A book the agent wrote and Excel never saved has
    // no counted values: there the formula itself is shown, not an empty cell (T137).
    if ('formula' in record || 'sharedFormula' in record) {
      return record.result === undefined || record.result === null
        ? `=${String(record.formula ?? formula ?? '')}`
        : cellText(record.result)
    }
    if ('richText' in record && Array.isArray(record.richText)) {
      return record.richText.map((part) => String((part as { text?: string }).text ?? '')).join('')
    }
    if ('text' in record) return cellText(record.text)
    if ('error' in record) return String(record.error)
    if ('hyperlink' in record) return String(record.hyperlink)
    return ''
  }
  return String(value)
}

export async function readSheets(absPath: string): Promise<SheetReadResult> {
  // Full review 2026-12-02 (L10): sizes are checked before exceljs, so the file is read here.
  let bytes: Buffer
  try {
    if ((await stat(absPath)).size > MAX_SHEET_FILE_BYTES) return tooBig('file')
    bytes = await readFile(absPath)
  } catch (cause: unknown) {
    return { error: cause instanceof Error ? cause.message : String(cause), ok: false }
  }
  return readSheetsFromBuffer(bytes)
}

function tooBig(reason: 'file' | 'unpacked'): SheetReadResult {
  return {
    error: mainT(reason === 'file' ? 'sheet.fileTooBig' : 'sheet.unpackedTooBig'),
    ok: false
  }
}

/** Та же книга, но из байтов: при удалённом ядре файл приходит по сети, и
 * класть его во временный ради разбора значило бы оставлять у себя копию
 * чужого документа (задача 3.13b). */
export async function readSheetsFromBuffer(bytes: Buffer): Promise<SheetReadResult> {
  const refusal = await sheetTooBig(bytes)
  if (refusal) return tooBig(refusal)
  // Приведение из-за собственных типов exceljs: их `Buffer` объявлен старой
  // формой, без параметра. Значение то же самое.
  return readWorkbook((workbook) =>
    workbook.xlsx.load(bytes as unknown as ArrayBuffer, { ignoreNodes: IGNORED_NODES })
  )
}

async function readWorkbook(
  load: (workbook: import('exceljs').Workbook) => Promise<unknown>
): Promise<SheetReadResult> {
  const ExcelJS = await import('exceljs')
  const workbook = new ExcelJS.default.Workbook()
  withoutUnreadParts(workbook.xlsx)

  try {
    await load(workbook)
  } catch (cause: unknown) {
    return { error: cause instanceof Error ? cause.message : String(cause), ok: false }
  }

  const sheets: SheetData[] = []

  workbook.eachSheet((worksheet) => {
    const rows: string[][] = []
    let truncated = false

    // `rowCount` у exceljs — последняя непустая строка; дыры внутри диапазона
    // приезжают пустыми, и это правильно: номер строки в ведомости значим, и
    // сжимать пропуски значило бы сдвинуть все номера.
    const rowLimit = Math.min(worksheet.rowCount, MAX_ROWS)
    if (worksheet.rowCount > MAX_ROWS) truncated = true

    for (let number = 1; number <= rowLimit; number += 1) {
      const row = worksheet.getRow(number)
      const width = Math.min(row.cellCount, MAX_COLUMNS)
      const cells: string[] = []
      for (let column = 1; column <= width; column += 1) {
        const cell = row.getCell(column)
        // Объединённая ячейка отдаёт значение хозяина из каждой своей клетки —
        // в простой сетке заголовок «Наименование» повторился бы трижды подряд
        // и выглядел бы как ошибка. Значение остаётся только в левой верхней.
        const slave = cell.isMerged && cell.master.address !== cell.address
        cells.push(slave ? '' : cellText(cell.value, cell.formula))
      }
      rows.push(cells)
    }

    sheets.push({
      name: worksheet.name,
      rows,
      totalRows: worksheet.rowCount,
      truncated
    })
  })

  if (sheets.length === 0) return { error: mainT('sheet.noSheets'), ok: false }
  return { ok: true, sheets }
}
