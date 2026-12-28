// Перенос экрана донора не заканчивается сборкой (находка D-41).
//
// Экран может собираться и молча не работать, если зовёт член
// `window.hermesDesktop`, которого наш мост не отдаёт. Так было у `openExternal`
// (кнопка «войти», 3.19), у `selectPaths` («Файлы»/«Папка» в скрепке, 3.17), у
// `setNativeTheme` — там непроброшенный член приложение УБИЛ (D-42).
//
// ЧТО ЗАГЛУШКА УМЕЕТ И ЧЕГО НЕ УМЕЕТ. Непроброшенный член становится вызываемым
// прокси. Где их контракт обещает `Promise`, это честно: вызов отклоняется с
// именем члена. Где обещает булево, строку или объект-раздел — прокси истинен,
// и проверка возможности отвечает «есть» про то, чего нет. Где обещает `=> void`
// — промис оседает «функцией уборки» эффекта и роняет дерево; этот случай
// закрывает `void-members.test.ts`, первая половина решения.
//
// ЭТОТ ФАЙЛ — вторая половина, общий случай: список ЗОВОМЫХ членов против
// РЕАЛИЗОВАННЫХ, сделанный частью гейта. Два правила:
//
//   1. Снимок. Множество «зовут, но не отдаём» обязано совпасть с `UNBRIDGED`.
//      Новое имя означает, что перенесли экран и не решили про его члены.
//   2. Честный отказ. Член из этого множества, чей контракт НЕ обещает промис и
//      не является подпиской, обязан быть объявлен ОТСУТСТВУЮЩИМ в шиме —
//      заглушка на его форме соврала бы.
//
// Читаются три файла исходниками, а не импортами: их контракт и их дерево — чтобы
// проверка пережила перенос донора; наш шим — потому что он тянет за собой
// половину рендерера и в узловом тесте не поднимается.

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

const DONOR_DIR = join(__dirname, '..', 'donor')
const CONTRACT = join(DONOR_DIR, 'global.d.ts')
const SHIM = join(__dirname, 'hermes-desktop-shim.ts')

/** Члены, которые код донора зовёт, а наш мост не отдаёт.
 *
 * Имена без пояснений НАРОЧНО: пояснение пришлось бы выдумывать, а кто именно
 * зовёт каждый член — тест считает сам и печатает при расхождении. Все они
 * принадлежат поверхностям вне уже сделанных фаз; классификацию поверхностей
 * держит реестр паритета (AC9), у которого единица — экран. */
