# Архитектура — AECPilot

Status: approved 2026-10-26

!!! note "Откуда этот документ"
    Технические решения прежнего `PLAN.md` (его текст — [history/plan.md](history/plan.md); утверждались владельцем 2026-07…2026-10-22)
    перенесены сюда и в [журнал решений](decisions/index.md) 2026-10-26 при переходе на
    плагин studio. Полное обоснование, замеры и разборы релизов остаются в
    [plan-details.md](plan-details.md); проверенные факты о ядре и доноре — в
    [core-facts.md](core-facts.md); угрозы и принятые риски — в
    [THREAT_MODEL.md](THREAT_MODEL.md).

## Big picture

!!! note "Версии 0.3 и 0.4 — решения [0029](decisions/0029-core-1-0-3.md), [0030](decisions/0030-v0-3-runtime.md) и [0031](decisions/0031-core-1-1-2.md)"
    Версия 0.4 меняет ядро на Hermes v1.1.2; части программы и связи между ними те же, что в 0.3,
    поэтому схемы ниже верны для обеих. Главное отличие
    от 0.2 — шлюз живёт с программой, а не с окном: при «Запуске вместе с Windows» программа
    работает из трея. Клиент сервера входит по SSH с одноразовыми билетами; постоянного токена и
    `hermes serve` нет. Агент сервера может работать на ноутбуке — командами, которые проверяет
    главный процесс ноутбука.

AECPilot — настольное приложение на Electron. Окно (рендерер) рисует интерфейс, но само
ни с чем внешним не говорит: все запросы идут через главный процесс (main). Главный
процесс поднимает агентное ядро hermes-agent как **единый шлюз** — отдельный процесс на
127.0.0.1, который запускает и находит команда ядра `hermes gateway ensure`, а
останавливает `hermes gateway stop`. Один этот процесс ведёт разговор с моделью, сеансы,
групповые чаты (комнаты) и расписания; он живёт, пока работает программа — с окном или в трее. Вход в шлюз — по
одноразовому **билету** (короткая строка, которую ядро выдаёт своему же клиенту через
именованный канал Windows и принимает ровно один раз): свежий билет на каждое подключение
сокета и на каждый REST-запрос. Билеты получает только главный процесс; окно не держит ни
сокета, ни билета (C9). Наши инструменты для документов проекта — MCP-серверы, которые ядро
запускает само. Всё, что знает проект, лежит файлами в его папке (vault): заметки, вики и
индекс в `.aecpilot/`.

```mermaid
flowchart LR
  user([Инженер]) --> win[Окно: рендерер React<br/>код донора + наши поверхности]
  win -->|IPC window.aecpilot| main[Главный процесс Electron]
  main -->|gateway ensure / stop| core
  main -->|билет: JSON-RPC/WS + REST, 127.0.0.1| core[Единый шлюз ядра<br/>сеансы, комнаты, расписания<br/>Python 3.14]
  core -->|HTTPS| llm[(Провайдер модели<br/>OpenAI-совместимый)]
  core -->|stdio MCP| src[aec-sources<br/>только чтение]
  core -->|stdio MCP| rag[aec-rag<br/>индекс и поиск]
  src -->|чтение| folders[(Папки источников)]
  rag -->|SQLite, LightRAG| vault[(Vault: .aecpilot/)]
  main -->|запуск CLI aec-rag| rag
  main -.->|запуск и остановка, по выбору| embed[llama-server --embeddings<br/>локальная модель эмбеддингов]
  rag -.->|/v1/embeddings, 127.0.0.1| embed
  views[Окна доски, Ганта, холстов<br/>тот же рендерер] -->|IPC window.aecpilot| main
  main -->|tasks:changed, canvas:changed| views
  core -->|MCP по HTTP, 127.0.0.1 + токен| wb[Служба задач и холстов<br/>внутри главного процесса]
  wb -->|файлы| vault
```

