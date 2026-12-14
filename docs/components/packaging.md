# Установка и поставка

## Что делает

Поставка собирает из рабочей копии установщик Windows и переносной zip, в которых есть
всё для работы без интернета, кроме модели: приложение Electron, ядро со своим Python и
инструментами, наш Python 3.12 для MCP-серверов, навыки и плагин. Установщик ставит всё в
одну выбранную человеком папку `<root>` и предлагает три режима: «всё на этой машине»,
«только сервер», «только приложение»
([решения 0009](../decisions/0009-single-install-directory.md) и
[0010](../decisions/0010-packaging-nsis-payload.md)).

## Место в архитектуре

```mermaid
flowchart LR
  setup[node runtime/setup.mjs] -->|stage_core.py: их PM| core[(runtime/core<br/>ядро + CPython 3.14 + инструменты)]
  setup -->|stage-mcp.mjs| mcp[(runtime/mcp<br/>CPython 3.12 + наши серверы)]
  build[electron-vite build] --> out[(apps/desktop/out)]
  eb[electron-builder<br/>dist:win] --> core
  eb --> mcp
  eb --> out
  eb -->|NSIS + zip| rel[(apps/desktop/release)]
  rel -->|установка| root[(Папка установки root)]
```

Как читать: два payload готовит `setup.mjs`, интерфейс собирает `electron-vite`, а
`electron-builder` складывает всё в установщик NSIS и zip. На машине инженера всё
оказывается под одной папкой `<root>`.

## Как устроено внутри

### Два payload Python

**Ядро** (`runtime/payload/stage_core.py`) собирается так, как авторы собирают свой
настольный пакет: их менеджер пакетов (PM) ставит закреплённый CPython, переносимое дерево
зависимостей и закреплённые инструменты, их сборщик пишет запускатели и `manifest.json`.
Мы зовём их сборщик по частям, а не `hermes pm bundle`, ради двух отличий: берём только
нужные продукту инструменты (агентный браузер с Chromium, Git for Windows для bash
терминала агента и снимков, Node и npm, ripgrep, uv) и только те дополнения ядра, которые
ставит разработка. Исключены: сейф паролей, управление компьютером, чтение вслух и слово-активатор, `gh`, локальные
модели и `ffmpeg` (его сборка под GPL); пакет `pillow-heif` удаляется (колесо под GPLv2).
Диктовка входит (`stt-whisper`): `av` 18.1.1 (с ядра 1.0.3 эту версию закрепляет само ядро; сборка
остановится, если ядро снова закрепит отозванную 18.1.0), в его колесе есть GPL-части — решение [0024](../decisions/0024-dictation-delivery.md).
Снимок кода ядра — `git archive` закреплённого коммита, без правок.

С ядра 1.0 их сборщик под Windows хранит часть файлов в zip-архивах `.hpkg`: копию кэша
зависимостей (`uv-cache.hpkg`, вместо папки `uv-cache/`) и несколько чистых
Python-пакетов (`openai.hpkg`, `cdp_use.hpkg` рядом с остальными в `site-packages`;
Python читает их прямо из архива). Кэш зависимостей в установщик по-прежнему не
попадает — без него ядро скачивает зависимости только при включении стороннего плагина.
Учёт версий payload заглядывает и внутрь `.hpkg`.

Зависимости Mem0 ставятся из замка с хешами
(`runtime/mem0-plugin-lock.txt`, флаг `--require-hashes`), как и
payload MCP, а не разрешаются заново из PyPI при каждой сборке (полное ревью 2026-12-02,
L35). Замки пишет `runtime/payload/lock_mem0.py`: разрешение `mem0-plugin-requirements.txt`
в рамках замка ядра под Windows x64 и Python 3.14. Первая строка замка называет хеш файла
требований и SHA ядра, из которых он сделан; `stage_core.py` отказывается ставить
устаревший замок. После правки `mem0-plugin-requirements.txt` или подъёма пина замок
пересобирают этим скриптом.