const UNBRIDGED = [
  // ── Открылись задачей 3E.28, когда детектор научился видеть псевдоним.
  // Пятнадцать имён, сгруппированы по ПОВЕРХНОСТИ: решение у поверхности одно
  // на всю группу.
  //
  // (1) Загрузчик ИХ десктопных плагинов (`contrib/runtime-loader.ts`) —
  // SPEC HX5, не берём. `readFileText` из этой группы снят (дефект D-127):
  // его зовёт и их просмотр файла в предпросмотре — поверхность, которую мы
  // взяли, — и непроброшенный он делал любой текстовый файл «недоступным».
  // Мост отдаёт его по правилу слежения, и загрузчик плагинов получает отказ.
  // `agentPluginsRoot` снят с пином 0.21.2 (3.B4): их загрузчик больше его
  // не зовёт — второй корень сканирования (плагины ядра) ушёл, десктопные
  // половины пакетов теперь материализует их главный процесс в единственный
  // корень `desktopPluginsRoot` (маркер `.hermes-package.json`).
  // `readDir` снят по той же причине (дефект D-208): его зовёт их дерево
  // файлов проекта в правой панели, и без него оно было «Недоступно».
  // `readPluginSource` и `watchDirectory` объявлены в шиме отсутствующими (T111): загрузчик
  // проверяет их наличие и без них читает через `readFileText` и опрашивает папку.
  // (2) Их установщик ядра (`desktop-install-overlay.tsx`) — ядро ставим мы
  // сами (фаза 1.7), их мастер не берём; рядом уже лежат `cancelBootstrap`,
  // `resetBootstrap`. `continueBootstrapLocal`, `onBootstrapEvent` и `repairBootstrap`
  // объявлены отсутствующими (T111): их экраны проверяют наличие.
  // (3) Их жизненный цикл бэкенда (`use-gateway-boot.ts`). Возможность у нас
  // ЕСТЬ, но другой дорогой: реестр паритета сводит их
  // `backend`/`backend-exit`/`boot-progress`/`bootstrap` к нашим
  // `gateway`/`setup`. Проброс дал бы вторую машинерию поверх первой.
  'getBootProgress',
  'onBackendExit',
  'onBootProgress',
  'onConnectionApplied',
  // `revalidateConnection` стоял здесь до v1.0.3: с ней донор проверяет его наличие
  // (`wake-recovery.ts`), и он объявлен отсутствующим в шиме (задача T123).
  // (4) УДАЛЕНИЕ И ПЕРЕИМЕНОВАНИЕ ФАЙЛОВ их деревом (`lib/desktop-fs.ts`).
  // Решение владельца 2026-09-09 по замечанию D-79: из трёх членов группы
  // проброшен ТОЛЬКО `writeTextFile` — у него есть живая цена на поверхности,
  // которую мы взяли (сохранение правки в их панели предпросмотра), и его
  // можно отдать по той же дисциплине, что запись файлов вообще: главный
  // процесс пишет лишь туда, что сам человеку показал (задача 3E.31,
  // `preview-write-pure.ts`). Эти двое остаются непроброшенными намеренно:
  // за ними стоит их дерево файлов, поверхность отдельная, и удаление —
  // возможность, которую не выдают заодно с сохранением. С задачи T111 они объявлены
  // в шиме отсутствующими, а не оставлены заглушке: `desktop-fs.ts` проверяет их
  // наличие и сам говорит «Rename/Delete is not available».
  // ── Найдены раньше, прямым обращением. `desktopPluginsRoot`, `fetchLinkTitle`,
  // `probeConnectionConfig`, `readFileDataUrlForAttach`, `sanitizeWorkspaceCwd` и
  // `writeClipboard` сняты задачей T111: донор проверяет их наличие — два проброшены
  // (`probeConnectionConfig`, `writeClipboard`), остальные объявлены отсутствующими.
  'cancelBootstrap',
  'onClosePreviewRequested',
  'onFoundInPage',
  'onOpenFindBarRequested',
  'onOpenFolderRequested',
  'onOpenUpdatesRequested',
  'onWindowStateChanged',
  // Четыре члена живой перезагрузки предпросмотра — `normalizePreviewTarget`,
  // `watchPreviewFile`, `stopPreviewFileWatch`, `onPreviewFileChanged` — сняты
  // отсюда задачей 3E.25: мост их отдаёт (решение владельца 2026-09-08 по
  // замечанию D-75).
  // `openDir` снят задачей T159: карточка папки в чате открывает её через `shell:reveal-path`.
  'readClipboard',
  'resetBootstrap',
  // `revealPath` снят задачей T72: мост его отдаёт (`shell:reveal-path`).
  // `setSecretStorageEncryption` снят задачей T20.8: их переключатель
  // шифрования секретов (SPEC HX20) убран из `gateway-settings.tsx` правкой [3].
  // Вернётся вызов — этот гейт упадёт как на новый непроброшенный член.
  // ── Приехало с пином 0.21.2 (задача 3.B4). У всех контракт — промис, то есть
  // заглушка отказывает честно; булевы и разделы той же версии объявлены
  // отсутствующими в шиме (`guestOnboardingEnabled`, `introReveal`,
  // `chatOnboarding`, `resolveFavicon`), а `localModelsEnabled` и
  // `capturePreview` проброшены.
  //
  // (5) Факты о машине для их онбординг-чата (`store/machine.ts`, SPEC HX26)
  // и подсказка языка ОС при незаданном `display.language` — у нас язык
  // интерфейса хранится своим клиентом (`shared/i18n/config-client.ts`) и
  // задан всегда, так что до этой ветки их `i18n/context.tsx` не доходит.
  'getMachineProfile',
  // (6) Пределы ПУЛА бэкендов сняты: в 0.23.0 донор убрал и стор, и ряд, и
  // сигнал (9) ниже (задача T52) — члены `getPoolLimits` / `setPoolLimits` их
  // код больше не зовёт.
  // (7) Сверка ИХ десктопных плагинов после установки (`plugins-tab.tsx`,
  // `plugin-install-modal.tsx`) — загрузчик их плагинов SPEC HX5, не берём;
  // `installDesktopPlugin` объявлен в шиме отсутствующим (задача T109),
  // `reconcileDesktopPlugins` — тоже (T111): его наличие проверяют.
  // (8) Их обновлятор (SPEC HX4): `relaunchApp` — перезапуск после подмены
  // бандла, `recycleBackend` — перезапуск бэкенда после того, как `hermes
  // update` сменил код под работающим процессом (ядро отвечает «Restart
  // required»). Ядро у нас двигается только пином, и подъём перезапускает
  // всё приложение; их кнопка на отказ показывает «restart failed».
  'recycleBackend',
  'relaunchApp',
  // ── Приехало с пином 0.21.5 (задача 3.B6). Контракт — промис или подписка,
  // заглушка отказывает честно; три члена той же версии с другой формой
  // объявлены отсутствующими в шиме (`hudModifier`, `screenshot`,
  // `windowControls`); `minimizeToTray` и `setF12ShortcutActive` подключены
  // задачей 3G.23.
  //
  // (9) `onPoolBackendRetiring` снят вместе с пулом в 0.23.0 — см. (6).
  // (10) Удаление ИХ десктопного плагина (`contrib/runtime-loader.ts`) — SPEC
  // HX5, группа (1); `removeDesktopPlugin` объявлен отсутствующим (T111).
  // (13) Приехало с пином 0.23.3 (задача T86): вход встроенного браузера настоящим
  // профилем браузера человека (`browser.use_real_profile`, `lib/preview-signins.ts`,
  // `store/preview.ts`) — его cookies переносятся в предпросмотр. Не берём: SPEC HX36
  // (решение владельца 2026-11-23, задача T89) — переключатель, окно согласия и
  // синхронизация при запуске сняты правкой [3] (`no-real-profile-signin.test.ts`);
  // `syncPreviewSignins` ушёл вместе с переключателем; `dropPreviewSigninsForProfile` и
  // `migratePreviewSigninsForProfile` проброшены в шиме (техдолг T88): удаление и
  // переименование профиля очищают его банку cookies предпросмотра целиком.
  // `onExternalOpenFailed` (11) и `onKeepAwakeOffer` (12), приехавшие с пином 0.22.2
  // (задача T20.7), стояли здесь до задач T42.2 и T42.1 (решение владельца 2026-10-19):
  // отказ ОС открыть ссылку и разовое предложение «не засыпать» проброшены в шиме.
  // `setPreviewGuestHidden` той же версии проброшен задачей T42.3.
  //
  // `onF12Shortcut` стоял здесь до задачи 3G.23 (D-146): F12 как назначаемая
  // клавиша подключена, член проброшен в шиме.
  //
  // ── Приехало с ядром v1.0.3 (задача T123). Все — промисы или подписки, заглушка
  // отвечает честно (отказ с именем члена / пустая отписка); не-промисы той же версии
  // объявлены отсутствующими в шиме (`requestCloudSignIn`, `cloudSignInDone`,
  // `presence`, `launchId`); `notifySupported`, `gatewayService` (T129) и `userDevice` (T132) проброшены.
  //
  // (14) Вход в Hermes Cloud из окна (`lib/cloud-signin.ts`) — SPEC HX3.
  'onCloudSignInRequested',
  'onCloudSignedIn',
  'takeCloudSignInRequest',
  // (15) Их выбор бэкенда для профиля (`sdk/profile-backend.ts`) и «принять десктопную
  // половину» плагина (`desktop-half-mismatch.tsx`): донор проверяет наличие, поэтому они
  // объявлены отсутствующими в шиме, а не стоят здесь.
  // (16) Их главный процесс перезапускает бэкенд обслуживаемого профиля после правки
  // (`store/served-agent-refresh.ts`, отказ гасится `.catch`): ядро у нас перезапускает main.
  'refreshServedProfile'
].sort()