С версии 0.2 (UR58–UR63, решение [0025](decisions/0025-tasks-canvases-module.md)) у программы
есть доска задач, Гант и холсты.
- **Окна.** Каждый вид — отдельное окно того же рендерера.
- **Служба.** Файлы задач и холстов (`tasks/`, `canvases/` в папке проекта) пишет одна служба
  внутри главного процесса. Она же рассылает изменения всем окнам и ведёт журнал правок агента
  для отмены.
- **Доступ агента.** Агент приходит к службе через MCP-сервер `aec-workbench`, который главный
  процесс открывает по HTTP только на 127.0.0.1, с токеном. Порт и токен живут столько же,
  сколько шлюз ядра, который их знает: пока он может работать, они хранятся зашифрованными
  (safeStorage), и программа после перезапуска отвечает на том же порту тем же токеном.
  Без вопроса агент меняет до пяти задач за вызов; удаление, изменение больше пяти задач
  одним вызовом и сдвиг сроков больше чем у пяти задач за один запрос — только после
  «Принять» человека.

Индекс с версии 0.2 не держится в памяти: векторы — в `index.db` через sqlite-vec, хранилища
LightRAG, включая граф, — на SQLite ([0026](decisions/0026-index-on-disk.md)).

Как читать: прямоугольники — процессы, цилиндры — данные; подпись стрелки — что по ней
идёт. Путь одного вопроса: инженер пишет в окне → окно отдаёт вызов главному процессу →
главный процесс передаёт его шлюзу ядра → ядро просит модель ответить, модель вызывает
инструмент `rag_query` сервера `aec-rag` → тот ищет фрагменты в индексе проекта и
возвращает их с местом в файле → модель пишет ответ со ссылками → ответ потоком событий
возвращается в окно, и щелчок по ссылке открывает документ во встроенном просмотрщике.
Индексацию главный процесс запускает напрямую тем же движком `aec-rag` (команда CLI), а не
через агента: она идёт минутами и не должна занимать разговор. Если в «Индекс и память»
выбрана локальная модель эмбеддингов (UR53), главный процесс держит рядом сервер llama.cpp в
режиме эмбеддингов (пунктир на схеме): поднимает его на старте и гасит при выходе, а `aec-rag`
берёт векторы у него на 127.0.0.1 ([0022](decisions/0022-local-embeddings-process.md)); сервер
запускается с ключом (переменная окружения `LLAMA_API_KEY`, не командная строка; хранится в его файле состояния, в `config.yaml` — только
ссылка `${env:AEC_LOCAL_EMBEDDINGS_KEY}`), чтобы веб-страница в браузере не могла им пользоваться. Рутины по расписанию
запускает планировщик шлюза, пока открыто окно; каждую можно поставить на паузу на её
экране.

Второй вариант размещения — «сервер и клиент» (UR25): ядро, MCP-серверы, vault и индекс
стоят на машине с документами, а ноутбук держит только окно. На сервере работает тот же
единый шлюз: ноутбук входит по SSH, пробрасывает его порт и той же сессией получает
одноразовые билеты (0.3, решение [0030](decisions/0030-v0-3-runtime.md)). Шлюз слушает только
127.0.0.1 (C11); постоянного токена у сервера нет.

```mermaid
flowchart LR
  subgraph laptop [Ноутбук: установка «только приложение»]
    app[Окно и главный процесс]
  end
  subgraph server [Сервер: установка «только сервер», без окна]
    tray[AECPilot --server<br/>значок в трее]
    door[.aecpilot/core.cmd<br/>команды ядра для входа по SSH]
    core2[Единый шлюз ядра<br/>127.0.0.1; чаты, комнаты, расписания]
    mcp2[aec-sources, aec-rag]
    docs[(Документы, vault, индекс)]
    tray -->|gateway ensure / stop| core2
    tray -->|пишет| door
    door -->|адрес и билеты| core2
    core2 --> mcp2 --> docs
  end
  app -->|ssh: спросить шлюз, получать билеты| door
  app -->|ssh: проброс порта| core2
  core2 -.->|команда агента, если разрешено| gate[Главный процесс ноутбука:<br/>режим, вопрос, папки-источники]
  gate -.-> bash[Git Bash на ноутбуке]
```

