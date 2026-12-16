// Русские строки экранов донора, которые приехали с ядром v1.0.3 (задача T123) и
// которых нет ни в их собственном `ru`, ни в наших прежних заливках. Отдельный файл,
// как `ru-fill-0-23.ts`: перенос следующего пина виден одним местом. Сливается в
// `ru.ts` последним.
//
// Словарь наш: «AECPilot» вместо их имени продукта (SPEC C12), «шлюз», «специалист».
// Строки поверхностей, которых в продукте нет, не переводятся — они объяснены в
// `ru-coverage.test.ts`.
import type { Translations } from '../../donor/i18n/types'
import type { TranslationOverride } from '../hermes-shared'

export const RU_FILL_1_0: TranslationOverride<Translations> = {
  sandbox: {
    starting: 'Запускаем песочницу…',
    stopping: 'Останавливаем песочницу…',
    restarting: 'Перезапускаем песочницу…'
  },
  // T130 (UR76): строка палитры называет программы, чьи чаты переносятся, а «сервер» на
  // одном компьютере читался бы как чужая машина.
  sessionImport: {
    action: 'Продолжить чат из Claude Code или Codex',
    emptyHelp: 'Здесь появятся чаты Claude Code и Codex с компьютера, где работает ядро.'
  },
  gatewayAutostart: {
    sectionTitle: 'Запуск',
    title: 'Запускать вместе с Windows',
    tooltip:
      'AECPilot запускается при входе в Windows без окна, со значком у часов, а закрытие окна прячет его туда же. Регулярные задачи и боты работают и при закрытом окне. Выйти совсем — «Выйти из AECPilot» в меню значка.',
    changeLater: 'Изменить это можно в любой момент: Настройки → Шлюз.',
    infoLabel: 'О работе AECPilot в фоне',
    status: {
      updating: 'Обновляем…',
      activeLaunchd: 'Включено · LaunchAgent macOS',
      activeSystemd: 'Включено · пользовательская служба systemd',
      activeWindows: 'Включено · запускается при входе в Windows',
      activeGeneric: 'Включено · служба входа установлена'
    },
    applyFailed: 'Не удалось включить работу в фоне. Это можно сделать позже в настройках.',
    loadFailed: 'Не удалось прочитать настройку работы в фоне',
    saveFailed: 'Не удалось изменить настройку работы в фоне',
    unavailable: {
      managed: 'Этим управляет конфигурация системы, поэтому AECPilot не может изменить это здесь.',
      aliasUnavailable:
        'Включите псевдоним выполнения AECPilot: Параметры Windows → Приложения → Дополнительные параметры приложений → Псевдонимы выполнения приложений, затем попробуйте снова.',
      container: 'Недоступно, когда AECPilot работает в контейнере.',
      unsupported: 'Этот компьютер не умеет запускать AECPilot в фоне при входе.'
    }
  },
  catalog: {
    filtersActive: (count: number) => `Фильтры (включено: ${count})`,
    sortedBy: (label: string) => `Порядок: ${label}`,
    updatesFilter: (count: number) => `Обновления ${count}`,
    updateAllCount: (count: number) => `Обновить все (${count})`
  },
  boot: {
    failure: {
      browserSignInIncompleteMessage: 'Вход в браузере не был завершён.'
    }
  },
  skills: {
    plugins: {
      pluginOptions: 'Настройки плагина',
      updatesSection: 'Обновления',
      autoUpdateHint: 'Обновляется сам при запуске',
      localFilesSection: 'Локальные файлы',
      reloadLocalPlugins: 'Перечитать локальные плагины',
      reloadLocalPluginsHint: 'Подхватить правки, сделанные на диске вручную'
    }
  },
  profiles: {
    remoteOverride: {
      sandboxed: 'В песочнице'
    }
  },
  assistant: {
    thread: {
      responseContinuing: 'Продолжаем…',
      errorConnectProvider: 'Выбрать другого провайдера'
    }
  }
}