/** Исходник без комментариев.
 *
 * Задача 3E.28: рассказ о члене — не вызов. У донора в `sdk/index.ts` лежит
 * фраза «into desktop.log via the renderer-console tap», и детектор псевдонимов
 * записал бы `log` в зовомые члены по одному упоминанию в пояснении. */
function code(source: string): string {
  // Не после `\`: конец регулярного выражения `/^https?:\/\//` — не комментарий; иначе
  // вырезался остаток строки вместе с `|| !window.hermesDesktop?.probeConnectionConfig`
  // (T111).
  return source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:\\])\/\/[^\n]*/g, '$1')
}

/** Каждый `.ts`/`.tsx` зоны донора, вместе с путём. */
function donorFiles(dir: string): { path: string; source: string }[] {
  const out: { path: string; source: string }[] = []

  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...donorFiles(full))
    else if (/\.tsx?$/.test(entry.name))
      out.push({ path: full, source: code(readFileSync(full, 'utf-8')) })
  }

  return out
}

/** Псевдонимы моста в одном файле: `const desktop = window.hermesDesktop`.
 *
 * Задача 3E.28 (замечание D-76, оно же слепое пятно D-63). Детектор искал
 * буквальное `hermesDesktop.имя` и не видел ничего, что зовут через переменную,
 * — а таких присваиваний в зоне 93. Из-за этого `openPreviewInBrowser` не попал
 * в «зовут, но не отдаём», хотя кнопка «в браузере» отвечала отказом.
 *
 * ПОДОБЪЕКТЫ ИСКЛЮЧЕНЫ ЛОВУШКОЙ ЛУКАХЕДА, и это половина работы: у донора
 * полно строк вида `const api = window.hermesDesktop?.api`, и без неё детектор
 * приписывал мосту листья чужих разделов — `get`, `set`, `run`, `close`, даже
 * `readAsDataURL` от `FileReader`, попавшего под то же имя. Замер: 66 «скрытых»
 * имён шума против 25 настоящих. Разделы первого уровня (`api`, `settings`,
 * `terminal`, `zoom`) детектор и так видит прямым обращением — единицей учёта
 * остаётся член моста, а не лист внутри раздела. */
