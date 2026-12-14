# Разбор контракта ядра 0.23.3 → 1.0.3 (задача T122)

Слепок `hermes-1.0.3.json` снят 2026-12-13 с реестра установленного дерева `0d114645`
(`node runtime/contract-snapshot.mjs`, формат 4): методов 268 в 113 модулях (было 263 в 105),
маршрутов 360 (было 335), событий 46, дефолтов конфига 1009 (было 970), маркеров чекпойнтов 9.
Сравнение — `node runtime/contract-diff.mjs runtime/contracts/hermes-0.23.3.json
runtime/contracts/hermes-1.0.3.json`: сломалось 6, появилось 72, молча сменило 75. Тела наших
методов сверены по отдельному клону без содержимого файлов (`v0.23.3` / `v1.0.3`), закреплённое
`runtime/.hermes-src` не трогалось. Решение — [0029](../../docs/decisions/0029-core-1-0-3.md).

## 1. Сломалось — 6, нас не касается ни одно

| Что | Почему не касается |
|---|---|
| маршрут `POST /api/mcp/servers/{name}/auth` | переименован в `{name:path}` (имя сервера может содержать `/`); путь тот же, зовёт только окно донора — его код приходит с переносом (T123) |
| умолчание `display.platforms.wecom.streaming` | WeCom — китайский мессенджер, в поставку не кладём |
| зависимости `alibabacloud-dingtalk`, `dingtalk-stream` | DingTalk ушёл в плагин; не берём |
| зависимость `playwright` (extra `google-meet`) | Google Meet ушёл в плагин; не берём |
| событие `voice.interrupted` | живой голос — HX19 |

## 2. Наши методы с изменившимся телом — 5

| Метод | Что изменилось | Нас касается? |
|---|---|---|
| `command.dispatch` | переименованная команда отвечает подсказкой и ничего не запускает | нет |
| `model.options` | новый необязательный `picker_usage` | нет — не шлём, поведение прежнее |
| `prompt.submit` | импорты из новых пакетов (`speech/`, `bots/`), поле `voice_aside` живого голоса, `user_device_sidecar.note` — компьютер отправившего сокета становится «устройством» чата | нет: наш главный процесс устройство не объявляет, значит команды агента на этом компьютере не выполняются (доступ выключен, UR73; включается только в T132) |
| `reload.mcp` | перестроен вокруг пакета `tools/mcp/` | нет — ответ тот же (`mcp-health-probe`, раздел 8) |
| `session.resume` | YOLO восстанавливается из `approval.yolo` | нет |

## 3. Тихо сменившиеся умолчания — решения

| Ключ | Было → стало | Решение |
|---|---|---|
| `delegation.max_iterations` | 250 → `null` (без предела) | **у нас 250** — `CORE_OPT_OUTS` в `agent-defaults-pure.ts`, пишется, только когда ключа нет; человек может понизить или снять (UR71) |
| `compression.prepare_ahead` | `false` → `true` | берём как у ядра (решение владельца 2026-12-13): сводка для сжатия готовится заранее основной моделью |
| `compression.codex_responses_native` | `false` → `"auto"` | берём: на подписке ChatGPT сжимает сервер провайдера |
| `tools.tool_search.defer` | без `manage_connections` | ядро вернуло инструмент подключений в каждый запрос (их замер `evals/core_tool_deferral`). Наш список пишется целиком: `CORE_DEFERRED_TOOLS` следует за ядром, прежний список 0.23.3 — в `PREVIOUS_DEFERRED_TOOLS`, профили обновятся |
| новый `skills.index_desc_limit` | 60 | **у нас 450**: модель видит первые 60 символов описания навыка, а наши — до 429 (`aec-lira`); описания встроенных навыков ядра короче 60, рост запроса около тысячи символов. Тест сверяет длину наших описаний с пределом |
| `moa.presets.default.reference_models` | `gpt-5.5` → `gpt-6.1-sol` | смесь моделей у нас не настроена |
| `tts.openai.voice`, `voice.*` (30 новых) | — | голос, HX19 |
| новые `gateway.api_port` (0), `approvals.approvers_only` (`false`), `display.answer_wrap`, `display.program_*`, `onboarding.step`, `plugins.mcp_tools`, `x_search.provider` | — | безопасные умолчания ядра; `plugins.mcp_tools` — включение отдельных инструментов MCP, берём с их экраном |
| зависимость `av` | 18.1.0 → 18.1.1 | ядро само закрепило исправленный PyAV: наша замена (`uv-overrides.txt`, `av-lock.txt`, T59) снята; сборка остановится, если ядро снова закрепит отозванную 18.1.0 (`stage_core.py::refuse_yanked_av`) |

