// «Правки агента» in the board, Gantt and canvas windows (task T106, UR62): the agent's
// recent requests that changed tasks or canvases, each with «Отменить правки агента за
// этот запрос». The main process asks the person before deleting what the request
// created and before overwriting what someone changed after the agent.

import { useEffect, useState } from 'react'

import { Button } from '../../donor/components/ui/button'

import type { WorkbenchT } from './i18n'

type Request = { request: string; text: string; at: string; changes: { label: string }[] }

export function AgentEdits({ t }: { t: WorkbenchT }): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [requests, setRequests] = useState<Request[]>([])
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!open) return
    let alive = true
    void window.aecpilot.tasksAgentRequests().then((reply) => {
      if (!alive) return
      if (reply.ok) setRequests(reply.value)
      else setMessage(reply.error)
    })
    return () => {
      alive = false
    }
  }, [open, tick])

  const undo = async (request: string): Promise<void> => {
    setBusy(request)
    const reply = await window.aecpilot.tasksAgentUndo(request)
    setBusy(null)
    if (!reply.ok) setMessage(reply.error)
    else if (reply.value.restored.length === 0 && reply.value.kept.length === 0) {
      setMessage(t('agentEdits.declined'))
    } else {
      setMessage(
        t('agentEdits.done', reply.value.restored.length) +
          (reply.value.kept.length ? ` ${t('agentEdits.kept', reply.value.kept.join(', '))}` : '')
      )
    }
    setTick((value) => value + 1)
  }

  return (
    <div className="relative">
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          setMessage(null)
          setOpen((value) => !value)
        }}
        data-testid="agent-edits"
      >
        {t('agentEdits.button')}
      </Button>
      {open ? (
        <div
          className="border-border bg-background absolute top-9 right-0 z-30 flex max-h-96 w-96 flex-col gap-2 overflow-y-auto rounded-lg border p-3 text-xs shadow-lg"
          data-testid="agent-edits-panel"
        >
          {message ? (
            <p className="text-muted-foreground" data-testid="agent-edits-message">
              {message}
            </p>
          ) : null}
          {requests.length === 0 ? (
            <p className="text-muted-foreground">{t('agentEdits.none')}</p>
          ) : (
            requests.map((item) => (
              <div
                key={item.request}
                className="border-border flex flex-col gap-1 border-b pb-2 last:border-b-0"
                data-testid="agent-edits-request"
              >
                <div className="text-muted-foreground">{new Date(item.at).toLocaleString()}</div>
                <div className="line-clamp-2">{item.text || item.request}</div>
                <div className="text-muted-foreground truncate">
                  {item.changes.map((change) => change.label).join(', ')}
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="self-start"
                  disabled={busy !== null}
                  onClick={() => void undo(item.request)}
                  data-testid="agent-edits-undo"
                >
                  {t('agentEdits.undo')}
                </Button>
              </div>
            ))
          )}
        </div>
      ) : null}
    </div>
  )
}
