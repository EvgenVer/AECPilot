import { defineConfig } from 'electron-vite'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

// REACT COMPILER (задача 3E.16, решение владельца 2026-09-09). Повторяем ИХ
// сборочную оптимизацию, потому что их перенесённые тесты на неё рассчитаны:
// `profile-config.tsx` зовёт `host.getGateway()` в ТЕЛЕ рендера, React проходит
// тело дважды, и без компилятора счётчик их теста получает 2 вместо 1 — из-за
// этого файл год стоял снятым с прогона (см. `vitest.config.ts`).
//
// ПУТЬ ДРУГОЙ, РЕЗУЛЬТАТ ТОТ ЖЕ. У донора компилятор подключён отдельным
// `@rolldown/plugin-babel` с `reactCompilerPreset()`; нам он недоступен — его peer
// требует vite ^8 и rolldown, у нас 7.3.6 (замерено веттингом 2026-09-08). Тот же
// babel-плагин включается параметром самого react-плагина.
//
// ЦЕНА ЗАМЕРЕНА ВСТРЕЧНО — одной и той же командой подряд (2026-09-09):
// сборка рендерера 55,6 с без компилятора против 2 м 52 с (172 с) с ним, то есть
// ВТРОЕ. Прежняя запись «114,8 с → 195 с» сравнивала холодную сборку с тёплой и
// потому занижала разницу; встречный замер её исправляет. Повторный замер того
// же дня дал 4 м 55 с — цифра плавает от загрузки машины, твёрдо в ней только
// направление: с компилятором сборка втрое дольше и хуже.
//
// ФИЛЬТР ДОНОРА ЗДЕСЬ НЕ ПОВТОРИТЬ, И ЭТО НЕ ЛЕНЬ. Донор сужает проход babel
// фильтром ПО СОДЕРЖИМОМУ файла (есть ли в нём JSX или импорт react) — у их
// `@rolldown/plugin-babel` такая точка есть. У `@vitejs/plugin-react` сужение
// только ПО ПУТИ (`include`/`exclude`), а по пути этого не узнать: их хуки лежат
// в `.ts` без JSX (`app/session/hooks/use-route-resume.ts` — импорт react и ни
// одного тега), и отбор по расширению сменил бы СЕМАНТИКУ, а не только время.
// Повторять их фильтр своим плагином — писать сборочный код ради ускорения,
// которого никто не мерил. Цена записана; решение о ней — владельца.
/** Их react-плагин с компилятором. Экспортируется, чтобы проект донора в
 *  `vitest.config.ts` брал РОВНО этот плагин: их код собирается в одной семантике
 *  мемоизации и здесь, и в сборке, а не в двух разных копиях настройки. */
export const reactWithCompiler = (): ReturnType<typeof react> =>
  react({ babel: { plugins: [['babel-plugin-react-compiler', {}]] } })

const here = path.dirname(fileURLToPath(import.meta.url))
const requireFromHere = createRequire(path.join(here, 'electron.vite.config.ts'))

// Экскурсия вклеивает СОБРАННЫЙ driver.js прямо в чужую страницу (задача
// 3E.12, UR36): `preview-tour.ts` берёт `driver.js/dist/driver.js.iife.js?raw`
// и отдаёт исходник гостю строкой. В карте `exports` пакета этого файла нет —
// ни его, ни `./package.json`, — поэтому сборка падает на «Missing specifier».
// Решается тем же способом, что и у донора: резолвим главный вход
// (`dist/driver.js.cjs`) и указываем на его соседа по папке. Оба ключа
// намеренно: сопоставление псевдонимов ТОЧНОЕ, а запрос `?raw` в dev доезжает
// сюда, а на некоторых путях сборки срезается раньше.
const driverIifePath = path.join(
  path.dirname(requireFromHere.resolve('driver.js')),
  'driver.js.iife.js'
)