Пунктир — работа агента на этом компьютере (UR73): по умолчанию выключена, включается для
каждого агента отдельно ([путь команды](flows/agent-on-this-computer.md)).

Решения внутри модуля (T53.2, T131, агент): каноническим протоколом шлюза (вход по билетам)
говорят окно полной установки, сервер и подключение по SSH. Прежний протокол остаётся для
Hermes старше 1.0, подключённого по адресу и токену; новый узнаётся по первому ответу
(`core-gateway-pure.ts::coreWire`, `mainWire`). Списки «по всем специалистам» собираются по
одному запросу на профиль — билет называет один профиль (`all-profiles.ts`, перенос из Hermes
Desktop). Мок-шлюз e2e
с 2026-11-20 говорит тем протоколом, о котором просит рукопожатие, как ядро: быстрые e2e идут
по каноническому, как установленное приложение, а одна спека держит прежний
(`AEC_GATEWAY_WIRE=legacy`); живые спеки проверяют оба на настоящем ядре.

## Parts

| Part | Responsibility | Built with | Code | Page |
|---|---|---|---|---|
| Главный процесс | подъём единого шлюза ядра и вход в него по билетам, проверка каждого вызова из окна, файловые операции, проект и источники, индексация, расписание сканирования, ключи в safeStorage, трей и запуск вместе с Windows, вход на сервер по SSH, команды агента сервера на этом компьютере | Electron 44, TypeScript | `apps/desktop/src/main/` | [Главный процесс](components/main-process.md) |
| Мост preload | единственный API окна `window.aecpilot` поверх IPC | Electron contextBridge | `apps/desktop/src/preload/` | [Главный процесс](components/main-process.md) |
| Рендерер: зона донора | интерфейс Hermes Desktop: чат, сессии, настройки, специалисты, предпросмотр, доска | React 19, Tailwind v4, shadcn/Radix, nanostores, React Query | `apps/desktop/src/renderer/src/donor/` | [Окно приложения](components/renderer.md) |
| Рендерер: наши поверхности | проводник проекта и источников, просмотрщики PDF/DOCX/XLSX/CSV/MD, цитаты, страницы «Индекс», «Память», «Проект», согласия | тот же стек | `apps/desktop/src/renderer/src/aec/`, `shared/` | [Окно приложения](components/renderer.md) |
| Локальная модель эмбеддингов | по выбору: сервер llama.cpp `--embeddings` на 127.0.0.1 — запуск, остановка, остаток после сбоя; «Скачать» (движок — заданием ядра, модель — с Hugging Face с проверкой SHA256), поиск модели и выбор файла | сборка llama.cpp ядра (UR39), bge-m3 GGUF Q8_0 | `apps/desktop/src/main/local-embeddings*.ts`, `apps/desktop/src/renderer/src/aec/data-providers/` | [0022](decisions/0022-local-embeddings-process.md) |
| Служба задач и холстов (0.2) | файлы задач, исполнителей, колонок и холстов проекта; журнал правок агента и отмена; раскладка плана по исполнителям в рабочем потоке; MCP `aec-workbench` для агента (HTTP 127.0.0.1, токен запуска) | TypeScript, копия dotpm (MIT), `@modelcontextprotocol/sdk` | `apps/desktop/src/main/workbench/`, `apps/desktop/src/shared/vendor/dotpm/` | [0025](decisions/0025-tasks-canvases-module.md) |
| Окна доски, Ганта, холстов (0.2) | отдельные окна вида: доска, Гант, холст; на компонентах приложения | тот же стек рендерера, Excalidraw 0.18.1 | `apps/desktop/src/renderer/src/aec/workbench/` | [0025](decisions/0025-tasks-canvases-module.md) |
| Ядро | агент: модель, инструменты, сессии, память, навыки, расписания, групповые чаты, каналы | hermes-agent 1.1.2 по SHA, Python 3.14 | `runtime/` (установка и запуск) | [Ядро и его запуск](components/core-runtime.md) |
| `aec-sources` | чтение папок источников; операций записи не существует | Python 3.12, MCP SDK 2 | `mcp/aec_sources/` | [aec-sources](components/aec-sources.md) |
| `aec-rag` | индексация, гибридный поиск с цитатами, граф знаний, проверка выдержек, вики | Python 3.12, Docling, pdfium, RapidOCR, LightRAG, SQLite FTS5, sqlite-vec | `mcp/aec_rag/` | [aec-rag](components/aec-rag.md) |
| `aec-roster` | «спросить специалиста» по имени из любого чата | Python 3.12, MCP SDK 2 | `mcp/aec_roster/` | [Специалисты и плагин фильтра](components/core-extensions.md) |
| Фильтр секретов | плагин ядра: секрет не уходит в память; ключи провайдеров из safeStorage; копия поставляемых навыков | Python, плагин hermes | `plugins/aec_secret_filter/` | [Специалисты и плагин фильтра](components/core-extensions.md) |
| Навыки | `aec-qa` (ответ по документам), `aec-wiki` (вики проекта), `aec-revit` и `aec-lira` (правило записи в модель Revit и ЛИРЫ) | Markdown, agentskills.io | `skills/` | [Специалисты и плагин фильтра](components/core-extensions.md) |
| Поставка | сборка payload ядра и Python MCP, установщик NSIS, удаление | electron-builder 26, NSIS, PM-payload донора | `runtime/payload/`, `apps/desktop/electron-builder.config.cjs`, `apps/desktop/build/` | [Установка и поставка](components/packaging.md) |

