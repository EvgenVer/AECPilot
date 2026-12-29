# Разбор контракта ядра 1.0.3 → 1.1.2 (задача T146)

Слепок `hermes-1.1.2.json` снят 2026-12-28 с реестра установленного дерева `d8778557`
(`node runtime/contract-snapshot.mjs`): методов 277 в 119 модулях (было 268 в 113), маршрутов 376
(было 360), событий 47 (было 46), дефолтов конфига 1023 (было 1009), маркеров чекпойнтов 9.
Сравнение — `node runtime/contract-diff.mjs runtime/contracts/hermes-1.0.3.json
runtime/contracts/hermes-1.1.2.json`: сломалось 7, появилось 48, молча сменило 74. Решение —
[0031](../../docs/decisions/0031-core-1-1-2.md).

## 1. Сломалось — 7, нас не касается ни одно

| Что | Почему не касается |
|---|---|
| маршрут `POST /api/chat/image-upload` | заменён методами `media.attach` и `media.attach_bytes`; звало только окно донора, его код пришёл с переносом (T147) |
| маршрут `POST /api/pool/claim` | облако, HX3; был у нас под запретом, запрет снят вместе с маршрутом |
| умолчания `compression.in_place`, `compression.micro_compact*` (три), `display.file_mutation_verifier` | мы их не писали; ядро теперь решает само |

## 2. Наши методы с изменившимся телом — 3

| Метод | Что изменилось | Нас касается? |
|---|---|---|
| `model.options` | тело выросло, ответ того же вида | нет |
| `prompt.submit` | необязательное поле `surface` | пока не шлём; решается в T150 |
| `reload.mcp` | разбор параметра переехал в модель; `confirm` по-прежнему `false` | нет: ответы прежние (`confirm_required`, `cancelled`, `reloaded`) |

«Исчезнувшие умолчания» `reload.mcp.confirm`, `groups.list.offset`, `session.close.session_id` —
ложная тревога сравнения: значения по умолчанию теперь стоят в моделях параметров.

## 3. Тихо сменившиеся умолчания — решения

| Ключ | Было → стало | Решение |
|---|---|---|
| `goals.max_turns` | 20 → 250 | **у нас 20** (`agent-defaults-pure.ts`): 250 ходов без человека — это деньги |
| `display.prompt_suggestions` | новый, `true` | **у нас `false`**: подсказка следующего сообщения — отдельный запрос к модели после каждого ответа; включается в настройках |
| `plugins.auto_apply` | `false` → `true` | **у нас `false`**, закреплено ещё в 0.3 |
| `lsp.enabled` | `true` → `false` | как у ядра |
| `lsp.install_strategy` | `auto` → `manual` | как у ядра |
| `cron.proactive` | новый, `true` | как у ядра: агент предлагает расписание, включает человек |
| `approvals.shared_chat_always`, `approvals.tools`, `agent.offline_wait_minutes`, `fallback.on_usage_window` | новые | как у ядра; экраны — T149 и T150 |
| `model_catalog.url` | другой адрес того же каталога | как у ядра |
| `voice.*`, `webapp.*`, `terminal.ssh_*` | — | не берём (HX19, HX33, машины по SSH) |

Отложенный список инструментов ядра не изменился: `CORE_DEFERRED_TOOLS` прежний.

## 4. Новое, что закрыто в мосте окна

| Что | Почему |
|---|---|
| `POST /api/ops/transfer/pack`, `…/pack/discard`, `…/profiles`, `…/profiles/undo` | перенос агентов в Hermes Cloud, HX3 |
| `POST /api/webapp/experiments/evaluate` | эксперименты Nous, HX31 |
| `/api/gateway-connections` целиком | запись с новым полем `agentExec` даёт агенту терминал на другой машине в обход нашего согласия, HX41 (проверка T146) |

Проверку обновления ядра (`GET /api/hermes/update/check`, запрос к GitHub) окно больше не зовёт:
версию показывает по `/api/status`. Открыты, потому что входят в 0.4 (выгрузка отчёта —
только для файла самого проекта: ядро пишет рядом с ним и о папках источников не знает): `/api/fs/export-report`,
`/api/memory/pending/*`, `/api/cron/jobs/paused/*`, учётные записи провайдера, `approval.save_rule`.

Ещё пять новых методов окно может вызвать, отдельного запрета на них нет: `groups.peer.seat` и
`groups.peer.reachable` (участники общих комнат на других машинах), `media.attach` и
`media.attach_bytes` (вложения чата), `projects.set_agents` (список агентов проекта ядра).
Из вызовов `cli.exec` с проверки 0.4 проходят только три команды диалогов специалиста.

## 5. Модули ядра

Все места, за которые держится наш код (`sources_guard.py`, `execution-boundary.mjs`, пробы),
остались на своих путях. `gateway/config.py` читает флаги через `_gateway_bool` вместо
`_coerce_bool`: выключатель `stt_enabled` в `gateway.json` действует как прежде.
Метаданные пакета ядра сообщают 1.0.6 — так у авторов; версию держит коммит.

## 6. Плагины и зависимости

Официальные плагины — коммит `efc918ec`: `advanced-delegation` 1.3.0, `google` 1.2.0,
`teams-pipeline` 0.2.3. Новая зависимость `quickjs-ng` 0.18.0.2 — лицензия MIT.

## 7. Доступ агента к этому компьютеру

Протокол `device.*` ядра прежний, объявление нашего главного процесса принимается. Окно донора
перешло на свою схему согласия; у нас остаётся своя (выключено, три режима, защита источников):
`aec/user-device/`.

## 8. Что показал прогон проб на живом ядре

Бесплатные пробы `runtime/*-probe.mjs` прогнаны 2026-12-28, каждая на своей копии `e2e-profile`.
Зелёные все, кроме трёх:

- `a2a-push` — известная особенность подписи, как на 0.23.3 и 1.0.3;
- `mcp-health` — нужны папка проекта и платный ход; не проверено;
- `group-owner` — часть с одним ядром проходит. Часть «`serve` и рядом отдельный `gateway run`»
  дважды не дождалась `groups.list` и `groups.create` за 60 секунд. Продукт два ядра рядом не
  запускает с T53 (`main/core-gateway.ts` держит один шлюз), поэтому причина не выяснялась.

Не запускались, потому что вызывают платную модель или требуют своего окружения:
`cron-continuity`, `delegate`, `kanban`, `mcp-project-switch`, `memory-store-access`,
`memory-tools`, `memory-autowrite`, `single-gateway`, `revit-mcp-live`, `secret-filter-guard`.