// The three aliases that let vendored donor files keep their own imports (see
// `src/renderer/src/donor/README.md`):
//   `@/…`                their src root → our donor zone, which mirrors it
//   `@hermes/shared`     their workspace package → our shim, which re-exports the
//                        parts we vendored and swaps their WebSocket client for the
//                        IPC bridge (SPEC C9)
//   `@hermes/plugin-sdk` their plugin language → the SDK barrel we already
//                        vendored. In THEIR tree this alias resolves the same way
//                        (`tsconfig.json`: `./src/sdk/index.ts`), so it is not a
//                        substitution — it is the same mapping, pointed at our copy.
//                        Without it their plugin's 37 SDK importers would have to be
//                        edited, and editing them is not one of the five allowed
//                        donor edits (задача 3D.1).
//
// ORDER MATTERS. Vite replaces on a string prefix, so `@` would swallow
// `@hermes/…` if it came first. Both `@hermes/*` entries stay above it.
export const donorAliases = {
  'driver.js/dist/driver.js.iife.js?raw': `${driverIifePath}?raw`,
  'driver.js/dist/driver.js.iife.js': driverIifePath,
  // 0.23.0 (T52): their catalog-curation.ts reads its data from their shared
  // package by RELATIVE path. The JSON is vendored into the zone; this exact-match
  // key points the bundle at it (tsc reads `src/renderer/shared/src/*.d.json.ts`).
  // 0.23.0 (T52): their vitest.setup.ts sits at THEIR app root and reaches
  // `./src/lib/playback-source-cache`; ours sits in the zone root, where that
  // module is `lib/playback-source-cache`. One module, so the setup clears the
  // same cache the code under test fills.
  './src/lib/playback-source-cache': path.resolve(
    here,
    'src/renderer/src/donor/lib/playback-source-cache.ts'
  ),
  // Same for `./src/test/jsdom` (full review L25): the vendored helper is `test/jsdom.ts`
  // in the zone; a stub of ours at `donor/src/test/` used to bridge the path.
  './src/test/jsdom': path.resolve(here, 'src/renderer/src/donor/test/jsdom.ts'),
  // v1.0.3 (T123): their setup now resets every store between tests through
  // `./src/test/reset-desktop-state`, vendored at `test/reset-desktop-state.ts`.
  './src/test/reset-desktop-state': path.resolve(
    here,
    'src/renderer/src/donor/test/reset-desktop-state.ts'
  ),
  '../../../../../shared/src/catalog-curation.json': path.resolve(
    here,
    'src/renderer/src/donor/hermes-shared/catalog-curation.json'
  ),
  '@hermes/shared': path.resolve(here, 'src/renderer/src/shared/hermes-shared'),
  '@hermes/plugin-sdk': path.resolve(here, 'src/renderer/src/donor/sdk'),
  '@': path.resolve(here, 'src/renderer/src/donor')
}

// Task T104: Excalidraw's fonts, served from next to the page. Without them it fetches
// them from a CDN, which the windows' CSP refuses (and the program works offline). The
// canvas page points `window.EXCALIDRAW_ASSET_PATH` at `excalidraw-assets/`. Xiaolai
// (13 MB of Chinese and Japanese glyphs) is left out: its letters fall back to the
// system font. Liberation Sans is left out too (review T107): Excalidraw ships version
// 1.05, and the 1.x line's license is not the OFL of 2.x and could not be confirmed;
// it only draws the old «Helvetica» family, which falls back to the system's Arial.
// The package exports no `package.json`, so its folder comes from the project's own
// node_modules (pnpm links it there).
const excalidrawFonts = path.join(here, 'node_modules/@excalidraw/excalidraw/dist/prod/fonts')
const SKIPPED_FONTS = new Set(['Xiaolai', 'Liberation'])

function fontFiles(dir: string, prefix = ''): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (!prefix && SKIPPED_FONTS.has(name)) return []
    const full = path.join(dir, name)
    const rel = prefix ? `${prefix}/${name}` : name
    return statSync(full).isDirectory() ? fontFiles(full, rel) : [rel]
  })
}

function excalidrawAssets(): Plugin {
  return {
    name: 'aec-excalidraw-assets',
    configureServer(server) {
      server.middlewares.use('/excalidraw-assets/fonts/', (req, res, next) => {
        const rel = decodeURIComponent((req.url ?? '').split('?')[0]).replace(/^\/+/, '')
        const file = path.resolve(excalidrawFonts, rel)
        if (
          !file.startsWith(excalidrawFonts + path.sep) ||
          !fontFiles(excalidrawFonts).includes(rel)
        ) {
          next()
          return
        }
        res.setHeader(
          'Content-Type',
          file.endsWith('.woff2') ? 'font/woff2' : 'application/octet-stream'
        )
        res.end(readFileSync(file))
      })
    },
    generateBundle() {
      for (const rel of fontFiles(excalidrawFonts)) {
        this.emitFile({
          type: 'asset',
          fileName: `excalidraw-assets/fonts/${rel}`,
          source: readFileSync(path.join(excalidrawFonts, rel))
        })
      }
    }
  }
}

