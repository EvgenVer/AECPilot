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
  gatewayAutostart: {
    sectionTitle: 'Запуск',
    title: 'Запускать AECPilot в фоне при входе в систему',
    tooltip:
      'Рутины и связь с телефоном работают, даже когда приложение закрыто. Если выключено — после входа в систему откройте AECPilot, чтобы они заработали.',
    changeLater: 'Изменить это можно в любой момент: Настройки → Шлюз.',
    infoLabel: 'О работе AECPilot в фоне',
    status: {
      updating: 'Обновляем…',
      activeLaunchd: 'Включено · LaunchAgent macOS',
      activeSystemd: 'Включено · пользовательская служба systemd',
      activeWindows: 'Включено · автозапуск Windows при входе',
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
