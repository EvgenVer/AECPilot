// Рамка наших страниц в новом виде окна (задача T124, SPEC UR67): тот же заголовок, описание и
// вкладки, что у их страниц («Входящие», «Библиотека»), — их `PageHeader` и `PageTabs` на их же
// сетке (`[data-page-surface] .page-stage`). Страница прокручивается целиком, как у них
// страница со `data-scrolls`.
import type { ReactNode } from 'react'

import { PageHeader, type PageTab, PageTabs } from '../../donor/app/redesign/page-header'

import './aec-page.css'

interface AecPageProps {
  title: ReactNode
  /** Имя страницы для чтения с экрана, когда заголовок — не строка. */
  label?: string
  description?: ReactNode
  actions?: ReactNode
  tabs?: readonly PageTab[]
  tab?: string
  onTab?: (id: string) => void
  testId?: string
  children: ReactNode
}

export function AecPage({
  title,
  label,
  description,
  actions,
  tabs,
  tab,
  onTab,
  testId,
  children
}: AecPageProps): React.JSX.Element {
  const name = label ?? (typeof title === 'string' ? title : undefined)
  return (
    <section aria-label={name} className="aec-page" data-page-surface="" data-testid={testId}>
      <div className="aec-page-stage page-stage" data-scrolls="">
        <PageHeader
          actions={actions}
          description={description}
          tabs={
            tabs && tab !== undefined && onTab ? (
              <PageTabs label={name ?? ''} onChange={onTab} tabs={tabs} value={tab} />
            ) : undefined
          }
          title={title}
        />
        <div className="aec-page-body">{children}</div>
      </div>
    </section>
  )
}