// Task T64: the packed app carries `node_modules` only for MAIN_RUNTIME_PACKAGES
// (main-externals.cjs); every other dependency the main process imports is bundled into
// it. Left external, a package is missing in the installed app and the main process dies
// at start (`yaml`, `@modelcontextprotocol/sdk` on the first 0.2.0 build).
const { MAIN_RUNTIME_PACKAGES } = requireFromHere('./main-externals.cjs') as {
  MAIN_RUNTIME_PACKAGES: string[]
}
const desktopPackage = JSON.parse(readFileSync(path.join(here, 'package.json'), 'utf-8')) as {
  dependencies?: Record<string, string>
}
const bundledIntoMain = Object.keys(desktopPackage.dependencies ?? {}).filter(
  (name) => !MAIN_RUNTIME_PACKAGES.includes(name)
)

export default defineConfig({
  main: { build: { externalizeDeps: { exclude: bundledIntoMain } } },
  // Preloads: the main window's ~150-member bridge, and the quick-entry
  // window's two verbs (task 3.15). A capture box has no business holding the
  // API the application window needs.
  preload: {
    build: {
      rollupOptions: {
        input: {
          index: path.resolve(here, 'src/preload/index.ts'),
          'quick-entry': path.resolve(here, 'src/preload/quick-entry.ts'),
          // Задача T35.2: окно ключей моделей на сервере — три своих глагола.
          'server-keys': path.resolve(here, 'src/preload/server-keys.ts')
        }
      }
    }
  },
  renderer: {
    plugins: [reactWithCompiler(), tailwindcss(), excalidrawAssets()],
    resolve: { alias: donorAliases },
    // driver.js попадает в граф только через ДИНАМИЧЕСКИЙ импорт экскурсии, и
    // сканер зависимостей его на старте не видит. Без этой строки первое же
    // обращение регистрирует его как новую зависимость: esbuild пребандлит
    // `?raw`-импорт как модуль (и сырой текст превращается в «нет экспорта
    // default»), а окно перезагружается посреди сессии. Пакет чистый ESM без
    // CJS-зависимостей — отдать его неоптимизированным ничего не стоит.
    optimizeDeps: {
      exclude: [
        'driver.js',
        'driver.js/dist/driver.js.iife.js',
        'driver.js/dist/driver.js.iife.js?raw',
        'driver.js/dist/driver.css?raw'
      ]
    },
    // Its own HTML entry rather than a route of the main one: mounting the
    // whole shell to show one input would boot their application twice, and
    // this window must appear in the time it takes to press a chord.
    build: {
      // Шрифт НИКОГДА не вклеивается в CSS как `data:` (находка D-60).
      //
      // Наша CSP — `default-src 'self'` без `font-src` (`src/renderer/index.html`),
      // то есть вклеенный шрифт запрещён. Умолчание Vite вклеивает всё легче
      // 4 КиБ, и под порог попадает ровно один файл: `KaTeX_Size3` из
      // `katex.min.css`, который их `styles.css` импортирует. Браузер отвергает
      // его загрузку, а `page.addStyleTag` в e2e считает это своей ошибкой —
      // отсюда падало восемь проверок подряд, начиная с первой, которая прячет
      // экраны первого запуска.
      //
      // Ослаблять CSP до `font-src data:` ради этого не нужно: файлом шрифт
      // проходит как `'self'`, и правило остаётся строгим.
      assetsInlineLimit: (filePath: string) =>
        /\.(woff2?|ttf|otf|eot)$/i.test(filePath) ? false : undefined,
      rollupOptions: {
        input: {
          index: path.resolve(here, 'src/renderer/index.html'),
          'quick-entry': path.resolve(here, 'src/renderer/quick-entry.html'),
          // Task T100: the board, Gantt and canvas windows of the project.
          workbench: path.resolve(here, 'src/renderer/workbench.html'),
          'server-keys': path.resolve(here, 'src/renderer/server-keys.html')
        }
      }
    }
  }
})