function bridgeAliases(source: string): string[] {
  const direct = [
    ...source.matchAll(
      /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=;\n]+)?=\s*window\.hermesDesktop!?(?![\w$?.!])/g
    )
  ].map((match) => match[1])

  return [...new Set(direct)]
}

/** Имена, снятые деструктуризацией: `const { openExternal } = window.hermesDesktop`.
 * Берётся имя ЧЛЕНА (до двоеточия), а не местное — переименование не должно
 * прятать вызов. */
function destructuredMembers(source: string): string[] {
  const out: string[] = []

  for (const match of source.matchAll(
    /(?:const|let|var)\s*\{([^}]*)\}\s*=\s*window\.hermesDesktop\b/g
  )) {
    for (const part of match[1].split(',')) {
      const name = part.split(':')[0].split('=')[0].trim()
      if (/^[A-Za-z_$][\w$]*$/.test(name)) out.push(name)
    }
  }

  return out
}

/** Имя члена → файлы, которые его зовут. Обращения через тип
 * (`Window['hermesDesktop']`) сюда не попадают: там нет точки после имени. */
function calledMembers(): Map<string, string[]> {
  const found = new Map<string, string[]>()

  const remember = (name: string, path: string): void => {
    const callers = found.get(name) ?? []
    if (!callers.includes(path)) callers.push(path)
    found.set(name, callers)
  }

  for (const file of donorFiles(DONOR_DIR)) {
    for (const match of file.source.matchAll(/hermesDesktop\??\.([A-Za-z_$][\w$]*)/g)) {
      remember(match[1], file.path)
    }

    for (const alias of bridgeAliases(file.source)) {
      // Точка ПЕРЕД псевдонимом запрещена: в зоне лежит
      // `Symbol.for('hermes.desktop.gatewayRegistryState')`, и по границе слова
      // детектор принял бы кусок строкового ключа за вызов `desktop.<член>`.
      for (const match of file.source.matchAll(
        new RegExp('(?<![\\w$.])' + alias + '\\??\\.([A-Za-z_$][\\w$]*)', 'g')
      )) {
        remember(match[1], file.path)
      }
    }

    for (const name of destructuredMembers(file.source)) remember(name, file.path)
  }

  return found
}