## Stack

| Layer | Choice | Why, in one line | Decision |
|---|---|---|---|
| Агентное ядро | hermes-agent 1.1.2, пин по коммиту `d8778557` (в 0.3.0 — 1.0.3, `0d114645`) | готовые агент, инструменты, MCP, память, навыки; без форка | [0001](decisions/0001-core-without-fork.md), [0012](decisions/0012-core-0-22-2.md), [0016](decisions/0016-core-0-23-0.md), [0023](decisions/0023-core-0-23-3.md), [0029](decisions/0029-core-1-0-3.md), [0031](decisions/0031-core-1-1-2.md) |
| Интерфейс | код Hermes Desktop в нашей оболочке, 6 разрешённых правок | их скорость и тесты вместо своих аналогов; право не брать лишнее | [0002](decisions/0002-donor-ui-in-our-shell.md) |
| Шрифты (0.3) | Inter (OFL, `@fontsource-variable/inter` 5.3.2) — основной, Oswald — заголовки, JetBrains Mono — код; заменяют Mona Sans без кириллицы в нашем слое стилей (`aec/appearance/portal-brand.css`) | кириллица во всех трёх | [0030](decisions/0030-v0-3-runtime.md) |
| Настольная платформа | Electron 44 + React 19 + TypeScript | единственный UI, тот же стек, что у донора | [0003](decisions/0003-desktop-stack.md) |
| Хранилище | файлы vault + SQLite FTS5 + LightRAG (NanoVectorDB, JSON, NetworkX); с версии 0.2 — файлы vault + SQLite (FTS5, sqlite-vec 0.1.9, свои хранилища LightRAG) | без серверов, бэкап = копия папки; с 0.2 индекс не держится в памяти | [0004](decisions/0004-files-first-storage.md), [0026](decisions/0026-index-on-disk.md) |
| Задачи и Гант (0.2) | копия dotpm (MIT) — модель задачи, YAML, сроки по зависимостям, отрисовка Ганта; раскладка по исполнителям — своя функция последовательной расстановки | готовая логика на TypeScript, свобода правки | [0025](decisions/0025-tasks-canvases-module.md) |
| Холсты (0.2) | `@excalidraw/excalidraw` 0.18.1 (MIT), картинки рядом с файлом холста | стабильная версия; стикер — наша кнопка | [0025](decisions/0025-tasks-canvases-module.md) |
| Схемы Mermaid на холсте (0.2, T106) | `@excalidraw/mermaid-to-excalidraw` 2.2.2 (MIT), в скрытом окне-помощнике | вспомогательная зависимость к утверждённому Excalidraw: Mermaid → фигуры Excalidraw для `canvas_draw` | [0025](decisions/0025-tasks-canvases-module.md) |
| Индексация | два уровня: поиск всегда, граф по выбору | граф стоит вызова модели на каждый фрагмент | [0005](decisions/0005-two-tier-indexing.md) |
| Память агента | записка ядра + Mem0 (локальный qdrant) | поиск по смыслу и дата у факта | [0006](decisions/0006-memory-mem0.md) |
| Специалисты | перенос их плагина + наш `aec-roster` | плагин стал исходниками; одно подключение за раз; в версии 0.2 групповые чаты ведёт ядро (`groups.*`), маршруты субагентов — плагин `advanced-delegation` в поставке, ключи только через провайдера | [0007](decisions/0007-roster-donor-plugin.md), [0016](decisions/0016-core-0-23-0.md) |
| Диктовка | faster-whisper ядра (`stt-whisper`), модель large-v3-turbo (MIT, 1,6 ГБ) скачивается при первом включении | звук не покидает машину (UR49) | [0024](decisions/0024-dictation-delivery.md) |
| Lira Support | отдельный MCP-сервер владельца, не в поставке; человек подключает его сам, как сервер Revit | работа с расчётной моделью; вопроса программы перед записью продукт не обещает (UR50) | [0027](decisions/0027-lira-separate-server.md) |
| Сервер и клиент | один установщик, три режима, SSH-туннель | тяжёлое там, где лежат документы | [0008](decisions/0008-server-client-profiles.md) |
| Размещение на диске | всё под одним каталогом `<root>` | соседство с обычной установкой Hermes, чистое удаление | [0009](decisions/0009-single-install-directory.md) |
| Упаковка | electron-builder 26.17.0, NSIS + zip, PM-payload ядра, свой Python 3.12 для MCP; библиотеки документов — отдельным окружением `runtime/core/docs-env` | MSIX не даёт выбрать каталог; ядро не собирается в колесо; агенту — интерпретатор без ядра | [0010](decisions/0010-packaging-nsis-payload.md), [0019](decisions/0019-documents-environment.md) |
| Расписания | 0.1.0: свой тонкий тик в главном процессе; 0.2: планировщик ядра в едином шлюзе, пауза по одной рутине | один владелец сеансов, комнат и расписаний | [0011](decisions/0011-schedule-tick-in-main.md), [0017](decisions/0017-single-gateway.md) |
| Модели | провайдер выбирает пользователь, OpenAI-совместимый адрес | ни один наш модуль не зашивает своего провайдера | [0013](decisions/0013-user-chosen-provider.md) |
| Локальные эмбеддинги | bge-m3 GGUF Q8_0 (MIT) на сборке llama.cpp ядра b11671; процесс ведёт приложение, модель — в `aec/embedding-models` | лучшая на русских документах замера (первые 5 — 0,85); на видеокарте ~11,5 фрагмента/с | [0021](decisions/0021-index-providers-split.md), [0022](decisions/0022-local-embeddings-process.md) |
| Учётные данные | API-ключи — safeStorage ОС; OAuth-токены — у ядра | ключ не лежит на диске открытым текстом | [0014](decisions/0014-credentials-storage.md) |
| Лицензии | MIT (с 0.2, решение 0028); зависимости permissive, GPL только отдельной программой и в готовом колесе `av` | модель распространения открыта, включая коммерческую | [0015](decisions/0015-licensing.md), [0024](decisions/0024-dictation-delivery.md), [0028](decisions/0028-delivery-0-2-mit.md) |
| Python | 3.12.13 для наших MCP (корневой `.venv`), CPython 3.14 у ядра | ядро 0.22 требует 3.14; наши серверы остаются на 3.12 | [0012](decisions/0012-core-0-22-2.md) |
| Пакеты | pnpm 11 через corepack; uv 0.11 | lock-файлы, без глобальных установок | — |
| Тесты | Vitest (`*.test.ts` — node, `*.test.tsx` — jsdom), pytest, Playwright | тест рядом с кодом; e2e по живому окну Electron | — |
| Линтеры | eslint + prettier, ruff | один стиль на весь репозиторий | — |
| Разбор документов | pypdfium2 (текстовый слой PDF), RapidOCR на onnxruntime с моделью `eslav` (сканы), Docling (DOCX, XLSX), свой разбор TXT/MD/CSV | быстрый текстовый слой, русские сканы за 5,5 с на страницу | [0005](decisions/0005-two-tier-indexing.md) |
| Правка `config.yaml` под диктовку | `yaml` 2.9.1 (ISC) в главном процессе | построчная правка не узнаёт законные формы записи, а незамеченная форма увела бы звук в облако (ревью T59) | — |
| Просмотрщики | pdfjs-dist (PDF), docx-preview (DOCX), exceljs в главном процессе (XLSX), Milkdown (Markdown) | у донора просмотрщиков этих форматов нет (UR3) | — |
| Граф в окне | sigma 4 + graphology, раскладка d3-force, по выгрузке `aec-rag` | своя поверхность на открытой библиотеке (UR44); sigma 4 с версии 0.2 (T57) | [0016](decisions/0016-core-0-23-0.md) |

