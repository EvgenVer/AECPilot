/**
 * Ported from Hermes Desktop: lists that span every profile, read from a gateway whose grant
 * names one profile at a time (found by the live run of T128: with specialists made, the
 * sidebar's «all profiles» list was refused).
 * Source:  apps/desktop/electron/profile-session-routing.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (shipped in THIRD-PARTY-NOTICES.txt with the core)
 * This is main-process code, not the donor zone: only the parts our app needs, kept in their
 * shape so a pin raise can be diffed against the source.
 * Edits:
 *   - the connection registry, remote-profile merging and everything built on them are dropped:
 *     this window works with one core at a time;
 *   - `readAllProfiles` at the end is ours: it picks the aggregate by the request.
 */

/* eslint-disable @typescript-eslint/no-explicit-any -- their code, typed the way they type it */

function isAllProfilesSessionListRequest(
  method: string | undefined,
  path: string | undefined
): boolean {
  if ((method || 'GET').toUpperCase() !== 'GET' || !path) {
    return false
  }

  let url: URL

  try {
    url = new URL(path, 'http://desktop.local')
  } catch {
    return false
  }

  if (url.pathname === '/api/profiles/sessions') {
    return (url.searchParams.get('profile') || 'all').trim() === 'all'
  }

  return (
    url.pathname === '/api/profiles/sessions/sidebar' &&
    (url.searchParams.get('recents_profile') || 'all').trim() === 'all'
  )
}

function rowsOf(data: unknown): unknown[] {
  if (!data || typeof data !== 'object' || !('sessions' in data)) {
    return []
  }

  return Array.isArray(data.sessions) ? data.sessions : []
}

function sessionId(row: unknown): string | null {
  if (!row || typeof row !== 'object' || !('id' in row)) {
    return null
  }

  return typeof row.id === 'string' ? row.id : null
}

function nonNegativeNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null
}

function isPinned(row: unknown): boolean {
  return Boolean(row && typeof row === 'object' && 'pinned' in row && row.pinned)
}

function isArchived(row: unknown): boolean {
  return Boolean(row && typeof row === 'object' && 'archived' in row && row.archived)
}

function profileSessionId(row: unknown): string | null {
  const id = sessionId(row)

  if (!id) {
    return null
  }

  const profile =
    row && typeof row === 'object' && 'profile' in row && typeof row.profile === 'string'
      ? row.profile
      : ''

  return `${profile}\0${id}`
}

function mergeProfileSessionWindow(rows: unknown[], offset: number, limit: number): unknown[] {
  const window = rows.slice(offset, offset + limit)
  const seenRows = new Set(window)
  const seenIds = new Set(window.map(profileSessionId).filter((id): id is string => id !== null))

  for (const row of rows.slice(offset + limit)) {
    if (!isPinned(row)) {
      continue
    }

    const id = profileSessionId(row)

    if ((id && seenIds.has(id)) || (!id && seenRows.has(row))) {
      continue
    }

    if (id) {
      seenIds.add(id)
    } else {
      seenRows.add(row)
    }

    window.push(row)
  }

  return window
}

interface SessionScanError {
  profile: string
  error: string
}

function errorsOf(data: unknown): SessionScanError[] | undefined {
  const errors =
    data && typeof data === 'object' ? (data as { errors?: unknown }).errors : undefined

  return Array.isArray(errors) && errors.length ? (errors as SessionScanError[]) : undefined
}

// The backend's `/api/profiles/sessions` page cap (FastAPI `le=500`).
const PROFILE_SESSION_PAGE_CAP = 500

const SIDEBAR_SLICES = ['recents', 'cron', 'messaging'] as const

type FetchProfilePage = (profile: string, path: string) => Promise<unknown>

type ProfileRead = { profile: string; data: any } | { profile: string; error: string }

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function recencyOf(row: any): number {
  return Number(row?.last_active || row?.started_at || 0)
}

function sortedWindow(
  rows: unknown[],
  key: (row: any) => number,
  offset: number,
  limit: number
): unknown[] {
  return mergeProfileSessionWindow(
    [...rows].sort((a, b) => key(b) - key(a)),
    offset,
    limit
  )
}

