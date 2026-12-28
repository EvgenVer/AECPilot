// The global-hotkey capture window (task 3.15, UR13 via the donor's Quick
// Entry). Its own renderer entry, not a route of the main one: mounting the
// full application to show one input would boot their whole shell a second
// time, and this window has to appear in the time it takes to press a chord.
//
// It carries NO gateway connection and no session state. The text goes to main,
// which submits it through the same path the normal composer uses — one submit
// pipeline, no second RPC (the donor's own rule for this window, and it holds
// here for a different reason: our gateway lives in main to begin with).

import { StrictMode, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'

import '../donor/styles.css'
import { translateAec } from '../shared/i18n/aec-translate'
import { readStoredLocale } from '../shared/i18n/config-client'

// This window is its own page and mounts no I18nProvider. The language is the
// one the main window stored (same origin, same localStorage), read again each
// time the window is shown — it is hidden, not destroyed, so a language
// switched in the meantime must apply on the next summon. Strings are read from
// the catalog directly: their plugin translator would drag their gateway client
// into a window that must open in the time it takes to press a chord.

type Target = 'current' | 'new'
type Shot = { shotId: string; name: string; preview: string }

const SMALL =
  'rounded-[4px] bg-(--ui-bg-quaternary) px-1.5 py-1 text-(--ui-text-primary) outline-none hover:bg-(--ui-bg-tertiary) focus-visible:ring-[0.1875rem] focus-visible:ring-ring/50'

function QuickEntry(): React.JSX.Element {
  const [text, setText] = useState('')
  const [target, setTarget] = useState<Target>('current')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)
  const [shot, setShot] = useState<Shot | null>(null)
  /** The windows to choose from, while the person is choosing. */
  const [windows, setWindows] = useState<{ id: string; name: string }[] | null>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const [locale, setLocale] = useState(() => readStoredLocale(window.localStorage))
  const t = (key: string): string => translateAec(locale, key)

  // The window is shown by a shortcut, so focus cannot wait for a click, and it
  // is re-taken every time main shows it again (the window is hidden, not
  // destroyed — recreating it would cost the very moment this feature buys).
  useEffect(() => {
    const focus = (): void => {
      setLocale(readStoredLocale(window.localStorage))
      input.current?.focus()
      setError(undefined)
    }

    focus()
    window.addEventListener('focus', focus)

    return () => window.removeEventListener('focus', focus)
  }, [])

  async function send(): Promise<void> {
    const value = text.trim()
    if (!value || sending) return

    setSending(true)
    setError(undefined)
    try {
      const result = await window.quickEntry.submit(value, target, shot?.shotId)
      if (!result.ok) {
        setError(result.error)
        return
      }
      setText('')
      setShot(null)
      window.quickEntry.hide()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSending(false)
    }
  }

  async function pickWindow(): Promise<void> {
    setError(undefined)
    setWindows(await window.quickEntry.windows())
  }

  async function takeShot(id: string): Promise<void> {
    const result = await window.quickEntry.captureWindow(id)
    setWindows(null)
    if (result.ok) setShot(result)
    else setError(t('quickEntry.shotFailed'))
  }

  function dropShot(): void {
    if (shot) void window.quickEntry.dropShot(shot.shotId)
    setShot(null)
    input.current?.focus()
  }

  // Back at the text once the choice is over.
  useEffect(() => {
    if (!windows) input.current?.focus()
  }, [windows])

  if (windows) {
    return (
      <div
        className="flex h-screen flex-col gap-2 bg-(--ui-bg-secondary) p-3 text-(--ui-text-primary)"
        onKeyDown={(event) => event.key === 'Escape' && setWindows(null)}
      >
        <div className="flex items-center justify-between text-xs text-(--ui-text-secondary)">
          {t(windows.length ? 'quickEntry.shotPick' : 'quickEntry.shotNone')}
          <button autoFocus className={SMALL} onClick={() => setWindows(null)} type="button">
            {t('quickEntry.shotBack')}
          </button>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto">
          {windows.map((item) => (
            <li key={item.id}>
              <button
                className="w-full truncate rounded-[4px] px-2 py-1 text-left text-sm outline-none hover:bg-(--ui-bg-quaternary) focus-visible:bg-(--ui-bg-quaternary)"
                onClick={() => void takeShot(item.id)}
                title={item.name}
                type="button"
              >
                {item.name}
              </button>
            </li>
          ))}
        </ul>
      </div>
    )
  }

  return (
    <div className="flex h-screen flex-col gap-2 bg-(--ui-bg-secondary) p-3">
      <textarea
        aria-label={t('quickEntry.ariaLabel')}
        className="min-h-0 flex-1 resize-none rounded-[4px] bg-(--ui-bg-quaternary) px-2 py-1.5 text-sm text-(--ui-text-primary) outline-none focus-visible:ring-[0.1875rem] focus-visible:ring-ring/50"
        disabled={sending}
        onChange={(event) => setText(event.target.value)}
        // Enter sends, Shift+Enter breaks the line — the composer's habit.
        // Escape hides: the window is summoned mid-thought and must leave the
        // same way.
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            window.quickEntry.hide()
            return
          }
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault()
            void send()
          }
        }}
        placeholder={t('quickEntry.placeholder')}
        ref={input}
        value={text}
      />

      <div className="flex items-center justify-between gap-2 text-xs text-(--ui-text-secondary)">
        <label className="flex items-center gap-1.5">
          {t('quickEntry.target')}
          <select
            className="rounded-[4px] bg-(--ui-bg-quaternary) px-1.5 py-1 text-(--ui-text-primary) outline-none"
            disabled={sending}
            onChange={(event) => setTarget(event.target.value as Target)}
            value={target}
          >
            <option value="current">{t('quickEntry.targetCurrent')}</option>
            <option value="new">{t('quickEntry.targetNew')}</option>
          </select>
        </label>

        {shot ? (
          <span className="flex min-w-0 items-center gap-1.5" data-testid="quick-shot">
            <img alt="" className="h-6 rounded-[2px]" src={shot.preview} />
            <span className="max-w-40 truncate" title={shot.name}>
              {shot.name}
            </span>
            <button
              aria-label={t('quickEntry.shotDrop')}
              className={SMALL}
              disabled={sending}
              onClick={dropShot}
              title={t('quickEntry.shotDrop')}
              type="button"
            >
              ✕
            </button>
          </span>
        ) : (
          <button
            className={SMALL}
            disabled={sending}
            onClick={() => void pickWindow()}
            type="button"
          >
            {t('quickEntry.shot')}
          </button>
        )}

        {error ? (
          <span className="truncate text-(--ui-error)" title={error}>
            {error}
          </span>
        ) : (
          <span className="truncate">
            {sending ? t('quickEntry.sending') : t('quickEntry.onTop')}
          </span>
        )}
      </div>
    </div>
  )
}

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <QuickEntry />
  </StrictMode>
)
