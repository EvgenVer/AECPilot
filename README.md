# AECPilot

Рабочее место инженера-проектировщика с агентом: проект объединяет рабочую папку,
подключённые папки исходных данных и агента, который отвечает на вопросы со ссылками на
документы, ведёт вики проекта и следит за новыми редакциями заданий.

An engineering workspace with an agent for building design: a project brings together a
working folder, connected source-data folders and an agent that answers questions with
citations, keeps the project wiki and notices new revisions.

## Пользователям / For users

- Быстрый старт: [docs/quickstart.ru.md](docs/quickstart.ru.md)
- Quickstart: [docs/quickstart.en.md](docs/quickstart.en.md)

Windows 10/11 x64. Установщик ставит всё в одну выбранную папку; установка начисто идёт
около 10 минут, дольше — на медленном диске. / Everything is installed into one folder you pick;
a fresh install takes about 10 minutes, longer on a slow disk.

## Разработчикам / For developers

Нужны Node.js с corepack (pnpm), `uv` и `git`.

```bash
corepack pnpm install
```

```bash
node runtime/setup.mjs
```

`setup.mjs` ставит ядро на пине и собирает обе среды поставки (`runtime/core`,
`runtime/mcp`) — подробности в [runtime/README.md](runtime/README.md).

| Команда | Что делает |
|---|---|
| `corepack pnpm dev` | приложение в режиме разработки (профиль `runtime/dev-profile`) |
| `corepack pnpm build` и `corepack pnpm app` | сборка и запуск из рабочей копии |
| `corepack pnpm test` | модульные тесты (vitest и pytest) |
| `corepack pnpm lint` | линтеры, типы, формат, аудит зависимостей |
| `corepack pnpm -C apps/desktop run dist:win` | установщик и zip в `apps/desktop/release` (~30–60 минут) |

Документы проекта — сайт в `docs/`: [что строим](docs/PRODUCT.md),
[архитектура](docs/ARCHITECTURE.md), [журнал работ](docs/TASKS.md),
[эксплуатация](docs/operations.md); правила работы агентов — [AGENTS.md](AGENTS.md).

## Лицензия / License

AECPilot — открытая программа под лицензией [MIT](LICENSE.txt): ею можно пользоваться,
копировать, менять и распространять, сохраняя уведомление об авторстве. Сторонние компоненты
распространяются по своим лицензиям — `THIRD-PARTY-NOTICES.txt` в папке программы. Выпуски
до 0.1.0 включительно остаются на прежних условиях.

AECPilot is open source under the [MIT license](LICENSE.txt). Third-party components keep
their own licenses — see `THIRD-PARTY-NOTICES.txt` in the program folder. Releases up to and
including 0.1.0 remain under the terms they were published with.