function failedProfiles(
  errors: SessionScanError[]
): Record<string, { failed: true; retry: true; error: string }> {
  return Object.fromEntries(
    errors
      .filter((err) => err.profile)
      .map((err) => [err.profile, { failed: true, retry: true, error: err.error || '' }])
  )
}

async function readEachProfile(
  profiles: readonly string[],
  read: (profile: string) => Promise<unknown>
): Promise<ProfileRead[]> {
  return Promise.all(
    profiles.map(async (profile) => {
      try {
        return { profile, data: (await read(profile)) as any }
      } catch (error) {
        return { profile, error: errorMessage(error) }
      }
    })
  )
}

/** One scope's rows from offset 0 through `want`, in backend-sized pages.
 *  Pinned backfill repeats across pages; keep one row per profile/session before
 *  the merged list is sorted and windowed. The first page carries totals; scan
 *  `errors` and `storage` accumulate across pages, so a profile that fails on a
 *  later page is not reported as a complete read. */
async function readProfileSessionRows(
  url: URL,
  profile: string,
  want: number,
  fetchPage: FetchProfilePage
) {
  let first: any
  const rows: unknown[] = []
  const seen = new Set<string>()
  const errors: SessionScanError[] = []
  const storage: Record<string, unknown> = {}
  // An archived-only prefix needs `want` ARCHIVED rows. An older backend lets
  // live pins take cursor positions, so read on until enough archived rows
  // arrived, the backend runs out, or a page brings no new row.
  const archivedOnly = url.searchParams.get('archived') === 'only'
  let archivedRows = 0

  for (let offset = 0; ;) {
    const params = new URLSearchParams(url.searchParams)
    const remaining = archivedOnly ? want - archivedRows : want - offset
    const limit = Math.min(PROFILE_SESSION_PAGE_CAP, Math.max(0, remaining))
    params.set('limit', String(limit))
    params.set('offset', String(offset))
    params.set('profile', profile)

    const page = (await fetchPage(profile, `${url.pathname}?${params}`)) as any
    const pageRows = rowsOf(page)
    first ??= page

    for (const error of errorsOf(page) ?? []) {
      if (
        !errors.some(
          (seenError) => seenError.profile === error.profile && seenError.error === error.error
        )
      ) {
        errors.push(error)
      }
    }

    if (page?.storage && typeof page.storage === 'object') {
      Object.assign(storage, page.storage)
    }

    let newRows = 0

    for (const row of pageRows) {
      const id = profileSessionId(row)

      if (id && seen.has(id)) {
        continue
      }

      rows.push(row)
      newRows += 1
      archivedRows += isArchived(row) ? 1 : 0

      if (id) {
        seen.add(id)
      }
    }

    offset += limit

    const total = nonNegativeNumber(page?.total)

    const done = archivedOnly
      ? newRows === 0 || archivedRows >= Math.min(want, total ?? want)
      : offset >= want || pageRows.length < limit

    if (done) {
      return {
        ...first,
        sessions: rows,
        errors,
        ...(first?.storage || Object.keys(storage).length ? { storage } : {})
      }
    }
  }
}

async function allProfilesSessionList(
  url: URL,
  profiles: readonly string[],
  fetchPage: FetchProfilePage
) {
  const limit = Math.max(0, Number(url.searchParams.get('limit') ?? 20) || 0)
  const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0)
  const created = url.searchParams.get('order') === 'created'
  const reads = await readEachProfile(profiles, (profile) =>
    readProfileSessionRows(url, profile, limit + offset, fetchPage)
  )

  const rows: unknown[] = []
  const totals: Record<string, number> = {}
  const errors: SessionScanError[] = []
  const storage: Record<string, unknown> = {}

  for (const read of reads) {
    if ('error' in read) {
      errors.push({ profile: read.profile, error: read.error })

      continue
    }

    rows.push(...rowsOf(read.data))
    Object.assign(totals, read.data?.profile_totals)
    Object.assign(storage, read.data?.storage)
    errors.push(...(errorsOf(read.data) ?? []))
  }

  const key = created ? (row: any) => Number(row?.started_at || 0) : recencyOf

  return {
    sessions: sortedWindow(rows, key, offset, limit),
    total: Object.values(totals).reduce((sum, n) => sum + (Number(n) || 0), 0),
    profile_totals: totals,
    limit,
    offset,
    errors,
    storage
  }
}