**Библиотеки документов** (`runtime/payload/docs_env.py`, решение
[0019](../decisions/0019-documents-environment.md)) — третья часть payload ядра,
`runtime/core/docs-env/`: дополнения ядра `documents` и `documents-pdf` (Word, Excel,
PowerPoint, PDF для навыка `microsoft-office`) в своей папке `site/`, версии — из `uv.lock`
ядра, и запускатель `python` — интерпретатор поставки без ядра в пути. Собирается тем же
`stage_core.py` после сборки ядра; ≈61 МБ.

**Наши MCP-серверы** (`runtime/payload/stage-mcp.mjs`) — автономный CPython 3.12
(python-build-standalone) со всеми зависимостями в его собственном `site-packages`:
переносимая папка без абсолютных путей сборочной машины. Версии — из нашего `uv.lock`
(`uv export --frozen` с хешами), то есть те же, на которых идут тесты. Модели RapidOCR
скачиваются при сборке, поэтому распознавание сканов в установленной программе не
требует сети. Серверы запускаются как `python -s -m aec_rag` и т. п.

`runtime/payload/payload-versions.json` записывает версии обоих payload (у ядра — и
библиотек документов, `core.documents`); `setup.mjs` после подготовки payload
записывает их хеши и печатает расхождение версий с записью.

Сборка установщика (`dist:win`, `dist:dir`) сначала запускает `dist:payload`: освежает
копию MCP-серверов (`mcp-fresh.mjs`) и останавливается, если версии payload разошлись с
записью (`payload-hashes.mjs versions --check`). `afterPack` прерывает сборку, если в
упакованной программе нет `runtime/core/manifest.json` или
`runtime/mcp/python/python.exe`, а `stage_core.py` отказывается готовить ядро, если
`runtime/.hermes-src` стоит не на закреплённом `HERMES_SHA`.

### Что попадает в установщик

```js title="apps/desktop/electron-builder.config.cjs"
--8<-- "apps/desktop/electron-builder.config.cjs:extra_files"
```

`runtime/` кладётся **рядом** с `AECPilot.exe` (`extraFiles`, а не ресурсами), поэтому
главный процесс и `runtime/hermes-env.mjs` находят его одинаково в рабочей копии и в
установке. Из `runtime/` берутся двенадцать модулей `.mjs`, которые программа исполняет
(`apps/desktop/runtime-modules.cjs`), шлюз команд, шаблоны, демо-данные и оба payload;
скрипты разработки (`setup.mjs`, `reset-clean.mjs`, сверки контрактов), зонды, тесты и
профили остаются за бортом (`RUNTIME_FILTER`, полное ревью L31). Список модулей тест
`runtime-modules.test.ts` выводит из импортов главного процесса, так что новый модуль не
забудется. Из
`node_modules` в `app.asar` идут только два пакета, которые главный процесс грузит во время
работы (`exceljs`, `get-windows`), — остальное уже внутри сборки: пакеты окна — в сборке
окна, пакеты главного процесса (`yaml`, MCP SDK службы задач) — в его собственной. Список
этих двух пакетов один — `apps/desktop/main-externals.cjs`. Сборка главного процесса вшивает
всё остальное, а упаковка останавливается, если собранный код просит пакет вне списка: в
первой сборке 0.2.0 так ушли наружу `yaml` и MCP SDK, и установленная программа не
запускалась (задача T117).

```js title="apps/desktop/electron-builder.config.cjs"
--8<-- "apps/desktop/electron-builder.config.cjs:windows_targets"
```

Переносимая сборка — zip того же дерева: цель `portable` у electron-builder распаковывала
бы ~3 ГБ во временную папку при каждом запуске. Распакованный zip работает без установки
и без прав администратора как режим «всё на этой машине»: программа узнаёт установленное
дерево по `runtime/core/manifest.json` и пишет всё в `<папка>\data` (проверено на 0.1.0,
[история выпуска](../history/release-0.1.0.md)). Подписи кода на MVP нет (допущение A7).
После упаковки (`afterPack`) пишутся `THIRD-PARTY-NOTICES.txt` и список установленных
файлов для удаления (`installed-entries.cjs`).

### Установщик

`apps/desktop/build/installer.nsh` дополняет шаблон NSIS:

