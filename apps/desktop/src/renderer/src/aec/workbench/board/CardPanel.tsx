// A task opened on the board (task T101, UR59): its fields, description and notes,
// attachments (project or source files, never copied) and comments. A text field is
// saved when it loses focus, a choice at once.

import { useEffect, useState } from 'react'

import { Button } from '../../../donor/components/ui/button'
import { Input } from '../../../donor/components/ui/input'
import { Textarea } from '../../../donor/components/ui/textarea'
import type {
  CanvasLink,
  ProjectTask,
  TaskPatch,
  WorkbenchSnapshot
} from '../../../../../shared/workbench'
import type { WorkbenchT } from '../i18n'

const PRIORITIES = ['critical', 'high', 'medium', 'low'] as const
const TYPES = ['task', 'milestone', 'subtask'] as const
/** The assignee that hands the task to the agent (UR58, task T103). */
export const AGENT_ASSIGNEE = 'agent'

const FIELD = 'border-input bg-background h-8 w-full rounded-md border px-2 text-sm'

export function CardPanel({
  task,
  snapshot,
  t,
  onClose
}: {
  task: ProjectTask
  snapshot: WorkbenchSnapshot
  t: WorkbenchT
  onClose: () => void
}): React.JSX.Element {
  const [error, setError] = useState<string | null>(null)
  const [comment, setComment] = useState('')
  const [missing, setMissing] = useState<string[]>([])
  const [dropping, setDropping] = useState(false)
  const [links, setLinks] = useState<CanvasLink[]>([])

  // Where the task is on the canvases (T105): asked again when a canvas changes.
  useEffect(() => {
    let alive = true
    const ask = (): void =>
      void window.aecpilot.canvasLinksForTask(task.id).then((reply) => {
        if (alive) setLinks(reply.ok ? reply.value : [])
      })
    ask()
    const stop = window.aecpilot.onCanvasChanged(ask)
    return () => {
      alive = false
      stop()
    }
  }, [task.id])

  // Which attachments point at nothing now (a source removed, a file deleted): re-asked
  // whenever the task changes.
  useEffect(() => {
    let alive = true
    void window.aecpilot.tasksAttachmentsMissing(task.id).then((reply) => {
      if (alive) setMissing(reply.ok ? reply.value : [])
    })
    return () => {
      alive = false
    }
  }, [task.id, task.updatedAt])

  const save = async (patch: TaskPatch): Promise<void> => {
    const reply = await window.aecpilot.tasksUpdate(task.id, patch)
    setError(reply.ok ? null : reply.error)
  }

  const toggleAssignee = (id: string): void => {
    const next = task.assignees.includes(id)
      ? task.assignees.filter((one) => one !== id)
      : [...task.assignees, id]
    void save({ assignees: next })
  }

  const attach = async (): Promise<void> => {
    const reply = await window.aecpilot.tasksAttach(task.id)
    setError(reply.ok ? null : reply.error)
  }

  const drop = async (event: React.DragEvent): Promise<void> => {
    event.preventDefault()
    setDropping(false)
    const files = Array.from(event.dataTransfer.files)
      .map((file) => window.aecpilot.pathForFile(file))
      .filter(Boolean)
    if (files.length === 0) return
    const reply = await window.aecpilot.tasksAttachFiles(task.id, files)
    setError(reply.ok ? null : reply.error)
  }

  const send = async (): Promise<void> => {
    const text = comment.trim()
    if (!text) return
    const reply = await window.aecpilot.tasksComment(task.id, t('me'), text)
    setError(reply.ok ? null : reply.error)
    if (reply.ok) setComment('')
  }

  const remove = async (): Promise<void> => {
    if (!window.confirm(t('removeConfirm'))) return
    const reply = await window.aecpilot.tasksRemove(task.id)
    if (reply.ok) onClose()
    else setError(reply.error)
  }

  const others = snapshot.tasks.filter((one) => one.id !== task.id)
  const titleOf = (id: string): string => others.find((one) => one.id === id)?.title ?? id

  const people = [
    ...snapshot.people.map((person) => ({ id: person.id, name: person.name })),
    { id: AGENT_ASSIGNEE, name: 'AECPilot' }
  ]

  return (
    <aside
      className="border-border bg-background flex w-96 shrink-0 flex-col overflow-y-auto border-l"
      data-testid="card-panel"
    >
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <Input
          key={`title-${task.updatedAt}`}
          aria-label={t('title_')}
          data-testid="card-title"
          defaultValue={task.title}
          onBlur={(event) => {
            if (event.target.value !== task.title) void save({ title: event.target.value })
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
          }}
        />
        <Button size="sm" variant="ghost" onClick={onClose} aria-label={t('close')}>
          ✕
        </Button>
      </div>
      {error ? (
        <p className="text-destructive px-3 pt-2 text-xs" role="alert">
          {error}
        </p>
      ) : null}
      <div className="grid grid-cols-2 gap-3 p-3 text-xs">
        <Field label={t('status')}>
          <select
            className={FIELD}
            data-testid="card-status"
            value={task.status}
            onChange={(event) => void save({ status: event.target.value })}
          >
            {snapshot.board.columns.map((column) => (
              <option key={column.id} value={column.id}>
                {column.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t('type')}>
          <select
            className={FIELD}
            data-testid="card-type"
            value={task.type}
            onChange={(event) => void save({ type: event.target.value as ProjectTask['type'] })}
          >
            {TYPES.map((type) => (
              <option key={type} value={type}>
                {t(`types.${type}`)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t('priority')}>
          <select
            className={FIELD}
            value={task.priority}
            onChange={(event) => void save({ priority: event.target.value })}
          >
            {PRIORITIES.map((priority) => (
              <option key={priority} value={priority}>
                {t(`priorities.${priority}`)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t('start')}>
          <input
            type="date"
            className={FIELD}
            value={task.start}
            onChange={(event) => void save({ start: event.target.value })}
          />
        </Field>
        <Field label={t('due')}>
          <input
            type="date"
            className={FIELD}
            data-testid="card-due-input"
            value={task.due}
            onChange={(event) => void save({ due: event.target.value })}
          />
        </Field>
        <Field label={`${t('progress')}, %`}>
          <input
            key={`progress-${task.updatedAt}`}
            type="number"
            min={0}
            max={100}
            className={FIELD}
            defaultValue={task.progress}
            onBlur={(event) => void save({ progress: Number(event.target.value) || 0 })}
          />
        </Field>
        <Field label={t('effort')}>
          <input
            key={`effort-${task.updatedAt}`}
            type="number"
            min={0}
            step={0.5}
            className={FIELD}
            data-testid="card-effort"
            defaultValue={task.timeEstimate ?? ''}
            onBlur={(event) => {
              const raw = event.target.value
              const value = raw === '' ? undefined : Number(raw)
              const next = value !== undefined && Number.isFinite(value) ? value : undefined
              if (next !== task.timeEstimate) void save({ timeEstimate: next })
            }}
          />
        </Field>
        <div className="col-span-2">
          <Field label={t('tags')}>
            <input
              key={`tags-${task.updatedAt}`}
              className={FIELD}
              placeholder={t('tagsHint')}
              data-testid="card-tags"
              defaultValue={task.tags.join(', ')}
              onBlur={(event) => {
                const tags = event.target.value
                  .split(',')
                  .map((tag) => tag.trim())
                  .filter(Boolean)
                if (tags.join(',') !== task.tags.join(',')) void save({ tags })
              }}
            />
          </Field>
        </div>
      </div>
      <Section title={t('assignees')}>
        <div className="flex flex-wrap gap-1.5">
          {people.map((person) => (
            <label key={person.id} className="flex items-center gap-1 text-xs">
              <input
                type="checkbox"
                checked={task.assignees.includes(person.id)}
                onChange={() => toggleAssignee(person.id)}
              />
              {person.name}
            </label>
          ))}
        </div>
      </Section>
      <Section title={t('dependencies')}>
        <ul className="flex flex-col gap-1 text-xs" data-testid="card-dependencies">
          {task.dependencies.map((id) => (
            <li key={id} className="flex items-center gap-2">
              <span className="truncate">{titleOf(id)}</span>
              <button
                type="button"
                className="text-muted-foreground hover:text-foreground ml-auto"
                aria-label="✕"
                onClick={() =>
                  void save({ dependencies: task.dependencies.filter((one) => one !== id) })
                }
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
        <select
          className={FIELD}
          data-testid="card-dependency-add"
          value=""
          onChange={(event) => {
            if (event.target.value)
              void save({ dependencies: [...task.dependencies, event.target.value] })
          }}
        >
          <option value="">{t('addDependency')}</option>
          {others
            .filter((one) => !task.dependencies.includes(one.id))
            .map((one) => (
              <option key={one.id} value={one.id}>
                {one.title}
              </option>
            ))}
        </select>
      </Section>
      <Section title={t('description')}>
        <Textarea
          key={`description-${task.updatedAt}`}
          data-testid="card-description"
          rows={6}
          defaultValue={task.description}
          onBlur={(event) => {
            if (event.target.value !== task.description)
              void save({ description: event.target.value })
          }}
        />
      </Section>
      <Section title={t('attachments')}>
        <div
          className={`flex flex-col gap-2 rounded-md ${dropping ? 'ring-primary ring-2' : ''}`}
          data-testid="card-attach-drop"
          onDragOver={(event) => {
            if (!event.dataTransfer.types.includes('Files')) return
            event.preventDefault()
            setDropping(true)
          }}
          onDragLeave={() => setDropping(false)}
          onDrop={(event) => void drop(event)}
        >
          <ul className="flex flex-col gap-1 text-xs" data-testid="card-attachments">
            {task.attachments.map((item) => (
              <li key={`${item.source}:${item.path}`} className="flex items-center gap-2">
                <button
                  type="button"
                  className="truncate text-left underline-offset-2 hover:underline"
                  title={item.path}
                  data-testid="card-attachment"
                  onClick={() =>
                    void window.aecpilot
                      .tasksOpenAttachment(item.source, item.path)
                      .then((reply) => setError(reply.ok ? null : reply.error))
                  }
                >
                  {item.source === 'project' ? '' : `${item.source}: `}
                  {item.path}
                </button>
                {missing.includes(`${item.source}:${item.path}`) ? (
                  <span className="text-destructive shrink-0" data-testid="card-attachment-missing">
                    {t('attachMissing')}
                  </span>
                ) : null}
                <button
                  type="button"
                  className="text-muted-foreground hover:text-foreground ml-auto"
                  aria-label="✕"
                  onClick={() =>
                    void save({
                      attachments: task.attachments.filter(
                        (one) => one.source !== item.source || one.path !== item.path
                      )
                    })
                  }
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
          <Button size="sm" variant="outline" onClick={() => void attach()}>
            {t('attachFile')}
          </Button>
          <p className="text-muted-foreground text-xs">{t('attachDrop')}</p>
        </div>
      </Section>
      <Section title={t('onCanvases')}>
        {links.length === 0 ? (
          <p className="text-muted-foreground text-xs">{t('onCanvasesNone')}</p>
        ) : (
          <ul className="flex flex-col gap-1 text-xs" data-testid="card-canvases">
            {links.map((link) => (
              <li key={`${link.canvas}:${link.element}`}>
                <button
                  type="button"
                  className="underline-offset-2 hover:underline"
                  data-testid="card-canvas-link"
                  onClick={() =>
                    void window.aecpilot
                      .workbenchOpenWindow({
                        view: 'canvas',
                        id: link.canvas,
                        element: link.element
                      })
                      .then((reply) => setError(reply.ok ? null : reply.error))
                  }
                >
                  {link.canvas} — {t(link.kind === 'card' ? 'onCanvasCard' : 'onCanvasObject')}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title={t('comments')}>
        <ul className="flex flex-col gap-2 text-xs" data-testid="card-comments">
          {task.comments.map((one) => (
            <li
              key={`${one.author}-${one.at}`}
              className={`bg-muted/40 rounded p-2 ${one.resolved ? 'opacity-60' : ''}`}
            >
              <div className="text-muted-foreground mb-1 flex items-center gap-2">
                {one.author} · {new Date(one.at).toLocaleString()}
                <label className="ml-auto flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={!!one.resolved}
                    data-testid="card-comment-resolved"
                    onChange={(event) =>
                      void window.aecpilot
                        .tasksCommentResolve(task.id, one.author, one.at, event.target.checked)
                        .then((reply) => setError(reply.ok ? null : reply.error))
                    }
                  />
                  {t('resolved')}
                </label>
              </div>
              <div className="whitespace-pre-wrap">{one.text}</div>
            </li>
          ))}
        </ul>
        <Textarea
          rows={2}
          data-testid="card-comment-input"
          placeholder={t('commentPlaceholder')}
          value={comment}
          onChange={(event) => setComment(event.target.value)}
        />
        <Button size="sm" onClick={() => void send()} data-testid="card-comment-send">
          {t('addComment')}
        </Button>
      </Section>
      <div className="mt-auto p-3">
        <Button size="sm" variant="destructive" onClick={() => void remove()}>
          {t('remove')}
        </Button>
      </div>
    </aside>
  )
}

function Field({
  label,
  children
}: {
  label: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-muted-foreground">{label}</span>
      {children}
    </label>
  )
}

function Section({
  title,
  children
}: {
  title: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <section className="flex flex-col gap-2 border-t px-3 py-3">
      <h2 className="text-muted-foreground text-xs font-medium">{title}</h2>
      {children}
    </section>
  )
}