async function allProfilesSidebar(
  url: URL,
  profiles: readonly string[],
  fetchPage: FetchProfilePage
) {
  const cap = (key: string, fallback: number) =>
    Math.min(Math.max(Number(url.searchParams.get(key)) || fallback, 1), PROFILE_SESSION_PAGE_CAP)

  const caps = {
    recents: cap('recents_limit', 20),
    cron: cap('cron_limit', 50),
    messaging: cap('messaging_limit', 100)
  }

  const reads = await readEachProfile(profiles, (profile) => {
    const params = new URLSearchParams(url.searchParams)
    params.set('recents_profile', profile)

    // A registry-routed request also carries its route's `profile`; the gateway checks every
    // selector against the grant, so each read names only the profile it reads.
    if (params.has('profile')) {
      params.set('profile', profile)
    }

    return fetchPage(profile, `${url.pathname}?${params}`)
  })

  const rows: Record<(typeof SIDEBAR_SLICES)[number], unknown[]> = {
    recents: [],
    cron: [],
    messaging: []
  }
  const truncated: Record<string, boolean> = {}
  const usage: Record<string, unknown> = {}
  const errors: SessionScanError[] = []
  const storage: Record<string, unknown> = {}
  const failed: SessionScanError[] = []
  let messagingTotal = 0
  let contributed = false

  for (const read of reads) {
    if ('error' in read) {
      errors.push({ profile: read.profile, error: read.error })
      failed.push({ profile: read.profile, error: read.error })

      continue
    }

    const data = read.data
    Object.assign(storage, data?.storage)
    errors.push(...(errorsOf(data) ?? []))

    // A failed slice has no `sessions` key: the profile's scan failed, it is not empty.
    if (data?.recents?.failed) {
      failed.push(...(errorsOf(data.recents) ?? [{ profile: read.profile, error: '' }]))

      continue
    }

    for (const err of Object.entries(data?.profiles_failed ?? {})) {
      failed.push({ profile: err[0], error: String((err[1] as any)?.error ?? '') })
    }

    for (const key of SIDEBAR_SLICES) {
      rows[key].push(...rowsOf(data?.[key]))
    }

    contributed ||= SIDEBAR_SLICES.some((key) => rowsOf(data?.[key]).length > 0)
    Object.assign(truncated, data?.recents?.profiles_truncated)
    Object.assign(usage, data?.recents?.profiles_usage)
    messagingTotal += Number(data?.messaging?.total) || rowsOf(data?.messaging).length
  }

  const live = profiles.filter((profile) => !(profile in storage))

  if (
    live.length &&
    !contributed &&
    live.every((profile) => failed.some((err) => err.profile === profile))
  ) {
    const failedSlice = (extra = {}) => ({
      failed: true,
      retry: true,
      errors: failed.map((err) => ({ ...err })),
      ...extra
    })

    return {
      recents: failedSlice({ profiles_truncated: {}, profiles_usage: {} }),
      cron: failedSlice(),
      messaging: failedSlice({ total: 0 }),
      errors,
      storage
    }
  }

  const body: Record<string, any> = {
    recents: {
      sessions: sortedWindow(rows.recents, recencyOf, 0, caps.recents),
      profiles_truncated: truncated,
      profiles_usage: usage
    },
    cron: { sessions: sortedWindow(rows.cron, recencyOf, 0, caps.cron) },
    messaging: {
      sessions: sortedWindow(rows.messaging, recencyOf, 0, caps.messaging),
      total: messagingTotal
    },
    errors,
    storage
  }

  const profilesFailed = failedProfiles(failed)

  if (Object.keys(profilesFailed).length) {
    body.profiles_failed = profilesFailed

    for (const key of SIDEBAR_SLICES) {
      body[key].profiles_failed = profilesFailed
      body[key].errors = failed.map((err) => ({ ...err }))
    }
  }

  return body
}

/** An all-profiles session list (`/api/profiles/sessions` or the batched sidebar) assembled
 *  from one read per profile.
 *
 *  A native gateway grant names ONE profile and the gateway refuses `all`, so a local native
 *  backend cannot answer the unified list in one request. Each profile is read with its own
 *  grant (`fetchPage` scopes the path to it) and merged the way the backend merges its own
 *  per-profile scans: recency order, pinned back-fill, per-profile totals, and a profile that
 *  cannot be read reported as a failed profile rather than as an empty one. */