/** Члены, наличие которых код донора ПРОВЕРЯЕТ: обращение к члену, которое не вызов
 * и не шаг внутрь раздела — `if (!desktop.trashPath)`, `typeof desktop.x !== 'function'`,
 * `window.hermesDesktop?.a ?? window.hermesDesktop?.b`, `const probe = desktop?.x`.
 *
 * Задача T111 (техдолг T109). Такой член заглушка обманывает при ЛЮБОЙ форме в
 * контракте, даже промисе: проверка видит прокси — «есть», и донор не идёт своей
 * дорогой без моста, а зовёт член и получает отказ. Так молчала установка плагина
 * (`probePluginRepo`), так «Копировать путь» всегда отказывал (`writeClipboard`). */
function presenceCheckedMembers(): Map<string, string[]> {
  const found = new Map<string, string[]>()

  for (const file of donorFiles(DONOR_DIR)) {
    const heads = [
      'window\\.hermesDesktop',
      ...bridgeAliases(file.source).map((alias) => '(?<![\\w$.])' + alias)
    ]
    for (const head of heads) {
      for (const match of file.source.matchAll(
        new RegExp(head + '(?:\\?\\.|!\\.|\\.)([A-Za-z_$][\\w$]*)(?=([\\s\\S]{0,4}))', 'g')
      )) {
        const after = match[2]
        // Вызов (`x(`, `x?.(`, `x!(`) или шаг в раздел (`x.y`, `x?.y`) — не проверка.
        if (/^\s*(?:\?\.|!)?\(/.test(after) || /^\s*!?\??\.[A-Za-z_$]/.test(after)) continue
        const callers = found.get(match[1]) ?? []
        if (!callers.includes(file.path)) callers.push(file.path)
        found.set(match[1], callers)
      }
    }
  }

  return found
}

/** Ключи `IMPLEMENTED` в шиме — и методы (`name(`, `async name(`, `name<T>(`),
 * и значения (`name:`), включая объявленные отсутствующими. */
function shimMembers(): { declared: Set<string>; absent: Set<string> } {
  const shim = readFileSync(SHIM, 'utf-8')
  const start = shim.indexOf('{', shim.indexOf('const IMPLEMENTED'))
  let depth = 0
  let body = ''

  for (let index = start; index < shim.length; index += 1) {
    if (shim[index] === '{') depth += 1
    else if (shim[index] === '}') {
      depth -= 1
      if (depth === 0) {
        body = shim.slice(start, index)
        break
      }
    }
  }

  if (!body) throw new Error('не нашёлся блок IMPLEMENTED в hermes-desktop-shim.ts')

  const declared = new Set<string>()
  const absent = new Set<string>()

  for (const match of body.matchAll(/^ {2}(?:async )?([A-Za-z_$][\w$]*)\??\s*([<(:])(.*)$/gm)) {
    declared.add(match[1])
    if (match[2] === ':' && match[3].trim().startsWith('undefined')) absent.add(match[1])
  }

  return { declared, absent }
}

/** Объявление члена в ИХ контракте — от строки имени до следующего ЧЛЕНА того
 * же отступа.
 *
 * Границей служит начало следующего члена, а не любая непробельная строка того
 * же отступа: у многострочной подписи закрывающая скобка стоит на этом же
 * отступе (`      }) => Promise<HermesConnection>`), и по ней блок обрывался
 * ровно перед типом возврата — то есть промис читался как «не промис». Первый
 * же прогон гейта это и показал. */
function declarationOf(contract: string, name: string): string {
  const lines = contract.split(/\r?\n/)
  const head = lines.findIndex((line) => new RegExp(`^ {6}${name}\\??:`).test(line))
  if (head < 0) return ''

  const rest = lines.slice(head + 1).findIndex((line) => /^ {6}[A-Za-z_$][\w$]*\??:/.test(line))
  return lines.slice(head, rest < 0 ? undefined : head + 1 + rest).join('\n')
}

/** Умеет ли заглушка ответить на этот член честно.
 *
 * Промис — да: вызов отклоняется с именем члена. Подписка `on…` — да: заглушка
 * отдаёт пустую «отписку», и их код спокойно её зовёт.
 *
 * РАЗДЕЛ (`name: { … }`) — НЕТ, даже если внутри одни промисы: врёт не вызов
 * листа, а САМО НАЛИЧИЕ раздела. `Boolean(window.hermesDesktop?.terminal)` с
 * прокси отвечает «да», и экран рисует возможность, которой нет. Смотреть
 * поэтому надо первую строку объявления, а не весь блок.
 *
 * Всё остальное — тоже нет: прокси истинен там, где ждут булево или строку. */
function canFailHonestly(declaration: string, name: string): boolean {
  // Именно `имя: {`, а не любая строка, кончающаяся скобкой: у функции с
  // объектным доводом первая строка тоже ей кончается (`(payload: {`), и
  // такая подпись — обычный промис, а не раздел.
  if (/^ *[A-Za-z_$][\w$]*\??:\s*\{\s*$/.test(declaration.split('\n', 1)[0])) return false
  if (/=>\s*Promise</.test(declaration)) return true
  return /^on[A-Z]/.test(name) && /=>\s*\(\)\s*=>\s*void/.test(declaration)
}

describe('члены их моста против реализованных (находка D-41)', () => {
  const called = calledMembers()
  const { declared, absent } = shimMembers()
  const unbridged = [...called.keys()].filter((name) => !declared.has(name)).sort()

  it('обе стороны вообще прочитались — иначе проверка пустая', () => {
    expect(called.size, 'зона донора зовёт мост').toBeGreaterThan(50)
    expect(declared.size, 'шим что-то объявляет').toBeGreaterThan(30)
  })

  it('список непроброшенных членов не изменился молча', () => {
    const appeared = unbridged.filter((name) => !UNBRIDGED.includes(name))
    const gone = UNBRIDGED.filter((name) => !unbridged.includes(name))

    expect(
      appeared.map((name) => `${name} ← ${(called.get(name) ?? []).join(', ')}`),
      'перенесли экран и не решили про его члены: пробросить, объявить отсутствующим или внести в UNBRIDGED'
    ).toEqual([])

    expect(gone, 'член проброшен или больше не зовётся — убрать из UNBRIDGED').toEqual([])
  })

  it('член, на форме которого заглушка соврала бы, объявлен отсутствующим', () => {
    const contract = readFileSync(CONTRACT, 'utf-8')
    const lying = unbridged.filter((name) => {
      if (absent.has(name)) return false
      const declaration = declarationOf(contract, name)
      return declaration !== '' && !canFailHonestly(declaration, name)
    })

    expect(
      lying,
      'их контракт обещает здесь не промис — заглушка отдаст истинный прокси вместо булева, строки или отсутствующего раздела; объявить `<член>: undefined` в IMPLEMENTED'
    ).toEqual([])
  })

  it('член, наличие которого донор проверяет, проброшен или объявлен отсутствующим (T111)', () => {
    const checked = presenceCheckedMembers()
    expect(checked.has('writeClipboard'), 'детектор видит `if (!window.hermesDesktop?.x)`').toBe(
      true
    )
    const lying = [...checked.keys()]
      .filter((name) => !declared.has(name))
      .sort()
      .map((name) => `${name} ← ${(checked.get(name) ?? []).join(', ')}`)

    expect(
      lying,
      'донор проверяет наличие члена, а заглушка отвечает «есть» и затем отказывает: пробросить или объявить `<член>: undefined` в IMPLEMENTED, чтобы донор пошёл своей дорогой без моста'
    ).toEqual([])
  })
})
