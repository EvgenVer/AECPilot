/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/discovery/tray-items.tsx
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits:
 *   [3] dropped the `mobile-app` item with its card: their phone app and the move of agents
 *       to their cloud are not in our product (SPEC HX2, HX3)
 *   [3] dropped the `sign-up`, `usage-stats` and `free-tier-notice` items with their cards: their
 *       accounts, their telemetry and the notices of their cloud are not in our product
 * (no other edits)
 */
import { useStore } from '@nanostores/react'
import { computed } from 'nanostores'
import { type ComponentType, createContext, use, useEffect, useId } from 'react'
import { useNavigate } from 'react-router'

import { FreeTierNoticePill } from '@/components/free-tier/notice-pill'
import { Button } from '@/components/ui/button'
import { PixelIcon } from '@/components/ui/pixel-icon'
import { HOVERABLE_TIP_DELAY_MS, Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { openExternalLink } from '@/lib/external-link'
import { X } from '@/lib/icons'
import { relativeTime } from '@/lib/time'
import { $backendUpdateWait } from '@/store/backend-update-wait'
import { $checkInReopenable, reopenCheckIn } from '@/store/check-in'
import { $cronJobs } from '@/store/cron'
import {
  dismissEditorialNotice,
  type EditorialNotice,
  editorialNoticeGlyph,
  markEditorialNoticeSeen,
  sanitizeEditorialNoticeUrl
} from '@/store/editorial-notices'
import { $firstTimeSplashReopenable, reopenFirstTimeSplash } from '@/store/first-time-splash'
import type { FreeTierNoticeTone } from '@/store/free-tier-notices'
import { $newVersionReady } from '@/store/new-version'
import { createNotificationTray, type TrayItemSource, type TrayItemState } from '@/store/notification-tray'
import { $renameSplashReopenable, reopenRenameSplash } from '@/store/rename-splash'
import { $connection } from '@/store/session'
import { $updateSignal } from '@/store/update-signal'
import { $backendUpdateApply, $updateOverlayOpen, openUpdateOverlayFor, startActiveUpdate } from '@/store/updates'

import { openMachinesSettings } from '../redesign/portal-update-row'
import { CRON_ROUTE, NEW_CHAT_ROUTE } from '../routes'
import { latestRoutineResult, routineTitle } from '../routines/routine-model'
import { useAgentLabel } from '../routines/routine-parts'
import { refOf, selectRoutine } from '../routines/routines-store'

import { useDiscoveryCopy } from './discovery-copy'
import { useFirstTimeCopy } from './first-time-copy'
import { type TrayCardQr, TrayQrAttachment } from './tray-qr'

export interface TrayCardProps {
  /** Closes the tray: call it before an action that takes the person somewhere else. */
  close: () => void
  /** Closes the tray and gives focus back to the bell: for an item that removes itself. */
  dismiss: () => void
  /** The item had news the person had not seen when the tray opened. */
  unseen: boolean
}

export type TraySection = 'app-updates' | 'from-hermes'

/** One entry of the notifications tray. Add an item by appending a definition to {@link TRAY_ITEMS};
 *  the tray, its bell and what counts as seen need no change. */
export interface TrayItemDefinition extends TrayItemSource {
  Card: ComponentType<TrayCardProps>
  /** Which heading the tray files the row under. */
  section: TraySection
}

/** Takes the row's own item out of the tray (the tray provides it per row): every row can be
 *  dismissed without each item wiring it. */
export const TrayItemClearContext = createContext<(() => void) | null>(null)

/** Marks the row's current announcement read (the tray provides it per row). */
export const TrayItemReadContext = createContext<(() => void) | null>(null)

/** The one tooltip open in the tray at a time. The tray owns it so Escape closes a tip (the
 *  header's × or any card's ×) before it closes the tray. A card rendered outside the tray keeps
 *  its tip uncontrolled. */
export interface TrayTipState {
  openId: null | string
  setOpenId: (id: null | string) => void
}

export const TrayTipContext = createContext<TrayTipState | null>(null)

export type TrayCtaEmphasis = 'primary' | 'secondary' | 'tertiary'

/** One row's data, in the shape both native items and CMS notices share. */
export interface TrayCardData {
  category: string
  headline: string
  summary?: string
  /** An external publication or author credit, kept apart from the sent date. */
  sourceLabel?: string
  publishedAt?: string
  badge?: { label: string; tone: FreeTierNoticeTone }
  /** Optional scannable QR code attached to the card (reusable across native and editorial cards). */
  qr?: TrayCardQr
  cta?: { label: string; run: () => void; emphasis?: TrayCtaEmphasis; external?: boolean }
  /** Optional second action beside the primary CTA (e.g. Hermes Cloud transfer on mobile promo). */
  secondaryCta?: { label: string; run: () => void; emphasis?: TrayCtaEmphasis; external?: boolean }
  /** An item with its own way out (it answers a question, say) overrides the tray's clear. */
  dismiss?: { label: string; run: () => void }
  dismissible?: boolean
  /** Live account conditions keep their recovery action loud after the card is read. */
  strongWhenRead?: boolean
}

/** The card's own × when the item brings one, else the tray's clear (unless it is a live condition). */
function resolveDismiss(
  data: TrayCardData,
  clearItem: null | (() => void),
  label: string
): TrayCardData['dismiss'] {
  if (data.dismiss) {
    return data.dismiss
  }

  return data.dismissible === false || !clearItem ? undefined : { label, run: clearItem }
}

/** Unread keeps the action's own emphasis; a read card demotes it. A live account condition stays
 *  loud even after it is read, because reading is not resolution. */
function ctaEmphasis(data: TrayCardData, unseen: boolean): TrayCtaEmphasis {
  return unseen || data.strongWhenRead ? (data.cta?.emphasis ?? 'primary') : 'tertiary'
}

function TrayCardHeading({
  badge,
  headline,
  unseen
}: {
  badge: TrayCardData['badge']
  headline: string
  unseen: boolean
}) {
  const copy = useDiscoveryCopy()

  return (
    <div className="discovery-tray-card-head">
      <h3 className="discovery-tray-card-title">
        {headline}
        {unseen && <span className="sr-only">{copy.tray.unread}</span>}
      </h3>
      {badge && <FreeTierNoticePill tone={badge.tone ?? 'neutral'}>{badge.label}</FreeTierNoticePill>}
    </div>
  )
}

function TrayCardLines({ sourceLabel, summary }: { sourceLabel?: string; summary?: string }) {
  if (!summary && !sourceLabel) {
    return null
  }

  return (
    <>
      {summary && <p className="discovery-tray-card-summary">{summary}</p>}
      {sourceLabel && <p className="discovery-tray-card-source">{sourceLabel}</p>}
    </>
  )
}

function TrayCardFoot({
  cta,
  emphasis,
  onRun,
  onSecondaryRun,
  publishedAt,
  secondaryCta,
  secondaryEmphasis,
  sent
}: {
  cta?: TrayCardData['cta']
  emphasis: TrayCtaEmphasis
  onRun: () => void
  onSecondaryRun?: () => void
  publishedAt?: string
  secondaryCta?: TrayCardData['secondaryCta']
  secondaryEmphasis?: TrayCtaEmphasis
  sent: string
}) {
  if (!cta && !secondaryCta && !sent) {
    return null
  }

  return (
    <div className="discovery-tray-card-foot">
      {cta && <TrayCta cta={cta} emphasis={emphasis} onRun={onRun} />}
      {secondaryCta && onSecondaryRun && (
        <TrayCta cta={secondaryCta} emphasis={secondaryEmphasis ?? 'secondary'} onRun={onSecondaryRun} />
      )}
      {sent && (
        <time className="discovery-tray-card-when" dateTime={publishedAt}>
          {sent}
        </time>
      )}
    </div>
  )
}

/** The tray's one card (HADESK-1076): a 32px pixel tile, the title and its lines, then the action
 *  at the bottom-left and the relative sent date at the bottom-right. Native notices and editorial
 *  notices compose it so every entry reads alike. */
export function TrayCard({ data, onRead, unseen }: { data: TrayCardData; onRead?: () => void; unseen: boolean }) {
  const copy = useDiscoveryCopy()
  const clearItem = use(TrayItemClearContext)
  const readFromContext = use(TrayItemReadContext)
  const read = onRead ?? readFromContext
  const tip = use(TrayTipContext)
  const tipId = useId()
  const { locale } = useI18n()
  const dismiss = resolveDismiss(data, clearItem, copy.tray.dismissNotification)
  const publishedMs = data.publishedAt ? new Date(data.publishedAt).valueOf() : Number.NaN
  // A timestamp the card's own copy carries may not parse (a hand-authored delivery): show no
  // date rather than let `Intl.RelativeTimeFormat` throw on the NaN.
  const sent = Number.isFinite(publishedMs) ? relativeTime(publishedMs, Date.now(), locale) : ''

  return (
    <article
      className="discovery-tray-card"
      data-category={data.category}
      data-slot="tray-card"
      data-tone={data.badge?.tone}
      data-unread={unseen || undefined}
    >
      <span aria-hidden className="discovery-tray-card-tile" data-slot="tray-card-tile">
        <PixelIcon name={editorialNoticeGlyph(data.category)} />
      </span>
      <div className="discovery-tray-card-content">
        <TrayCardHeading badge={data.badge} headline={data.headline} unseen={unseen} />
        <TrayCardLines sourceLabel={data.sourceLabel} summary={data.summary} />
        {data.qr && <TrayQrAttachment qr={data.qr} />}
        <TrayCardFoot
          cta={data.cta}
          emphasis={ctaEmphasis(data, unseen)}
          onRun={() => {
            read?.()
            data.cta?.run()
          }}
          onSecondaryRun={
            data.secondaryCta
              ? () => {
                  read?.()
                  data.secondaryCta?.run()
                }
              : undefined
          }
          publishedAt={data.publishedAt}
          secondaryCta={data.secondaryCta}
          secondaryEmphasis={unseen || data.strongWhenRead ? (data.secondaryCta?.emphasis ?? 'secondary') : 'tertiary'}
          sent={sent}
        />
      </div>
      {dismiss && (
        <Tip
          delayDuration={HOVERABLE_TIP_DELAY_MS}
          label={dismiss.label}
          onOpenChange={tip ? next => tip.setOpenId(next ? tipId : null) : undefined}
          open={tip ? tip.openId === tipId : undefined}
        >
          <Button
            aria-label={copy.tray.dismissNamed(data.headline)}
            className="discovery-tray-card-clear"
            onClick={dismiss.run}
            size="icon-xs"
            variant="ghost"
          >
            <X />
          </Button>
        </Tip>
      )}
    </article>
  )
}

function TrayCta({ cta, emphasis, onRun }: { cta: NonNullable<TrayCardData['cta']>; emphasis: TrayCtaEmphasis; onRun: () => void }) {
  const copy = useDiscoveryCopy()
  const label = (
    <>
      {cta.label}
      {cta.external && (
        <>
          <PixelIcon className="discovery-tray-card-cta-external" name="external-link" />
          <span className="sr-only">{` (${copy.tray.opensInNewTab})`}</span>
        </>
      )}
    </>
  )

  if (emphasis === 'tertiary') {
    return (
      <button className="discovery-tray-card-cta" data-emphasis="tertiary" onClick={onRun} type="button">
        {label}
      </button>
    )
  }

  return (
    <Button
      className="discovery-tray-card-cta"
      data-emphasis={emphasis}
      onClick={onRun}
      size="sm"
      variant={emphasis === 'secondary' ? 'secondary' : 'default'}
    >
      {label}
    </Button>
  )
}

/** The waiting update (store/update-signal.ts), while nothing is installing it: the rail's update row
 *  carries the install itself. */
const $pendingUpdate = computed($updateSignal, signal =>
  signal && signal.phase !== 'installing' ? { news: signal.news, target: signal.target } : null
)

function AppUpdateCard({ close, unseen }: TrayCardProps) {
  const copy = useDiscoveryCopy().updateItem

  return (
    <TrayCard
      data={{
        category: 'update',
        cta: {
          label: copy.action,
          run: () => {
            close()
            const target = $pendingUpdate.get()?.target

            // An update waiting on another saved machine is that machine's own Update, on Settings ▸ Machines.
            if (target === 'machines') {
              openMachinesSettings()
            } else {
              startActiveUpdate(target)
            }
          }
        },
        headline: copy.title,
        summary: copy.description
      }}
      unseen={unseen}
    />
  )
}

const $backendUpdateWaitItem = computed(
  [$backendUpdateApply, $backendUpdateWait, $updateOverlayOpen],
  (apply, wait, overlayOpen) => {
    if (!apply.applying || !wait.waitingForIdle || overlayOpen) {
      return null
    }

    return { news: `waiting:${wait.activeWork.length}` }
  }
)

function BackendUpdateWaitCard({ close, unseen }: TrayCardProps) {
  const { t } = useI18n()
  const wait = useStore($backendUpdateWait)
  const count = wait.activeWork.length

  return (
    <TrayCard
      data={{
        category: 'update',
        cta: {
          label: t.updates.wait.pillHint(count),
          run: () => {
            close()
            openUpdateOverlayFor('backend')
          }
        },
        headline: t.updates.wait.waitingTitle,
        summary: t.updates.wait.pillTooltip(Math.max(1, count))
      }}
      unseen={unseen}
    />
  )
}

function NewVersionCard({ unseen }: TrayCardProps) {
  const copy = useDiscoveryCopy().newVersion

  return (
    <TrayCard
      data={{
        category: 'update',
        cta: { label: copy.refresh, run: () => window.location.reload() },
        headline: copy.title,
        summary: copy.description
      }}
      unseen={unseen}
    />
  )
}

function RenameSplashCard({ close, unseen }: TrayCardProps) {
  const copy = useDiscoveryCopy().renameItem
  const navigate = useNavigate()

  return (
    <TrayCard
      data={{
        category: 'intro',
        cta: {
          label: copy.action,
          run: () => {
            close()
            reopenRenameSplash()
            void navigate(NEW_CHAT_ROUTE)
          }
        },
        headline: copy.title,
        summary: copy.description
      }}
      unseen={unseen}
    />
  )
}

function FirstTimeSplashCard({ close, unseen }: TrayCardProps) {
  const copy = useFirstTimeCopy().tray.meet
  const navigate = useNavigate()

  return (
    <TrayCard
      data={{
        category: 'intro',
        cta: {
          label: copy.action,
          run: () => {
            close()
            reopenFirstTimeSplash()
            void navigate(NEW_CHAT_ROUTE)
          }
        },
        headline: copy.title,
        summary: copy.description
      }}
      unseen={unseen}
    />
  )
}

/** The check-in Dismiss put away (store/check-in.ts): Open brings it back on a new chat. */
function CheckInCard({ close, unseen }: TrayCardProps) {
  const copy = useFirstTimeCopy().tray.checkIn
  const navigate = useNavigate()

  return (
    <TrayCard
      data={{
        category: 'feedback',
        cta: {
          label: copy.action,
          run: () => {
            close()
            reopenCheckIn()
            void navigate(NEW_CHAT_ROUTE)
          }
        },
        headline: copy.title,
        summary: copy.description
      }}
      unseen={unseen}
    />
  )
}

/** The newest routine run with a result to show (routine-model.ts): silent ticks never reach it. */
const $routineResult = computed($cronJobs, jobs => latestRoutineResult(jobs))

const $routineResultItem = computed($routineResult, result => (result ? { news: result.revision } : null))

/** A routine finished with a result: Open puts the person on that routine's page, where its run
 *  history holds the full output. Dismissing hides this run; the next one is news again. */
function RoutineResultCard({ close, unseen }: TrayCardProps) {
  const result = useStore($routineResult)
  const agentLabel = useAgentLabel()
  const copy = useDiscoveryCopy().routineResult
  const navigate = useNavigate()

  if (!result) {
    return null
  }

  const { job } = result
  const agent = agentLabel(job.profile ?? '')

  return (
    <TrayCard
      data={{
        category: 'code',
        cta: {
          label: copy.action,
          run: () => {
            close()
            selectRoutine(refOf(job))
            void navigate(CRON_ROUTE)
          }
        },
        headline: routineTitle(job),
        publishedAt: job.last_run_at ?? undefined,
        summary: agent || undefined
      }}
      unseen={unseen}
    />
  )
}

/** A CMS-authored editorial card, rendered through the same card as the app's own notices. */
export function EditorialTrayCard({
  notice,
  onDismiss,
  unseen
}: {
  notice: EditorialNotice
  onDismiss?: () => void
  unseen: boolean
}) {
  const copy = useDiscoveryCopy()
  const navigate = useNavigate()
  const cta = notice.cta
  const external = cta?.external === true
  const destination = external ? sanitizeEditorialNoticeUrl(cta?.destination) : cta?.destination

  return (
    <TrayCard
      data={{
        category: notice.category,
        cta:
          cta && destination
            ? {
                emphasis: cta.emphasis,
                external,
                label: cta.label,
                run: () => {
                  if (external) {
                    openExternalLink(destination)
                  } else {
                    void navigate(destination)
                  }
                }
              }
            : undefined,
        dismiss:
          notice.dismissible === false
            ? undefined
            : {
                label: copy.tray.dismissNotification,
                run: () => {
                  dismissEditorialNotice(notice.id)
                  onDismiss?.()
                }
              },
        headline: notice.headline,
        publishedAt: notice.publishedAt,
        sourceLabel: notice.sourceLabel,
        summary: notice.summary
      }}
      onRead={() => markEditorialNoticeSeen(notice.id)}
      unseen={unseen}
    />
  )
}

/** The tray's items, in the order they list. */
export const TRAY_ITEMS: readonly TrayItemDefinition[] = [
  { Card: RoutineResultCard, $state: $routineResultItem, id: 'routine-result', section: 'from-hermes' },
  { Card: AppUpdateCard, $state: $pendingUpdate, id: 'app-update', section: 'app-updates' },
  { Card: BackendUpdateWaitCard, $state: $backendUpdateWaitItem, id: 'backend-update-wait', section: 'app-updates' },
  {
    Card: NewVersionCard,
    $state: computed($newVersionReady, ready => (ready ? { news: 'ready' } : null)),
    id: 'new-version',
    section: 'app-updates'
  },
  // Once seen, the splash's entry is news once more: the splash says it can be found here.
  {
    Card: RenameSplashCard,
    $state: computed($renameSplashReopenable, reopenable => (reopenable ? { news: 'v1' } : null)),
    id: 'rename-splash',
    section: 'from-hermes'
  },
  // The same for the first-time splash, which says it can be found here too.
  {
    Card: FirstTimeSplashCard,
    $state: computed($firstTimeSplashReopenable, reopenable => (reopenable ? { news: 'v1' } : null)),
    id: 'first-time-splash',
    section: 'from-hermes'
  },
  // The check-in Dismiss put away, until it is answered.
  {
    Card: CheckInCard,
    $state: computed($checkInReopenable, reopenable => (reopenable ? { news: 'v1' } : null)),
    id: 'check-in',
    section: 'from-hermes'
  }
]

export const notificationTray = createNotificationTray(TRAY_ITEMS)