Менее крупные решения (зависимости, их версии и веттинг) — [plan-details.md](plan-details.md)
§«Selected dependencies» и §«Stack & package managers».

## Data

Источник истины — файлы. Проект — это папка (vault) с `wiki/`, `workspace/`, `templates/`,
`AGENTS.md` и служебной `.aecpilot/` (`project.json`, индекс `index.db`, хранилище
LightRAG, журналы). Папки источников только читаются. Профиль ядра (`HERMES_HOME`) хранит
сессии, память, навыки и настройки агента. Настройки окна и ключи (шифрованно safeStorage
ОС) — в `userData` приложения. В установленной программе профиль, `userData`, кэши и
временные файлы лежат под `<root>/data`. Локальная модель эмбеддингов — в профиле ядра,
`aec/embedding-models/` (вне его папки `models/`, чтобы не попасть в список моделей чата), её
выбор и порт — в `aec/local-embeddings.json`; движок llama.cpp — в хранилище пакетов ядра; модель диктовки —
в `aec/dictation-models/`.

С версии 0.2 в папке проекта есть ещё:
- `tasks/` — задачи файлами `.md` с YAML-шапкой, `people.yaml` (исполнители),
  `board.yaml` (колонки);
- `canvases/` — холсты `.excalidraw` и картинки в `<холст>.files/`.

