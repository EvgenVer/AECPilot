"""Files as the agent really leaves them in a project (T137, T138): written by openpyxl,
python-docx and pillow. Usage: make_agent_files.py <project folder> <folder outside it>."""

import sys
from pathlib import Path

from docx import Document
from openpyxl import Workbook
from openpyxl.chart import BarChart, Reference
from openpyxl.comments import Comment
from openpyxl.worksheet.table import Table
from PIL import Image, ImageDraw

project, outside = Path(sys.argv[1]), Path(sys.argv[2])
work = project / "workspace"
work.mkdir(parents=True, exist_ok=True)
outside.mkdir(parents=True, exist_ok=True)


def picture(path: Path, color: str) -> None:
    image = Image.new("RGB", (480, 300), color)
    ImageDraw.Draw(image).rectangle((60, 60, 420, 240), outline="white", width=8)
    image.save(path)


book = Workbook()
sheet = book.active
sheet.title = "График РД"
for row in (["Раздел", "Лист", "Дней"], ["КР", "Планы", 5], ["КЖ", "Разрезы", 8]):
    sheet.append(row)
sheet.add_table(Table(displayName="Plan", ref="A1:C3"))
chart = BarChart()
chart.add_data(Reference(sheet, min_col=3, min_row=1, max_row=3), titles_from_data=True)
sheet.add_chart(chart, "E2")
sheet["B2"].comment = Comment("Проверить срок", "AECPilot")
book.save(work / "График РД — по сроку первичной выдачи.xlsx")

note = Document()
note.add_heading("Пояснительная записка", 1)
note.add_paragraph("Нагрузка на плиту — 4 кПа.")
note.save(work / "Записка КР.docx")

(work / "Итоги проверки.md").write_text("# Итоги проверки\n\nЗамечаний нет.\n", encoding="utf8")

picture(work / "arbat-verified-main.png", "#2f6f4f")
picture(work / "Схема узла — вид А.png", "#3a5a8c")
picture(work / "relative.png", "#8c3a3a")
Image.new("RGB", (595, 842), "white").save(work / "Лист 1.pdf")
picture(outside / "foreign.png", "#000000")
(outside / "foreign.md").write_text("# Чужое\n", encoding="utf8")
