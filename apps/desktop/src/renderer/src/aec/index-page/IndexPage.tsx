// Страница «Индекс» в основной области (задача 3H.8, SPEC UR43).
//
// Рамка, заголовок и вкладки — общие для наших страниц нового вида (`shell/AecPage`,
// задача T124).

import { useState } from 'react'

import { useAecT } from '../../shared/i18n'
import { AecPage } from '../shell/AecPage'
import { IndexGraph } from '../index-graph/IndexGraph'
import { IndexDetails } from '../index-status/IndexStatus'

import { DuplicatesList } from './DuplicatesList'

type Tab = 'duplicates' | 'graph' | 'overview'

export default function IndexPage(): React.JSX.Element {
  const t = useAecT()
  // Задача 3J.14: граф — своя вкладка; WebGL рисуется, только когда её открыли.
  const [tab, setTab] = useState<Tab>('overview')

  return (
    <AecPage
      description={t('index.pageHint')}
      onTab={(id) => setTab(id as Tab)}
      tab={tab}
      tabs={(['overview', 'graph', 'duplicates'] as const).map((name) => ({
        id: name,
        label: t(`index.tabs.${name}`)
      }))}
      title={t('index.title')}
    >
      <div className="min-h-0 flex-1">
        {tab === 'overview' ? (
          <div className="max-w-2xl">
            <IndexDetails />
          </div>
        ) : tab === 'graph' ? (
          <IndexGraph />
        ) : (
          <DuplicatesList />
        )}
      </div>
    </AecPage>
  )
}