async function fetchAllProfilesSessionsPerProfile(
  path: string,
  profiles: readonly string[],
  fetchPage: FetchProfilePage
): Promise<unknown> {
  const url = new URL(path, 'http://desktop.local')

  return url.pathname.replace(/\/+$/, '') === '/api/profiles/sessions/sidebar'
    ? allProfilesSidebar(url, profiles, fetchPage)
    : allProfilesSessionList(url, profiles, fetchPage)
}

/** Cross-profile reads the gateway builds by scanning every profile: the all-profiles project
 *  tree, the PR scan and the cron job list. The renderer asks for the first two only for the
 *  all-profiles view, so a `profile` already on their path is the route's own scope, not a
 *  selector; the cron list is cross-profile only when it names `all` or no profile. The
 *  per-profile reads carry their own scope and are made with `profileScoped`. */
function isAllProfilesAggregateRequest(
  method: string | undefined,
  path: string | undefined
): boolean {
  if (!path) {
    return false
  }

  let url: URL

  try {
    url = new URL(path, 'http://desktop.local')
  } catch {
    return false
  }

  const pathname = url.pathname.replace(/\/+$/, '')
  const verb = (method || 'GET').toUpperCase()

  return (
    (verb === 'GET' && pathname === '/api/profiles/projects/tree') ||
    (verb === 'POST' && pathname === '/api/profiles/sessions/pull-requests') ||
    (verb === 'GET' &&
      pathname === '/api/cron/jobs' &&
      (url.searchParams.get('profile') || 'all').trim().toLowerCase() === 'all')
  )
}

function mergeTreeById(into: Map<string, any>, entries: any[], childKey: string): void {
  for (const entry of entries) {
    const existing = into.get(entry.id)

    if (!existing) {
      into.set(entry.id, entry)

      continue
    }

    if (childKey === 'sessions') {
      existing.sessions = [...(existing.sessions ?? []), ...(entry.sessions ?? [])]
    } else {
      const children = new Map<string, any>(
        (existing[childKey] ?? []).map((child: any) => [child.id, child])
      )
      mergeTreeById(children, entry[childKey] ?? [], 'sessions')
      existing[childKey] = [...children.values()]
    }

    if ('sessionCount' in existing) {
      existing.sessionCount = (existing.sessionCount || 0) + (entry.sessionCount || 0)
    }
  }
}

// One folder's group from a second profile folded into the first: repos/groups by id, totals added,
// the newest activity and the newest previews across both.
function mergeProjectInto(existing: any, project: any, previewLimit: number) {
  const repos = new Map<string, any>((existing.repos ?? []).map((repo: any) => [repo.id, repo]))
  mergeTreeById(repos, project.repos ?? [], 'groups')
  existing.repos = [...repos.values()]

  for (const total of ['sessionCount', 'totalTokens', 'totalCostUsd']) {
    existing[total] = (existing[total] || 0) + (project[total] || 0)
  }

  existing.lastActive = Math.max(existing.lastActive || 0, project.lastActive || 0)
  existing.previewSessions = [
    ...(existing.previewSessions ?? []),
    ...(project.previewSessions ?? [])
  ]
    .sort((a, b) => recencyOf(b) - recencyOf(a))
    .slice(0, previewLimit)
}

// The gateway's own cross-profile merge (`_merge_profile_tree`), keyed by the folder key each
// per-profile read reports: one group per folder, a declared project wins over another
// profile's auto entry, totals add up, and the previews are the newest across profiles.
function mergeProfileProjectTrees(reads: ProfileRead[], previewLimit: number) {
  const merged = new Map<string, any>()
  const scopedSessionIds: unknown[] = []
  const errors: SessionScanError[] = []

  for (const read of reads) {
    if ('error' in read) {
      errors.push({ profile: read.profile, error: read.error })

      continue
    }

    scopedSessionIds.push(
      ...(Array.isArray(read.data?.scoped_session_ids) ? read.data.scoped_session_ids : [])
    )
    errors.push(...(errorsOf(read.data) ?? []))

    for (const incoming of Array.isArray(read.data?.projects) ? read.data.projects : []) {
      let project = incoming
      const key = String(project.mergeKey ?? project.path ?? project.id)
      let existing = merged.get(key)

      if (!existing) {
        merged.set(key, project)

        continue
      }

      if (existing.isAuto && !project.isAuto) {
        ;[existing, project] = [project, existing]
        merged.set(key, existing)
      }

      mergeProjectInto(existing, project, previewLimit)
    }
  }

  const projects = [...merged.values()].sort((a, b) => (b.lastActive || 0) - (a.lastActive || 0))

  return { projects, active_id: null, scoped_session_ids: scopedSessionIds, errors }
}

