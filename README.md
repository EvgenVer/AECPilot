<p align="center">
  <img src="apps/desktop/build/icon.svg" width="96" height="96" alt="AECPilot">
</p>

<h1 align="center">AECPilot</h1>

<p align="center">
  Рабочее место инженера-проектировщика с агентом, который отвечает по документам проекта
  со ссылкой на файл и страницу.<br>
  <a href="https://github.com/EvgenVer/AECPilot/releases/latest"><b>Скачать для Windows</b></a> ·
  <a href="docs/quickstart.ru.md">Быстрый старт</a> ·
  <a href="#english">English</a>
</p>

---

Исходные данные проекта — задания смежников, ТУ, письма заказчика — лежат в сетевых папках
сотнями PDF, Word и Excel. Чтобы ответить на вопрос «какая мощность в последнем задании
ЭОМ?», их приходится открывать по одному. AECPilot подключает эти папки к проекту, строит по
ним индекс, и агент отвечает за секунды: со ссылкой на файл и страницу и с дословной
выдержкой. Щелчок по ссылке открывает документ на нужном месте.

![Ответ агента со ссылками на задание ЭОМ](docs/assets/readme/chat.png)

## Что умеет

**Документы проекта**

- **Ответы со ссылками.** Каждое утверждение агента ссылается на место в документе; числа
  ответа сверяются с найденными фрагментами, и то, чего в документах нет, помечается.
- **Индекс и граф знаний.** Текстовый слой ищется через секунды после подключения, сканы
  распознаются в фоне. Граф связей строится по выбранным папкам с ценой, видной до запуска.
- **Новые редакции.** Программа по расписанию проверяет источники и сообщает, какие файлы
  изменились; дубли документов находятся сами.
- **Источники только для чтения.** Агент не меняет подключённые папки; свои заметки, вики
  проекта и черновики он ведёт в папке проекта.

**Работа над разделом**

- **Доска задач и диаграмма Ганта.** Задачи проекта — обычные файлы в его папке. Программа
  раскладывает план по людям и зависимостям; черновик плана применяется одной кнопкой.
- **Холсты.** Схемы, листы PDF картинкой, стикеры, рамки; объект холста привязывается к
  задаче. Если лист PDF вышел новой редакцией, холст это отмечает.
- **Агент работает с задачами и холстами** по просьбе, а все его правки отменяются одной
  кнопкой.

![Доска задач проекта](docs/assets/readme/board.png)

![Диаграмма Ганта: черновик плана, разложенный программой](docs/assets/readme/gantt.png)

![Холст проекта](docs/assets/readme/canvas.png)

**Агент**

- **Специалисты** со своей ролью, моделью и памятью: «Нормоконтроль», «Смета», «Электрика».
  Групповые чаты, рутины по расписанию.
- **Любая модель.** Gemini, OpenAI, Anthropic, OpenRouter и другие провайдеры ядра, свой OpenAI-совместимый адрес или
  подписка, которую поддерживает мастер первого запуска. Эмбеддинги могут работать локально.
- **Локальная диктовка.** Речь распознаётся на этом компьютере, звук его не покидает.
- **Revit и ЛИРА-САПР** — через их MCP-серверы, которые подключаются отдельно. Явную просьбу
  изменить модель агент выполняет сразу, своё решение сначала показывает планом.
- **Навыки и плагины** из каталога ядра Hermes и свои MCP-серверы, каждая установка — с
  подтверждением.
- **Сервер и ноутбук.** Тяжёлая часть ставится на машину с документами, ноутбук
  подключается к ней по SSH-туннелю.

## Установка