Журнал правок лежит в `.aecpilot/workbench-journal.jsonl`. В индекс документов эти папки не
попадают ([0025](decisions/0025-tasks-canvases-module.md)).

Бэкап проекта — копия его папки. Подробно —
[данные](data.md).

## Outside services

| Service | What for | Cost | Whose account |
|---|---|---|---|
| Провайдер модели (OpenAI-совместимый адрес; на стенде автотестов — Gemini) | ответы агента, эмбеддинги индекса, извлечение графа, память Mem0 | по тарифу провайдера | пользователя |
| Вход по подписке (Codex, Claude Code и др.) | модель агента без ключа API | подписка | пользователя |
| Веб-поиск (по умолчанию DuckDuckGo без ключа; ещё 8 провайдеров ядра) | `web_search`, `web_extract` | бесплатно / по тарифу | пользователя |
| Hugging Face, релизы llama.cpp | локальные модели чата — выключено по умолчанию (UR39); локальная модель эмбеддингов — по кнопке «Скачать» (UR53) | бесплатно | — |
| Каталог плагинов на сайте авторов ядра | вкладка плагинов — только по открытию | бесплатно | — |
| Мессенджеры, A2A, вебхуки, Microsoft Graph (Teams) | внешние каналы — выключены по умолчанию (UR19, UR34) | по сервису | пользователя |
| Публичный файл последней версии | уведомление о новой версии (адрес задаётся при выпуске) | хостинг | владельца |