## 4. Новое, что закрыто в мосте окна

Окно 1.0 ходит к ядру тем же проходом RPC и REST (`gateway-passthrough-pure.ts`). Новое, что
относится к исключённому, закрыто сразу, до переноса окна:

| Что | Почему |
|---|---|
| `/api/cloud/*` (машины и агенты Hermes Cloud), `POST /api/pool/claim` | HX3 |
| `POST /api/hermes/update/channel` (Stable / Canary / Main) | наш канал обновлений (HX4) |
| `POST /api/desktop-plugins/adopt` | «половинка» плагина для их окна, HX5 |
| `POST /api/gateway/migrate/backends/apply`, `…/restore` | перенос служб прежних установок Hermes — к нашей установке не относится |
| методы `shared_metrics.desktop_connections`, `shared_metrics.desktop_long_frames` | счётчики для Nous, HX31 |

Остаются открытыми, потому что входят в 0.3: `GET /api/hermes/update/active-work` («обновление
ждёт работу»), `PUT /api/mcp/servers/{name}/tools` (инструменты MCP по одному), `GET
/api/config/issues` (ошибки настроек при запуске), `POST /api/messaging/catalog/{name}/install`
(установка канала из каталога — тот же путь, что установки на странице плагинов). Голосовые
`GET /api/audio/voice-live/gemini/models`, ссылки GitHub и Linear (`/api/git/github-pr`,
`/api/linear/issue`) не вызывает наш вид окна — решаются при переносе донора (T123).

## 5. Переехавшие модули ядра — наши импорты

Ядро 1.0 разложило `tools/` по пакетам (`approval/`, `tools/mcp/`, `speech/`, `browser/`,
`terminal_backends/`, `agent/subagents/`, `bots/`). На старых путях оставлены прокладки, но не
везде. Наш код переведён на новые пути:

| Где | Было | Стало |
|---|---|---|
| `plugins/aec_secret_filter/sources_guard.py` (запрет записи в источники) | `tools.file_tools_paths._resolve_path_for_task` | `terminal_backends.workspace_paths`; старый путь — запасной |
| `runtime/execution-boundary.mjs` | `tools.approval`, `tools.approval_context` | `approval.detection.patterns`, `approval.context` |
| пробы MCP | `tools.mcp_tool*`, `tools.approval_prompt`, `agent.tool_progress_relay` | `tools.mcp.manager`, `tools.mcp.models` (`get_runtime_store`), `tools.mcp.transport`, `approval.prompt`, `tools.context` |
| `browser-probe`, `delegation-routes-probe` | `tools.browser_session_lifecycle`, `tools.delegate_tool_routes` | `browser.session_lifecycle`, `agent.subagents.routes` |
| `eval/dictation_bench.py` | `tools.transcription_*`, `tools.stt_lease`, `tools.voice_mode` | `speech.transcription.*`, `speech.voice.mode` |

## 6. Ушло из ядра в официальные плагины

Gemini (`google` 1.1.0) и сводки встреч Teams (`teams-pipeline` 0.2.2) ядро 1.0 вынесло в
официальные плагины; ядро само ставит `google` из сети при старте (`hermes_cli/default_plugins.py`).
У нас самоустановка закрыта (`security.allow_lazy_installs: false`), оба плагина едут в поставке
вместе с `advanced-delegation` 1.2.1: один разреженный клон `hermes-official-plugins` на коммите
`b39209a8`, который каталог ядра называет для `google` (для двух других каталог называет
`a2cd37a6`, их деревья на `b39209a8` не изменились). Главный процесс копирует их в каждый
профиль (`register-official-plugins.mjs`); папка плагина в профиле для ядра значит «плагин уже
есть», и за ним в сеть оно не ходит. `google` загружается поставщиком моделей без включения,
`teams-pipeline` лежит выключенным, как у Hermes (не входит в их умолчания).