[Скачайте установщик](https://github.com/EvgenVer/AECPilot/releases/latest)
`AECPilot-<версия>-win-x64.exe` и запустите его. Пошагово, с первым запуском и сервером —
[быстрый старт](docs/quickstart.ru.md).

- **Что нужно:** Windows 10 или 11, 64 бит; около 4 ГБ на диске плюс место под индексы
  проектов; ключ API провайдера модели или подписка. Python, Node.js и Git ставить не нужно.
- **Права администратора не нужны.** Установщик не подписан, поэтому Windows может показать
  окно SmartScreen: «Подробнее» → «Выполнить в любом случае».
- **Установка небыстрая** — от 10 до 40 минут: антивирус проверяет каждый из 72 тысяч
  файлов, и время зависит от него больше, чем от компьютера. Установщик не завис.
- Режимы: «Всё на этом компьютере», «Только сервер», «Только приложение».

Целостность файлов выпуска проверяется по `SHA256SUMS.txt` на странице релиза:

```powershell
Get-FileHash .\AECPilot-0.2.0-win-x64.exe -Algorithm SHA256
```

## Где данные и что уходит в сеть

- **Всё — в папке установки.** Программа, среда агента и подпапка `data`: чаты, память
  агента, настройки, ключи моделей, расписания. В `AppData` и профиль пользователя
  приложение не пишет.
- **Проект** — ваша папка: заметки, вики, задачи, холсты; индекс — в её подпапке
  `.aecpilot`. Подключённые источники только читаются.
- **В сеть уходит** то, что получает выбранный вами провайдер модели: вопросы и найденные
  фрагменты документов, а при облачных эмбеддингах — текст документов при индексации.
  Кроме того — проверка новой версии на GitHub и список каталога навыков при открытии
  вкладки. С локальными эмбеддингами и диктовкой текст документов и звук остаются на машине.

## Обновление

**Установщиком.** Запустите новый установщик и укажите ту же папку — `data` и индексы
проектов сохранятся. О новой версии приложение сообщит само.

**Из zip** (например, на компьютере, где нельзя ставить программы из сети):

1. Закройте AECPilot.
2. Распакуйте новый zip **в новую папку**, например `C:\AECPilot-0.2`. Поверх старой не
   распаковывайте: файлы прежней версии, которых в новой нет, останутся и помешают.
3. Перенесите папку `data` из старой папки в новую.
4. Запустите `AECPilot.exe` из новой папки и проверьте, что проекты и чаты на месте.
5. Когда всё работает, удалите старую папку и обновите ярлыки.

## Разработчикам

Нужны Node.js с corepack (pnpm), `uv` и `git`. Платформа — Windows.

```bash
corepack pnpm install && uv sync && node runtime/setup.mjs
```

`setup.mjs` ставит ядро [Hermes Agent](https://github.com/NousResearch/hermes-agent) на
закреплённой версии и собирает обе среды поставки (`runtime/core`, `runtime/mcp`) —
подробности в [runtime/README.md](runtime/README.md).

| Команда | Что делает |
|---|---|
| `corepack pnpm dev` | приложение в режиме разработки |
| `corepack pnpm build` и `corepack pnpm app` | сборка и запуск из рабочей копии |
| `corepack pnpm test` | модульные тесты (Vitest и pytest) |
| `corepack pnpm e2e` | сквозные тесты окна на имитации ядра |
| `corepack pnpm lint` | линтеры, типы, формат, аудит зависимостей |
| `corepack pnpm -C apps/desktop run dist:win` | установщик и zip в `apps/desktop/release` (30–60 минут) |

Как устроено: Electron-приложение (окно взято из Hermes Desktop) говорит с ядром агента
Hermes через его шлюз; индекс, источники и задачи — наши MCP-серверы и навыки. Документация
проекта — сайт в `docs/`: [что строим](docs/PRODUCT.md), [архитектура](docs/ARCHITECTURE.md),
[журнал работ](docs/TASKS.md), [эксплуатация](docs/operations.md); правила работы агентов —
[AGENTS.md](AGENTS.md).

## Лицензия

AECPilot — открытая программа под лицензией [MIT](LICENSE.txt): ею можно пользоваться,
копировать, менять и распространять, сохраняя уведомление об авторстве. Сторонние компоненты
распространяются по своим лицензиям — `THIRD-PARTY-NOTICES.txt` в папке программы; примечания
о данных и ответах ИИ — [NOTICE.txt](NOTICE.txt). Выпуски
до 0.1.0 включительно остаются на прежних условиях.

---

<a id="english"></a>

## English

**AECPilot** is a desktop workspace for building design engineers. You connect the folders
that hold a project's source data — briefs from other disciplines, permits, client letters —
and an agent answers questions about them with a citation to the file and page and a verbatim
excerpt; a click on the citation opens the document at that place.

**What it does**

- **Cited answers** over PDF (including scans), Word and Excel, with the numbers in an answer
  checked against the passages found.
- **Index and knowledge graph**: text is searchable within seconds, scans are recognised in
  the background; the graph is built over the folders you choose, with its cost shown first.
- **New revisions** of source documents are detected on a schedule; duplicates are found.
- **Task board and Gantt chart** with a plan laid out by people and dependencies; **canvases**
  (Excalidraw) with PDF sheets, stickers and links to tasks.
- **Specialist agents** with their own role, model and memory; group chats and scheduled
  routines; **local dictation**; **Revit and LIRA-SAPR** through their MCP servers.
- **Any model**: Gemini, OpenAI, Anthropic, OpenRouter and the core's other providers, your own OpenAI-compatible endpoint or
  a supported subscription; embeddings can run locally.

**Install.** [Download the installer](https://github.com/EvgenVer/AECPilot/releases/latest)
for Windows 10/11 x64 (about 4 GB of disk, no administrator rights; the installer is unsigned,
so SmartScreen may ask — "More info" → "Run anyway"). An install takes 10 to 40 minutes, depending mostly on the antivirus.
See the [quickstart](docs/quickstart.en.md).

**Your data.** Everything the app writes stays in the folder you install into (`data` holds
chats, agent memory, settings and model keys); a project's index lives in its `.aecpilot`
folder; source folders are only read. What leaves the machine is what your chosen model
provider receives: questions and the document passages found, and document text during
indexing when embeddings are in the cloud.

**Upgrading a zip install.** Close the app, unpack the new zip into a **new** folder, move the
`data` folder over from the old one, start the new `AECPilot.exe`, and delete the old folder
once everything works. Do not unpack over the old folder.

**License.** [MIT](LICENSE.txt). Third-party components keep their own licenses — see
`THIRD-PARTY-NOTICES.txt` in the program folder; notes on data and AI output are in
[NOTICE.txt](NOTICE.txt). Releases up to and including 0.1.0 remain
under the terms they were published with.
