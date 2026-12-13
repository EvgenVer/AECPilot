# Журнал решений

Одна страница — одно утверждённое владельцем решение с реальными альтернативами. Сводная
таблица — [ARCHITECTURE.md](../ARCHITECTURE.md) §Decision log; полное обоснование и замеры —
[plan-details.md](../plan-details.md).

| # | Решение |
|---|---|
| [0001](0001-core-without-fork.md) | Ядро hermes-agent без форка, через шлюз, пин по SHA из git |
| [0002](0002-donor-ui-in-our-shell.md) | Код Hermes Desktop внутри нашей оболочки |
| [0003](0003-desktop-stack.md) | Electron + React + TypeScript; Python-слой на uv |
| [0004](0004-files-first-storage.md) | Хранилище files-first: vault, SQLite FTS5, NanoVectorDB LightRAG |
| [0005](0005-two-tier-indexing.md) | Индексация в два уровня; текстовый слой раньше распознавания |
| [0006](0006-memory-mem0.md) | Память: записка ядра + Mem0 локально |
| [0007](0007-roster-donor-plugin.md) | Роестр специалистов: перенос их плагина, наш `aec-roster` поверх |
| [0008](0008-server-client-profiles.md) | Режимы «сервер / клиент» и SSH-туннель |
| [0009](0009-single-install-directory.md) | Всё в одном каталоге установки |
| [0010](0010-packaging-nsis-payload.md) | Упаковка: NSIS + zip, PM-payload ядра, свой Python для MCP |
| [0011](0011-schedule-tick-in-main.md) | Тик расписаний — в главном процессе |
| [0012](0012-core-0-22-2.md) | Подъём ядра на 0.22.2 |
| [0013](0013-user-chosen-provider.md) | Провайдера моделей выбирает пользователь |
| [0014](0014-credentials-storage.md) | Хранение учётных данных по типу |
| [0015](0015-licensing.md) | Лицензия продукта и правила лицензий зависимостей (лицензия продукта заменена 0028) |
| [0016](0016-core-0-23-0.md) | Версия 0.2: подъём ядра на v0.23.0 |
| [0017](0017-single-gateway.md) | Один шлюз ядра, как у Hermes |
| [0018](0018-lira-update-feed.md) | Обновления Lira Support — своей лентой (заменено 0027) |
| [0019](0019-documents-environment.md) | Библиотеки документов — отдельным окружением |
| [0020](0020-revit-write-rule.md) | Запись в модель Revit: правило агента, а не вопрос программы |
| [0021](0021-index-providers-split.md) | Эмбеддинги и модель разбора от разных провайдеров, локально и по подписке |
| [0022](0022-local-embeddings-process.md) | Локальная модель эмбеддингов: процесс ведёт приложение, модель — в своей папке |
| [0023](0023-core-0-23-3.md) | Подъём ядра на v0.23.3 до диктовки |
| [0024](0024-dictation-delivery.md) | Диктовка в поставке: turbo, пакеты распознавания, GPL-части `av` |
| [0025](0025-tasks-canvases-module.md) | Задачи, Гант и холсты: служба в главном процессе, отдельные окна, dotpm копией, Excalidraw 0.18.1 |
| [0026](0026-index-on-disk.md) | Индекс на диске: sqlite-vec и хранилища LightRAG на SQLite |
| [0027](0027-lira-separate-server.md) | Lira Support — отдельный сервер, подключается как сервер Revit |
| [0028](0028-delivery-0-2-mit.md) | Поставка 0.2: выпуск, проверки, обновление zip; лицензия MIT; свой значок |
| [0029](0029-core-1-0-3.md) | Версия 0.3: ядро v1.0.3, новый вид окна — единственный |