- **Режим** записывается одним словом в `<root>/install-mode.txt`. «Только приложение»
  удаляет `runtime/core` и `runtime/mcp` сразу после распаковки (архив один, пропустить
  их нельзя). «Только сервер» заводит задачу Windows при входе пользователя:
  `AECPilot.exe --server` без окна, со значком в трее; задача по триггеру входа из XML не
  требует прав администратора. Тихая установка принимает `/MODE=full|server|client`;
  обновление сохраняет прежний режим.
- **Никаких копий вне папки установки**: копия установщика, которую шаблон кладёт в
  `%LOCALAPPDATA%` для дифференциальных обновлений, удаляется — автообновления у
  продукта нет.
- **Удаление** снимает только то, что поставил установщик. Две галочки, по умолчанию
  выключенные: «Удалить и мои данные» (`<root>/data`) и «Удалить индексы проектов» (папки
  `.aecpilot` проектов из `data/index-locations.txt`). Документы и папки проектов не
  удаляются никогда; тихое удаление сохраняет и данные, и индексы.

### Всё под одной папкой

В установленной программе всё, что пишет продукт, лежит под `<root>/data`: профиль ядра
(`data/profile`), `userData` Electron, кэши, временные файлы, npm агента
(`apps/desktop/src/main/data-root-pure.ts`). Раскладка — [данные](../data.md).

### Обновления

Новая версия только объявляется: при запуске приложение читает публичный файл последней
версии и показывает уведомление с кнопкой «Скачать» (`update-check.ts`). Адрес файла —
`aecpilot.updateFeedUrl` в `apps/desktop/package.json`; пустой адрес выключает проверку и
сетевой запрос. С 2026-10-26 (решение владельца, PRODUCT A8) адрес —
`https://github.com/EvgenVer/AECPilot/releases/latest/download/latest.json`: GitHub
перенаправляет его на файл `latest.json` самого нового релиза. Пока релизов нет, ответ —
404, и уведомления нет. Как выпустить версию — [эксплуатация](../operations.md)
§«Выпуск версии».

## Ключевой код

| Файл | Что там |
|---|---|
| `runtime/setup.mjs` | установка ядра и сборка обоих payload |
| `runtime/payload/stage_core.py`, `settle_core.py` | payload ядра их PM, отбор инструментов |
| `runtime/payload/stage-mcp.mjs` | payload наших MCP-серверов |
| `runtime/payload/payload-versions.json`, `payload-hashes.mjs` | запись версий и хешей |
| `apps/desktop/electron-builder.config.cjs` | состав установщика и zip |
| `apps/desktop/build/installer.nsh`, `installed-entries.nsh` | режимы, задача сервера, страница удаления |
| `apps/desktop/installed-entries.cjs`, `third-party-notices.cjs` | список файлов для удаления, лицензии сторонних компонентов |
| `apps/desktop/src/main/install-mode.ts`, `data-root-pure.ts` | режим установки и папка `data` в работающей программе |
| `LICENSE.txt` | лицензия продукта ([решение 0015](../decisions/0015-licensing.md)) |
| `NOTICE.txt` | примечания к лицензии: сторонние компоненты, ответы ИИ, данные; не условия лицензии |

## Данные

Установщик пишет `<root>/install-mode.txt`; программа — всё под `<root>/data`.

## Тесты

`apps/desktop/src/main/installed-entries.test.ts` — список файлов для удаления;
`data-root-pure.test.ts`, `install-mode-pure.test.ts` — раскладка установленной программы.
Проверка «чистой машины» (проект `clean-machine` в `apps/desktop/playwright.config.ts`)
запускает установленную программу и идёт только под `D:\AECPilot-cleantest`.

## Ограничения и известный долг

- Сборка установщика — 30–60 минут (0.1.0: 45 минут); установка начисто — от 9 минут
  (517 с, замер T43.1) до 30 минут (1778 с, 0.1.0 на 2026-10-27, тот же диск под
  нагрузкой) — время зависит от диска и антивирусной проверки ~60 000 файлов.
- Установщик не подписан: Windows SmartScreen предупреждает при запуске.
- Только Windows x64; macOS и Linux — в разделе Later [TASKS](../TASKS.md).