Ядро не проверяет обновления само (`updates.check: false`), телеметрия ядра и Mem0
выключена (HX31, `MEM0_TELEMETRY=false`).

## Run and check

Приложение в разработке запускается из репозитория (`corepack pnpm dev` или сборка +
`corepack pnpm app`) на том же payload ядра, что получает инженер; установленная программа —
`AECPilot.exe` (или `AECPilot.exe --server` на сервере). Проверки: модульные тесты Vitest и
pytest, e2e на Playwright по живому окну (smoke и приёмка на mock-шлюзе), живая приёмка на
ядре с моделью по требованию и после подъёма пина, эвал `aec-qa` (AC2). Точные команды —
`AGENTS.md` → Project commands; подробности, ловушки окружения и ручная приёмка —
[эксплуатация](operations.md).

## Decision log

| # | Date | Decision | Approved by | Status |
|---|---|---|---|---|
| [0001](decisions/0001-core-without-fork.md) | 2026-07-06, 2026-08-05 | Ядро hermes-agent без форка, через шлюз, пин по SHA из git | owner | accepted |
| [0002](decisions/0002-donor-ui-in-our-shell.md) | 2026-08-05 | Код Hermes Desktop внутри нашей оболочки, правило объёма «всё, кроме закрытого списка» | owner | accepted |
| [0003](decisions/0003-desktop-stack.md) | 2026-07-06 | Electron + React + TypeScript; Python-слой на uv | owner | accepted |
| [0004](decisions/0004-files-first-storage.md) | 2026-07-06, 2026-08-15 | Хранилище files-first: vault, SQLite FTS5, NanoVectorDB LightRAG | owner | accepted |
| [0005](decisions/0005-two-tier-indexing.md) | 2026-08-15, 2026-10-07 | Индексация в два уровня, граф по выбору; текстовый слой раньше распознавания | owner | accepted |
| [0006](decisions/0006-memory-mem0.md) | 2026-08-31 | Память: записка ядра + Mem0 локально (вариант A) | owner | accepted |
| [0007](decisions/0007-roster-donor-plugin.md) | 2026-09-01 | Роестр специалистов — перенос их плагина, наш `aec-roster` поверх | owner | accepted |
| [0008](decisions/0008-server-client-profiles.md) | 2026-08-17, 2026-10-19 | Режимы «сервер / клиент», SSH-туннель, постоянный токен | owner | accepted; токен заменён билетами ([0030](decisions/0030-v0-3-runtime.md)) |
| [0009](decisions/0009-single-install-directory.md) | 2026-09-15 | Всё в одном каталоге установки | owner | accepted |
| [0010](decisions/0010-packaging-nsis-payload.md) | 2026-10-16 | electron-builder NSIS + zip, PM-payload ядра, свой Python MCP | owner | accepted |
| [0011](decisions/0011-schedule-tick-in-main.md) | 2026-08-19 | Тик расписаний — в главном процессе | owner | superseded by [0017](decisions/0017-single-gateway.md) (в версии 0.2) |
| [0012](decisions/0012-core-0-22-2.md) | 2026-10-15 | Подъём ядра на 0.22.2, Python 3.14, Mem0 внешним плагином | owner | accepted |
| [0013](decisions/0013-user-chosen-provider.md) | 2026-09-28, 2026-10-02 | Провайдера моделей выбирает пользователь; отдельный выбор для индекса и памяти | owner | accepted |
| [0014](decisions/0014-credentials-storage.md) | 2026-08-17, 2026-10-09 | Хранение учётных данных по типу: safeStorage / ядро | owner | accepted |
| [0015](decisions/0015-licensing.md) | 2026-10-16, 2026-10-22 | Лицензия продукта и правила лицензий зависимостей | owner | accepted; лицензия продукта заменена [0028](decisions/0028-delivery-0-2-mit.md) |
| [0016](decisions/0016-core-0-23-0.md) | 2026-11-07 | Версия 0.2: ядро v0.23.0, групповые чаты на логике ядра, диктовка, Lira Support | owner | accepted |
| [0017](decisions/0017-single-gateway.md) | 2026-11-08 | Один шлюз ядра, как у Hermes; шлюз живёт с окном; сервер — шлюз + `serve`; расписания ядра | owner | accepted; с 0.3 шлюз живёт с программой, `serve` нет ([0030](decisions/0030-v0-3-runtime.md)) |
| [0018](decisions/0018-lira-update-feed.md) | 2026-11-08 | Обновления Lira Support — своей лентой, загрузка с согласия | owner | superseded by [0027](decisions/0027-lira-separate-server.md) |
| [0019](decisions/0019-documents-environment.md) | 2026-11-12 | Библиотеки документов — отдельным окружением в поставке, без сети | owner | accepted |
| [0020](decisions/0020-revit-write-rule.md) | 2026-11-15 | Запись в модель Revit: правило агента, а не вопрос программы | owner | accepted |
| [0021](decisions/0021-index-providers-split.md) | 2026-11-17 | Эмбеддинги и модель разбора от разных провайдеров, в том числе локально | owner | accepted |
| [0022](decisions/0022-local-embeddings-process.md) | 2026-11-18 | Локальная модель эмбеддингов: процесс ведёт приложение, модель — в своей папке | owner | accepted |
| [0023](decisions/0023-core-0-23-3.md) | 2026-11-21 | Подъём ядра на v0.23.3 до диктовки | owner | accepted |
| [0024](decisions/0024-dictation-delivery.md) | 2026-11-25 | Диктовка в поставке: модель turbo, пакеты распознавания, GPL-части `av` | owner | accepted |
| [0025](decisions/0025-tasks-canvases-module.md) | 2026-11-26 | Задачи, Гант, холсты: служба в главном процессе, отдельные окна, dotpm копией, Excalidraw 0.18.1 | owner | accepted |
| [0026](decisions/0026-index-on-disk.md) | 2026-11-26 | Индекс на диске: sqlite-vec, хранилища LightRAG на SQLite | owner | accepted |
| [0027](decisions/0027-lira-separate-server.md) | 2026-11-30 | Lira Support — отдельный сервер, подключается как сервер Revit | owner | accepted |
| [0028](decisions/0028-delivery-0-2-mit.md) | 2026-12-01 | Поставка 0.2: выпуск, проверки, обновление zip; лицензия MIT; свой значок | owner | accepted |
| [0029](decisions/0029-core-1-0-3.md) | 2026-12-11, 2026-12-13 | Версия 0.3: ядро v1.0.3, новый вид окна — единственный | owner | accepted |
| [0030](decisions/0030-v0-3-runtime.md) | 2026-12-13 | Версия 0.3: трей, вход на сервер по SSH-билетам, проверка пути к источникам на ноутбуке, шрифт Inter, порядок работ | owner | accepted |
| [0031](decisions/0031-core-1-1-2.md) | 2026-12-28 | Версия 0.4: ядро v1.1.2 | owner | accepted |

Решения, принятые агентом в рамках утверждённой архитектуры (замена мелкой библиотеки,
вспомогательные зависимости, внутреннее устройство модуля), записаны в задачах
[истории этапов](history/index.md) и в [plan-details.md](plan-details.md).
