// The plan draft over the chart (tasks T102 and T141, UR59): what it holds, what it assumed,
// what did not fit and why, and the person's «Применить» or «Отклонить».

import { Button } from '../../../donor/components/ui/button'
import type { PlanDraft } from '../../../../../shared/workbench'
import type { WorkbenchT } from '../i18n'

export function DraftBar({
  draft,
  titleOf,
  reassigned,
  finish,
  t,
  onApply,
  onDiscard
}: {
  draft: PlanDraft
  titleOf: (id: string) => string
  /** Tasks the draft takes from the people they are assigned to now. */
  reassigned: string[]
  finish: string
  t: WorkbenchT
  onApply: () => void
  onDiscard: () => void
}): React.JSX.Element {
  return (
    <div className="workbench-banner" data-testid="gantt-draft">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p>
          <strong>{t(draft.by === 'agent' ? 'gantt.draftAgent' : 'gantt.draftPerson')}</strong>{' '}
          {t('gantt.draftSummary', draft.items.length, finish)}
        </p>
        {draft.parallel ? (
          <p className="text-muted-foreground" data-testid="gantt-nameless">
            {t('gantt.nameless', draft.parallel)}
          </p>
        ) : null}
        {draft.assumed?.length ? (
          <p
            className="text-muted-foreground"
            title={draft.assumed.map(titleOf).join('\n')}
            data-testid="gantt-assumed"
          >
            {t('gantt.assumed', draft.assumed.length)}
          </p>
        ) : null}
        {reassigned.length ? (
          <p title={reassigned.map(titleOf).join('\n')} data-testid="gantt-reassigned">
            {t('gantt.reassigned', reassigned.length)}
          </p>
        ) : null}
        {draft.unplaced.length ? (
          <div className="text-destructive" data-testid="gantt-unplaced">
            {t('gantt.unplaced')}:
            <ul className="max-h-24 list-disc overflow-y-auto pl-5">
              {draft.unplaced.map((one) => (
                <li key={one.taskId}>
                  {titleOf(one.taskId)} — {t(`gantt.reason.${one.reason}`)}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
      <div className="flex shrink-0 gap-2">
        <Button size="sm" variant="outline" onClick={onDiscard} data-testid="gantt-discard">
          {t('gantt.discard')}
        </Button>
        <Button size="sm" onClick={onApply} data-testid="gantt-apply">
          {t('gantt.apply')}
        </Button>
      </div>
    </div>
  )
}
