// The frame of the board, Gantt and canvas windows in the program's look (task T142): the
// title in the display face over the window's canvas, the work on a rounded stage, details
// in a panel on the right. The classes are in `workbench.css`, on the donor's tokens.

import { Button } from '../../donor/components/ui/button'

export function WorkbenchFrame({
  testId,
  title,
  titleTestId,
  count,
  actions,
  banner,
  error,
  notice,
  noticeTestId,
  side,
  scale = 1,
  children
}: {
  testId: string
  title: string
  titleTestId?: string
  count?: number
  actions: React.ReactNode
  /** A strip under the header: a plan draft, a hint. */
  banner?: React.ReactNode
  error?: string | null
  notice?: string | null
  noticeTestId?: string
  side?: React.ReactNode
  /** The whole window drawn smaller or larger (T161). */
  scale?: number
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div
      className="workbench"
      style={scale === 1 ? undefined : { zoom: scale, height: `${100 / scale}vh` }}
      data-page-surface=""
      data-testid={testId}
    >
      <header className="workbench-header">
        <h1 title={title} data-testid={titleTestId}>
          {title}
        </h1>
        {count === undefined ? null : (
          <span className="workbench-count" data-testid={`${testId}-count`}>
            {count}
          </span>
        )}
        <div className="workbench-actions">{actions}</div>
      </header>
      {error ? (
        <p className="workbench-message text-destructive" role="alert">
          {error}
        </p>
      ) : notice ? (
        <p className="workbench-message" role="status" data-testid={noticeTestId}>
          {notice}
        </p>
      ) : null}
      {banner}
      <div className="workbench-stage">
        <main className="workbench-main">{children}</main>
        {side}
      </div>
    </div>
  )
}

export function SidePanel({
  testId,
  title,
  closeLabel,
  onClose,
  children
}: {
  testId: string
  title: React.ReactNode
  closeLabel: string
  onClose: () => void
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <aside className="workbench-panel" data-testid={testId}>
      <div className="workbench-panel-head">
        {typeof title === 'string' ? <h2>{title}</h2> : title}
        <Button
          size="icon-sm"
          variant="ghost"
          className="ml-auto"
          onClick={onClose}
          aria-label={closeLabel}
        >
          ✕
        </Button>
      </div>
      {children}
    </aside>
  )
}
