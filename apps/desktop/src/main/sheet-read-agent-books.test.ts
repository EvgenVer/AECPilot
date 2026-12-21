// T137: books as the agent really writes them — by openpyxl, in the project's `.venv`.
// openpyxl names the parts inside a book by absolute paths (`/xl/tables/table1.xml`), and
// exceljs 4.4.0 finds only relative ones: a table, a chart or a comment made the whole
// document unreadable («Cannot read properties of undefined (reading 'name')»).

import { execFileSync } from 'node:child_process'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { readSheets } from './sheet-read'

const PYTHON = path.resolve(__dirname, '../../../../.venv/Scripts/python.exe')

const MAKE_BOOKS = `
import sys
from pathlib import Path
from openpyxl import Workbook
from openpyxl.chart import BarChart, Reference
from openpyxl.comments import Comment
from openpyxl.drawing.image import Image
from openpyxl.formatting.rule import CellIsRule
from openpyxl.styles import PatternFill
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.worksheet.table import Table
from PIL import Image as Picture

out = Path(sys.argv[1])
Picture.new('RGB', (8, 8), 'red').save(out / 'dot.png')

def table(ws):
    ws.add_table(Table(displayName='Plan', ref='A1:C3'))
def chart(ws):
    c = BarChart()
    c.add_data(Reference(ws, min_col=3, min_row=1, max_row=3), titles_from_data=True)
    ws.add_chart(c, 'E2')
def comment(ws):
    ws['B2'].comment = Comment('Проверить срок', 'AECPilot')
def image(ws):
    ws.add_image(Image(str(out / 'dot.png')), 'E2')
def link(ws):
    ws['B2'].hyperlink = 'https://example.com/a'
def rules(ws):
    dv = DataValidation(type='list', formula1='"да,нет"')
    ws.add_data_validation(dv)
    dv.add('D2:D1048576')
    ws.conditional_formatting.add('C2:C3', CellIsRule(operator='lessThan', formula=['5'], fill=PatternFill(bgColor='FF0000')))
    ws.freeze_panes = 'A2'
    ws.auto_filter.ref = 'A1:C3'

def book(name, *parts):
    wb = Workbook()
    ws = wb.active
    ws.title = 'График'
    for row in (['Раздел', 'Лист', 'Дней'], ['КР', 'План', 5], ['КЖ', 'Разрез', 8]):
        ws.append(row)
    for part in parts:
        part(ws)
    wb.create_sheet('Итог').append(['Всего', '=SUM(График!C2:C3)'])
    wb.save(out / (name + '.xlsx'))

book('plain')
for part in (table, chart, comment, image, link, rules):
    book(part.__name__, part)
book('all', table, chart, comment, image, link, rules)
`

let dir: string

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aecpilot-agent-books-'))
  execFileSync(PYTHON, ['-X', 'utf8', '-c', MAKE_BOOKS, dir])
}, 60_000)

afterAll(() => {
  fs.rmSync(dir, { force: true, recursive: true })
})

describe("a book written by the agent's openpyxl", () => {
  it.each(['plain', 'table', 'chart', 'comment', 'image', 'link', 'rules', 'all'])(
    'opens with its data in place: %s',
    async (name) => {
      const result = await readSheets(path.join(dir, `${name}.xlsx`))

      if (!result.ok) throw new Error(result.error)
      expect(result.sheets.map((sheet) => sheet.name)).toEqual(['График', 'Итог'])
      expect(result.sheets[0].rows.map((row) => row.slice(0, 3))).toEqual([
        ['Раздел', 'Лист', 'Дней'],
        ['КР', 'План', '5'],
        ['КЖ', 'Разрез', '8']
      ])
    },
    // The first book loads exceljs itself: seconds alone, more under a full parallel run.
    60_000
  )

  it('shows the formula when the book holds no counted value for it', async () => {
    // openpyxl writes formulas without results; only Excel counts them. An empty cell
    // would read as «nothing here».
    const result = await readSheets(path.join(dir, 'plain.xlsx'))

    if (!result.ok) throw new Error(result.error)
    expect(result.sheets[1].rows[0]).toEqual(['Всего', '=SUM(График!C2:C3)'])
  })
})