function mergeProfilePullRequests(reads: ProfileRead[]) {
  const pullRequests: Record<string, unknown> = {}
  let scanned: unknown[] = []

  // Profile order, like the gateway's scan: a later profile's match wins.
  for (const read of reads) {
    if (!('error' in read)) {
      Object.assign(pullRequests, read.data?.pull_requests)
      scanned = Array.isArray(read.data?.scanned) ? read.data.scanned : scanned
    }
  }

  // `scanned` lets the caller stop asking about an id. An unread profile scanned nothing, so
  // only the ids that did resolve are settled.
  return {
    pull_requests: pullRequests,
    scanned: reads.some((read) => 'error' in read) ? Object.keys(pullRequests) : scanned
  }
}

// The gateway's own cross-profile list (`_list_cron_jobs_sync`): a job copied into a second
// profile is listed once, the default profile's copy winning, and a job without an id is never
// folded. A profile that cannot be read is left out, as the gateway logs and skips it.
function mergeProfileCronJobs(reads: ProfileRead[]) {
  const byId = new Map<string, any>()
  const unkeyed: unknown[] = []

  for (const read of reads) {
    if ('error' in read || !Array.isArray(read.data)) {
      continue
    }

    for (const job of read.data) {
      if (!job || typeof job !== 'object') {
        continue
      }

      const id = job.id || job.job_id

      if (!id || id === 'unknown') {
        unkeyed.push(job)

        continue
      }

      const existing = byId.get(id)

      if (!existing || (job.is_default_profile && !existing.is_default_profile)) {
        byId.set(id, job)
      }
    }
  }

  return [...byId.values(), ...unkeyed]
}

/** The all-profiles project tree, PR scan or cron list, assembled from one read per profile.
 *
 *  A native gateway grant names ONE profile, so each profile is read with its own grant
 *  (`fetchProfile` gets the path scoped to it). A profile that cannot be read is reported in
 *  `errors`; when none can be read the call fails, as the single request would have. */
async function fetchAllProfilesAggregatePerProfile(
  path: string,
  profiles: readonly string[],
  fetchProfile: FetchProfilePage
): Promise<unknown> {
  const url = new URL(path, 'http://desktop.local')

  const reads = await readEachProfile(profiles, (profile) => {
    const params = new URLSearchParams(url.searchParams)
    params.set('profile', profile)

    return fetchProfile(profile, `${url.pathname}?${params}`)
  })

  if (!reads.some((read) => !('error' in read))) {
    throw new Error(
      reads.map((read) => ('error' in read ? `${read.profile}: ${read.error}` : '')).join('; ') ||
        'No profiles to read'
    )
  }

  const pathname = url.pathname.replace(/\/+$/, '')

  if (pathname === '/api/profiles/projects/tree') {
    return mergeProfileProjectTrees(
      reads,
      Math.max(0, Number(url.searchParams.get('preview_limit') ?? 3) || 0)
    )
  }

  if (pathname === '/api/cron/jobs') {
    return mergeProfileCronJobs(reads)
  }

  return mergeProfilePullRequests(reads)
}

/** Whether a request asks for every profile at once. */
export function spansAllProfiles(method: string, path: string): boolean {
  return (
    isAllProfilesSessionListRequest(method, path) || isAllProfilesAggregateRequest(method, path)
  )
}

/** Answers such a request with one read per profile. */
export function readAllProfiles(
  method: string,
  path: string,
  profiles: readonly string[],
  fetchPage: FetchProfilePage
): Promise<unknown> {
  return isAllProfilesSessionListRequest(method, path)
    ? fetchAllProfilesSessionsPerProfile(path, profiles, fetchPage)
    : fetchAllProfilesAggregatePerProfile(path, profiles, fetchPage)
}
