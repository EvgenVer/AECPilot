// Вкладка «Дубли» страницы «Индекс» (задача T97, SPEC UR66).
//
// Одинаковые и почти одинаковые документы по текстам индекса: копия под другим
// именем, редакция, PDF-копия документа Word. Список только показывает — что
// удалить или убрать из индекса, решает человек (решение владельца 2026-11-26),
// поэтому кнопок удаления здесь нет. Щелчок по файлу открывает его.
//
// Поиск идёт по запросу, а не при каждом открытии страницы: он читает все
// фрагменты проекта, и на большом проекте это десятки секунд.

import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../donor/components/ui/button'
import { useAecT } from '../../shared/i18n'
import type { DuplicateGroup } from '../../../../shared/ipc'
import { PROJECT_SOURCE_ID, sourceDisplayName } from '../../../../shared/source-name'
import { openDocument } from '../viewers/viewer-store'

export function percent(similarity: number): string {
  return `${Math.round(similarity * 100)} %`
}

export function DuplicatesList(): React.JSX.Element {
  const t = useAecT()
  const [asked, setAsked] = useState(false)
  const duplicates = useQuery({
    enabled: asked,
    queryKey: ['aec', 'index-page', 'duplicates'],
    queryFn: () => window.aecpilot.findDuplicates()
  })
  const sources = useQuery({
    queryKey: ['aec', 'index-status', 'sources'],
    queryFn: () => window.aecpilot.listSources()
  })
  const sourceName = (id: string): string => {
    if (id === PROJECT_SOURCE_ID) return t('citations.projectFile')
    const source = sources.data?.find((item) => item.id === id)
    return source ? sourceDisplayName(source) : id
  }

  const result = duplicates.data
  return (
    <div className="flex max-w-2xl flex-col gap-3" data-testid="aec-duplicates">
      <p className="text-xs text-(--ui-text-secondary)">{t('index.duplicates.hint')}</p>
      <div>
        <Button
          disabled={duplicates.isFetching}
          onClick={() => (asked ? void duplicates.refetch() : setAsked(true))}
          size="sm"
          variant="outline"
        >
          {duplicates.isFetching
            ? t('index.duplicates.searching')
            : asked
              ? t('index.duplicates.again')
              : t('index.duplicates.find')}
        </Button>
      </div>
      {result && !result.ok && (
        <p className="text-xs text-(--ui-text-danger,#c0392b)">
          {t('index.duplicates.failed', result.error)}
        </p>
      )}
      {result?.ok && result.report.groups.length === 0 && (
        <p className="text-xs text-(--ui-text-secondary)">
          {t('index.duplicates.none', result.report.files_checked)}
        </p>
      )}
      {result?.ok &&
        result.report.groups.map((group, index) => (
          <Group group={group} key={index} sourceName={sourceName} />
        ))}
    </div>
  )
}

function Group({
  group,
  sourceName
}: {
  group: DuplicateGroup
  sourceName: (id: string) => string
}): React.JSX.Element {
  const t = useAecT()
  return (
    <section
      className="rounded border border-(--ui-border-subtle,var(--border)) px-3 py-2"
      data-testid="aec-duplicate-group"
    >
      <h3 className="pb-1 text-xs font-semibold text-(--ui-text-primary)">
        {group.kind === 'same' ? t('index.duplicates.same') : t('index.duplicates.similar')}
      </h3>
      <ul className="flex flex-col gap-0.5">
        {group.files.map((file, index) => (
          <li
            className="flex items-baseline gap-2 text-xs"
            key={`${file.source_id}/${file.rel_path}`}
          >
            <button
              className="truncate text-left text-(--ui-text-primary) hover:underline"
              onClick={() =>
                openDocument({ locator: {}, relPath: file.rel_path, sourceId: file.source_id })
              }
              title={`${sourceName(file.source_id)}: ${file.rel_path}`}
              type="button"
            >
              {file.rel_path}
            </button>
            <span className="shrink-0 text-(--ui-text-secondary)">
              {sourceName(file.source_id)}
            </span>
            {group.kind === 'similar' && index > 0 && (
              <span className="shrink-0 text-(--ui-text-secondary)">
                {t('index.duplicates.share', percent(file.similarity))}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