## 7. Доступ агента к этому компьютеру

С 1.0.1 окно Hermes включает «работу на этом компьютере» каждому агенту («спрашивать каждый
раз»). Это делает их главный процесс Electron (`apps/desktop/electron/user-device/`), а не ядро:
ядро выполняет команды на компьютере окна, только когда соединение объявило устройство. Наш
главный процесс его не объявляет — под окном 0.2 доступ выключен. Режимы и умолчание «выключено»
— в T132 (UR73, решение 0030).

## 8. Что показал прогон проб на живом ядре

Все бесплатные пробы `runtime/*-probe.*` прогнаны 2026-12-13, каждая на своей временной копии
`e2e-profile`. Слепок контракта этого не показывал: он читает реестр методов, а не то, какой
сервер их отдаёт.

- **`hermes serve` отвечает протоколом шлюза.** С 1.0 веб-сокет `serve` обслуживает
  `gateway/session_controls.py::AuthorityConnection` — тот же «канонический» протокол, что и
  единый шлюз. Методов старого протокола окна там нет: `session.title`, `session.delete`,
  `clipboard.paste`, `learning.*` отвечают «unknown method» (-32601); вопросы окну приходят с id
  `relay-prompt-…`, ответ без верного «поколения» — `stale_generation`. Наш старый провод
  (режим «сервер», подключение к удалённому ядру и по SSH) на ядре 1.0 так не работает; его
  заменяет T131 (вход по SSH и билеты шлюза, решение 0030). Пробы старого провода —
  `canonical-chat`, `server-requests`, `session-events` — переносятся на шлюз там же.
- **`source` у `session.create` — только из словаря ядра.** Ключи параметров проверяются по
  контракту (`canonical_param_problems`), и `aecpilot-desktop` получает `invalid_params`.
  Главный процесс теперь шлёт `gui`, как окно Hermes (`core-gateway-pure.ts::sessionSource`);
  пробы — тоже.
- **Мёртвые каналы окна убраны.** `attach:pick`, `attach:paste` и `learning:*` главного процесса
  остались от окна до донора: нынешнее окно ходит в REST, а методов, которые они звали, в 1.0
  нет.
- **MCP: на недоверенном сервере спрашивается и чтение.** `trust: untrusted` теперь
  игнорирует `readOnlyHint` (`tools/mcp/policy.py::_tool_is_read_only`). Наши серверы и
  серверы, добавленные окном MCP, `trust` не пишут — ядро считает их доверенными, поведение
  продукта прежнее (решение 0020). Пробы `mcp-features` и `revit-mcp` учитывают новое правило.
- **Кэш зависимостей под Windows — архив `uv-cache.hpkg`.** Их сборщик требует архив вместо
  папки; часть чистых пакетов (`openai`, `cdp_use`) тоже лежит в `.hpkg`. `stage_core.py`
  повторяет их шаги, учёт версий payload читает `.dist-info` внутри архивов, установщик кэш
  по-прежнему не берёт.
- **Ядро само «переселяет» профиль, если ему не запрещено.** `google` и `mem0` в 1.0 — плагины
  каталога; на профиле без них и без `security.allow_lazy_installs: false` ядро при первом ходе
  скачивает оба плагина и ставит их зависимости (замер: 2,5 минуты до ответа, подагент в такой
  копии зависал). Приложение при старте ставит свои копии и запрет — этого не бывает; пробы
  теперь готовят копию тем же путём (`runtime/probe-profile.mjs::prepareProbeProfile`), и
  `delegate` с `mcp-project-switch` на ней зелёные.
- **Ответ MCP-инструмента в событии обёрнут ещё раз** (`{"result": "<json>"}`). Наш код ищет в
  нём подстроку (`memory-notice-pure.ts`) — обёртка не мешает; проба `mcp-project-switch`
  сравнивала id в кавычках и поправлена.
- **`workbench-core`** запускается только тестом `core-probe.test.ts` (ему нужен сервер задач), в
  общем прогоне без окружения не считается; `a2a-push` — известная особенность подписи, как на
  0.23.3; `secret-filter-guard` и `skill-copy` требуют своего окружения.
