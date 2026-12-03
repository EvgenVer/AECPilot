// First on purpose: moves `userData` of an installed tree under `<root>/data` (T39)
// before any module below reads it.
import './data-root'
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  nativeTheme,
  safeStorage,
  session,
  shell,
  webContents
} from 'electron'
import type { OpenDialogOptions } from 'electron'
import * as fs from 'node:fs'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { homedir, hostname } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { randomUUID } from 'node:crypto'
import type { ChildProcess } from 'node:child_process'
import { decideExternalLink, isOwnRendererUrl } from './external-link-policy'
import { openExternalInBackground, openExternalReporting } from './external-open'
import { installThirdPartyNotices } from './third-party-notices'
import { installUpdateCheck } from './update-check'
import { currentRole } from './install-mode'
import { loadOrCreateServerToken, rotateServerToken } from './server-token'
import { createServerTray, type ServerTray } from './server-tray'
import { serverKeyRows } from './server-keys-pure'
import { openServerKeysWindow } from './server-keys-window'
import {
  joinRemote,
  parseServerRequest,
  parseServerState,
  projectCwdFromAnswer,
  projectNameFromJson,
  remoteDocumentPath,
  renameProjectJson,
  sameRemotePath,
  SERVER_REQUEST_FILE,
  SERVER_STATE_FILE,
  serializeServerRequest,
  serializeServerState,
  sourceRootFromProjectJson,
  sourcesFromProjectJson,
  type ServerRequest,
  type ServerRequestResult,
  type ServerScanState,
  type ServerState
} from './remote-project-pure'
import { applyPermissionPolicy, grantMicrophone } from './permission-policy'
import {
  AUTOWRITE_FILE,
  decideNoteWrite,
  mergeBackgroundReview,
  NOTE_FILES,
  NOTE_LIMITS,
  parseAutowrite,
  serializeAutowrite
} from './memory-notes-pure'
import {
  type ConfigScalarResult,
  ensureNestedList,
  ensureNestedScalar,
  ensureSectionList,
  ensureSectionScalar,
  ensureTopLevelList,
  forceSectionScalar,
  upgradeNestedList,
  upgradeSectionList
} from './config-yaml-pure'
import { isQuickEntryTarget } from './quick-entry-pure'
import { sessionToFollow } from './session-follow-pure'
import { planSelectPaths, type SelectPathsRequest } from './select-paths-pure'
import { claimCue, type ClaimState } from './ambient-claim-pure'
import {
  closeHud,
  hudState,
  beginHudMove,
  endHudMove,
  moveHudBy,
  onHudChanged,
  openHud,
  setHudBounds,
  setHudIgnoreMouse,
  setHudSession,
  setHudVibrancy,
  stopHud
} from './hud'
import {
  planAppWindow,
  planBrowserWindow,
  planSessionWindow,
  windowUrl,
  type WindowPlan
} from './windows-pure'
import { projectFenceRoots } from './project-fence'
import { isNetworkPath, locateDocument } from './document-locate-pure'
import { startVaultWatch, type VaultWatch } from './vault-watch'
import {
  openWorkbench,
  exposeAgentToolsForE2e,
  readyWorkbenchAgentEnv,
  type AgentServerStore,
  registerWorkbenchIpc,
  stopWorkbenchAgentServer,
  workbenchAgentEnv,
  workbenchFilesChanged
} from './workbench/workbench-host'
import { currentAgentRequest, noteAgentTurn } from './workbench/agent-request'
import { canvasFilesChanged, registerCanvasIpc } from './workbench/canvas-host'
import { registerCanvasHelper } from './workbench/canvas-helper'
import { describeElements, readCanvasElements } from './workbench/canvas-tools'
import { isCanvasName } from './workbench/canvas-store'
import { closeWorkbenchWindows, registerWorkbenchWindowIpc } from './workbench/workbench-windows'
import {
  attachToTask,
  missingAttachments,
  setAgentAssignee,
  workbenchReady
} from './workbench/workbench-host'
import { abandonAgentRuns, type AgentSessionRunner } from './workbench/agent-assignee'
import { attachmentPath, droppedFileAllowed, opensAsDocument } from './workbench/attachments-pure'
import { decideReveal, revealAllowed, revealOutsideError } from './reveal-path-pure'
import {
  discardBackups,
  saveBackupOut,
  saveFileOut,
  saveImageOut,
  selectSavePath
} from './save-out'
import { installNotifications, showNativeNotification } from './native-notify'
import { installPowerWatch, isOnBattery } from './power'
import { installAppLog, logDirectory, logRendererError, recentLogs } from './app-log'
import {
  configureConnection,
  connectionMode,
  connectionToken,
  connectionView,
  remoteTarget,
  saveConnection,
  sshSettings
} from './connection'
import { readConnectionInput, wsUrlFor, type SshSettings } from './connection-pure'
import { probeRemoteServer } from './connection-probe-pure'
import {
  probeSsh,
  reachablePreviewUrl,
  sshConfigHosts,
  sshResolveHost,
  startSshTunnel,
  stopSshTunnel
} from './ssh'
import { readSshTarget, type SshTarget } from './ssh-pure'
import {
  applyProjectSkills,
  configureProjectSkills,
  projectSkillsView,
  setProjectSkillsTrust
} from './project-skills'
import { hideQuickEntry, registerQuickEntry, unregisterQuickEntry } from './quick-entry'
import { loadAgentLanguage, saveAgentLanguage } from './agent-language'
import { loadUiLanguage, registerUiLanguageIpc } from './ui-language'
import { applySoulLanguage, soulLanguageLine } from './agent-language-pure'
import { createdProfileByRest, inheritMainSoul } from './soul-inherit-pure'
import {
  noteResume,
  noteSuspend,
  noteWorking,
  releaseKeepAwake,
  restoreKeepAwake,
  setKeepAwakeMode
} from './keep-awake'
import { parseKeepAwakeMode } from './keep-awake-pure'
import { applyZoom, installZoomShortcuts, setZoomPercent, zoomPercent } from './zoom'
import { levelForPercent } from './zoom-pure'
import {
  imageMime,
  isInside,
  isPreviewableImage,
  PREVIEW_MAX_BYTES,
  previewOutsideProjectError,
  resolveArtifactPath
} from './artifact-files-pure'
import { hermesRest, type RestTarget } from './hermes-rest'
import { readRemoteDataUrl, readRemoteDocument, statRemoteFile } from './remote-files'
import { configureRoster, listRoster } from './roster'
import {
  mergeActiveWork,
  normalizeActiveWork,
  quitPromptFor,
  type ActiveWork,
  type QuitPrompt
} from './quit-guard-pure'
import { f12Payload, shouldBlockDevtoolsKey, shouldForwardF12 } from './devtools-block-pure'
import { createMinimizeToTray, executableIcon } from './minimize-to-tray'
import { isDevtoolsBlocked, restoreDevtoolsBlocked, setDevtoolsBlocked } from './devtools-block'
import { installPreviewGuestGuard } from './preview-guest'
import { preparedJournal } from './prepared-submissions'
import { writeFileAtomicSync } from './atomic-file'
import { saveTextFileAs } from './save-text-file'
import { registerStreamWorkClock } from './stream-work-clock'
import { previewPartitionForProfile } from '../renderer/src/donor/hermes-electron/preview-guest-throttle'
import {
  beginPreviewGuestActivity,
  clearPreviewJarForProfile,
  endPreviewGuestActivity,
  executePreviewGuestScript,
  holdOwnerAwake
} from './preview-guest-activity'
import { installBrowserNavGestures, installPreviewGuestHidden } from './preview-nav'
import { readWindowBelow } from './os-windows'
import { readEditCommand, readSpellcheckAction } from './context-menu-pure'
import {
  addWordToGuestDictionary,
  applySpellcheckAction,
  configureSpellChecker,
  copyImageAtLastGesture,
  installContextMenuBridge
} from './context-menu'
import { installMediaProtocol, registerMediaScheme } from './media-proxy'
import { filesLiveOnCoreMachine } from './remote-files-pure'
import { decideGraphMark, PROJECT_SOURCE_ID } from './graph-scope-pure'
import { decideIndexTarget, includePlan, type IndexTarget } from './index-actions-pure'
import { applyIngestEvent, failureOf } from './ingest-progress-pure'
import { readFactsAnswer } from './memory-facts-pure'
import { GRAPH_ENV_VARS, readGraphReadiness } from './graph-access-pure'
import type {
  CuratorStatus,
  GatewayRpcOutcome,
  DataProvidersState,
  GraphAccessState,
  GraphAddState,
  GraphScopeKind,
  IngestState,
  LearningGraph,
  McpLiveStatus,
  McpServerSummary,
  MemoryFactsAnswer,
  ProjectSource,
  SkillRow
} from '../shared/ipc'
import { classifyAttachment, IMAGE_DIALOG_EXTENSIONS } from '../shared/attachments'
import { GatewayClient, type GatewayDial } from '../shared/gateway/client'
import {
  gatewayDial,
  ensureLocalGatewayAgain,
  gatewayRestTarget,
  localGatewayActive,
  localGatewayEndpoint,
  startLocalGateway,
  stopLocalGateway,
  type GatewayModule
} from './core-gateway'
import {
  coreWire,
  mockGatewayDial,
  mockGatewayRestTarget,
  windowProfile,
  type CoreWire
} from './core-gateway-pure'
import {
  EMPTY_WATERMARK,
  noteEvent,
  planCatchUp,
  readCatchUp,
  tagReplayEpoch,
  type ReplayWatermark
} from './event-replay-pure'
import { readClipboardImagePng } from './clipboard-image-pure'
import {
  applyProjectCwd,
  checkRestCall,
  checkRpcAction,
  checkRpcCall,
  classifyEnvWrite,
  canonicalRoute,
  guardBackupArchiveAccess,
  guardBackupRequest,
  guardRealProfileConsent,
  guardDelegationRouteKeys,
  describeRpcFailure,
  explainProfileDeleteFailure,
  markUntrustedPageText,
  sanitizeRpcParams
} from './gateway-passthrough-pure'
import type {
  GatewayConnectionState,
  GatewayEvent,
  GatewayEventFrame,
  GatewayServerResponse
} from '../shared/gateway/types'
import {
  buildProviderKeyEnv,
  encryptKey,
  isEncryptionAvailable,
  keyEnvVarStatus,
  loadLlmSettings,
  saveLlmSettings,
  setProviderKey,
  storedProviderKeyNames
} from './llm-settings'
import {
  isApprovalMode,
  isCredentialEnvVarName,
  isStorableKeyName,
  isStorableKeyValue,
  mergeApprovalsModeIntoConfigYaml,
  mergeModelIntoConfigYaml,
  parseApprovalsMode,
  validateSaveLlmSettingsPayload,
  withProviderKeyNames
} from './llm-settings-pure'
import {
  DEFAULT_DATA_PROVIDERS,
  MEMORY_EMBEDDERS,
  PROVIDER_PRESETS,
  dataKeyEnvVars,
  dataSectionProvider,
  embeddingChangeWarnings,
  embeddingProbeTarget,
  keepMeasuredWidth,
  memoryProvider,
  parseDataProviders,
  parseEmbeddingWidth,
  parseModelIds,
  pendingEmbeddingSwitch,
  ragProvider,
  readProfileProvider,
  serializeDataProviders,
  type DataProviders,
  type MemoryProviderSettings,
  type ProfileProvider
} from './provider-presets-pure'
import {
  APPROVAL_DENY,
  AUTO_LOAD_SKILLS,
  CORE_OPT_OUTS,
  DEFERRED_TOOLS,
  DISABLED_SKILLS,
  PREVIOUS_AUTO_LOAD_SKILLS,
  PREVIOUS_DEFERRED_TOOLS
} from './agent-defaults-pure'
import { MEM0_DISTRIBUTIONS, distributionsInstalled } from './core-packages-pure'
import {
  filterNotLoaded,
  FILTER_STATUS_COMMAND,
  filterLoaded,
  startsTurn,
  turnSessionId
} from './secret-filter-guard-pure'
import {
  addSourceToProject,
  createProject,
  getProjectSettings,
  getScanIntervalSeconds,
  updateProjectSettings,
  getSourceStatusResult,
  getSourceTreeResult,
  listIndexExclude,
  listProjectIndex,
  listProjectSources,
  openProject,
  removeSourceFromProject,
  renameSource,
  type OpenProject
} from './project-manager'
import {
  CHECKPOINT_MARKERS,
  resolveCheckpointScope,
  type CheckpointScope
} from './checkpoint-scope-pure'
import {
  isValidProfileName,
  parseActiveProfile,
  parseProfileList,
  refuseProfileDeletion
} from './profiles-pure'
import { loadRecents, recordRecent } from './recents'
import { restoreLastProject } from './restore-project'
import { runDetach, runScan } from './scan-runner'
import { ScanScheduler } from './scan-scheduler'
import { sessionIdsForProject, tagSessionProject, untaggedSessionIds } from './session-projects'
import { isInsideAttachmentsDir, readAttachmentDataUrl, saveAttachment } from './attachments'
import { rememberPickedPath, wasPickedByUser, wasPickedOrIsKnown } from './picked-paths'
import { previewWatchCount, startPreviewWatch, stopPreviewWatch } from './preview-watch'
import { decideOpenPreviewExternal } from './preview-external-pure'
import { decideWatch, realPathAllowed, watchOutsideError } from './preview-watch-pure'
import {
  decodePreviewText,
  type DirEntry,
  PREVIEW_TEXT_MAX_BYTES,
  visibleDirEntries
} from './preview-read-pure'
import { decideWrite, realPathWritable, writeOutsideError } from './preview-write-pure'
import { cropCapture } from './preview-capture-pure'
import { resolveSourceContentRel, resolveSourceEntryRel } from './source-tree'
import {
  buildVaultTree,
  createDirEntry,
  createFileEntry,
  renameEntry,
  resolveVaultContentRel,
  resolveVaultEntryRel,
  writeVaultFile
} from './vault-fs'
import type { ScanReportEnvelope } from '../shared/ipc'
import { mainT } from './i18n'
import { LocalEmbeddings, localKeyEnvSync, localTargetSync } from './local-embeddings'
import { discardLeftoverBackups } from './backup-archive-pure'
import { Dictation, dictationInstalled, holdVoiceConfig } from './dictation'
import { isDictationUpload, requestProfile } from './dictation-pure'
import {
  downloadedModelId,
  LOCAL_PROVIDER,
  modelIdForFile,
  RECOMMENDED_EMBEDDING
} from './local-embeddings-pure'

interface ServeHandle {
  proc: ChildProcess
  port: number
  host: string
  wsUrl: string
  token: string
}

interface ServeModule extends GatewayModule {
  startServe: (opts?: {
    port?: number
    host?: string
    extraEnv?: Record<string, string>
    /** Постоянный токен серверной установки (T32/T35); без него — новый на запуск. */
    token?: string
  }) => Promise<ServeHandle>
  waitHealthy: (handle: ServeHandle, timeoutMs?: number) => Promise<unknown>
  stopServe: (
    handle: ServeHandle,
    opts?: { gracefulTimeoutMs?: number; portTimeoutMs?: number }
  ) => Promise<void>
  HERMES_HOME_DIR: string
}

// runtime/serve.mjs resolves its own paths (HERMES_BIN, HERMES_HOME_DIR, …)
// relative to its own file location, which only works if it keeps living at
// runtime/serve.mjs on disk — a static `import` would let electron-vite
// inline its source into out/main/index.js, breaking that resolution. The
// runtime-computed specifier (built from __dirname, not a literal string)
// keeps this a real dynamic import that Rollup can't inline.
// Packaged, __dirname is `resources/app.asar/out/main`, so the same four levels up
// land on the install root, where `runtime/` ships beside the exe as extraFiles —
// outside the asar (measured on the installed tree, tasks T22/T40).
async function loadServeModule(): Promise<ServeModule> {
  const specifier = pathToFileURL(join(__dirname, '../../../../runtime/serve.mjs')).href
  const mod = (await import(/* @vite-ignore */ specifier)) as ServeModule
  knownHermesHome = mod.HERMES_HOME_DIR
  return mod
}

/** The profile directory once `serve.mjs` has been loaded — which every spawn
 *  that needs `buildExtraEnv` does first (task 3G.3). */
let knownHermesHome: string | null = null

/** The agent's provider (`model.provider` of the profile) and the person's choice
 *  for RAG and memory (`aec-providers.json`, task 3G.46, D-172). A file that is not
 *  there reads as empty: no agent provider, or «as the agent». */
function readDataProviderInputs(hermesHome: string): {
  agent: ProfileProvider
  choices: DataProviders
} {
  const read = (name: string): string | null => {
    try {
      return readFileSync(join(hermesHome, name), 'utf-8')
    } catch {
      return null
    }
  }
  return {
    agent: readProfileProvider(read('config.yaml') ?? ''),
    choices: parseDataProviders(read('aec-providers.json'))
  }
}

/** `AEC_RAG_*` for the RAG provider (tasks 3G.3, 3G.46): the agent's by default, or
 *  the person's own choice. Names and addresses only. Without a usable provider only
 *  the reason goes in (`AEC_RAG_UNAVAILABLE`, task 3G.49): the server answers every
 *  call with it, and the agent passes on a reason and a place instead of «not set». */
function ragEnvFromProfile(hermesHome: string | null): Record<string, string> {
  if (!hermesHome) return {}
  const { agent, choices } = readDataProviderInputs(hermesHome)
  // Review T84: with the core elsewhere the local server is never started here — the
  // index then gets the reason in words, not a 127.0.0.1 address nobody answers.
  const local = localRemoteReason() ? null : localTargetSync(hermesHome)
  const rag = ragProvider(agent, choices, local)
  return rag.ok ? rag.env : { AEC_RAG_UNAVAILABLE: rag.reason }
}

/** Why the local embedding model cannot run with this connection; `null` — it can. */
function localRemoteReason(): string | null {
  return remoteTarget() !== undefined || connectionMode() === 'ssh' || currentRole() === 'client'
    ? mainT('local.remote')
    : null
}

// --- Локальная модель эмбеддингов (задача T83, UR53) ------------------------
//
// Решения владельца 2026-11-18: процесс ведёт приложение (поднимает, когда выбрана
// локальная модель, гасит при выходе), модель лежит в своей папке ядра
// `aec/embedding-models`. Движок — сборка llama.cpp ядра (UR39). См.
// `local-embeddings.ts`.
const localEmbeddings = new LocalEmbeddings({
  hermesHome: async () => (await loadServeModule()).HERMES_HOME_DIR,
  python: async () => (await loadServeModule()).ticketRuntime(),
  rest: (path, options) => hermesRest(restTarget(), path, { ...options, timeoutMs: 60_000 }),
  remoteReason: localRemoteReason,
  chosen: async () =>
    readDataProviderInputs((await loadServeModule()).HERMES_HOME_DIR).choices.rag.provider ===
    LOCAL_PROVIDER,
  onChange: () => {
    void localEmbeddings
      .status()
      .then((status) => broadcastToWindows('local-embeddings:changed', status))
      .catch(() => {})
  }
})

// --- Локальная диктовка (задача T59, UR49) ----------------------------------
//
// Модель распознавания скачивается один раз с согласия человека в профиль ядра
// (`aec/dictation-models`), распознаёт ядро в своём процессе. См. `dictation.ts`.
const dictation = new Dictation({
  hermesHome: async () => (await loadServeModule()).HERMES_HOME_DIR,
  python: async () => (await loadServeModule()).ticketRuntime(),
  remote: () => localRemoteReason() !== null,
  // Стенд с подставным шлюзом: ядра этой установки за ним нет, спрашивать её пакеты не о чем.
  ...(process.env.AEC_GATEWAY_URL ? { probeEngine: () => Promise.resolve(true) } : {}),
  coreConfig: (profile) =>
    hermesRest(
      restTarget(),
      profile ? `/api/config?profile=${encodeURIComponent(profile)}` : '/api/config'
    ),
  onChange: () => {
    void dictation
      .status()
      .then((status) => {
        broadcastToWindows('dictation:changed', status)
        serverTray?.setDictation(status)
      })
      .catch(() => {})
  }
})

/** Локальная модель выбрана — поднять процесс; нет — погасить, освободив память
 *  видеокарты. Порт мог смениться (прежний занят): открытый проект тогда получает
 *  новый адрес тем же путём, что и смену провайдера. */
async function syncLocalEmbeddings(): Promise<void> {
  const hermesHome = (await loadServeModule()).HERMES_HOME_DIR
  const { choices } = readDataProviderInputs(hermesHome)
  if (choices.rag.provider !== LOCAL_PROVIDER) {
    localEmbeddings.stop()
    return
  }
  const before = localTargetSync(hermesHome)?.baseUrl
  await localEmbeddings.ensureRunning()
  if (currentProject && localTargetSync(hermesHome)?.baseUrl !== before) {
    await registerAecSourcesForProject(currentProject.vaultPath)
  }
}

/** Задачи 3G.4 (D-157), 3G.46 (D-172): провайдер второго слоя памяти — свой, если
 *  выбран, иначе как у RAG, а тот по умолчанию как у агента. `null` — провайдера нет
 *  (или у своего адреса не выбраны модели), память остаётся как была. */
function memoryProviderFromProfile(hermesHome: string): MemoryProviderSettings | null {
  const { agent, choices } = readDataProviderInputs(hermesHome)
  const memory = memoryProvider(agent, choices)
  return memory.ok ? memory.settings : null
}

// TODO(Phase 5 / task 5.1): resolved relative to this file's location on
// disk, same as runtime/serve.mjs's own resolution above — revisit once this
// ships inside app.asar.
function agentsTemplatePath(): string {
  return join(__dirname, '../../../../runtime/templates/AGENTS.md')
}

interface RegisterAecSourcesModule {
  registerAecSources: (opts?: { projectJsonPath?: string }) => {
    projectJsonPath: string
    command: string
    configPath: string
    changed: boolean
  }
}

interface RegisterAecRagModule {
  registerAecRag: (opts: { projectJsonPath: string; ragEnv?: Record<string, string> }) => {
    projectJsonPath: string
    command: string
    configPath: string
    changed: boolean
  }
}

// Same dynamic-import rationale as loadServeModule above (task 1.20): a
// static import would let electron-vite inline runtime/register-aec-
// sources.mjs's source into out/main/index.js, breaking its own relative
// import of ./hermes-env.mjs.
// TODO(Phase 5 / task 5.1): same packaged-app caveat as loadServeModule.
async function loadRegisterAecSourcesModule(): Promise<RegisterAecSourcesModule> {
  const specifier = pathToFileURL(
    join(__dirname, '../../../../runtime/register-aec-sources.mjs')
  ).href
  return (await import(/* @vite-ignore */ specifier)) as RegisterAecSourcesModule
}

interface MemoryConfigModule {
  applyMemoryProfile: (opts: {
    hermesHomeDir: string
    vaultPath: string
    provider: MemoryProviderSettings | null
  }) => {
    changed: boolean
    key: string
  }
}

// Задача 5.2, та же причина динамического импорта, что у соседей выше.
async function loadMemoryConfigModule(): Promise<MemoryConfigModule> {
  const specifier = pathToFileURL(join(__dirname, '../../../../runtime/memory-config.mjs')).href
  return (await import(/* @vite-ignore */ specifier)) as MemoryConfigModule
}

interface HermesEnvModule {
  HERMES_SRC_DIR: string
  PYTHON_ARGS: string[]
  PYTHON_BIN: string
  VENV_DIR: string
}

// Задача 5.16: читателю фактов памяти нужен python ЯДРА (mem0 стоит в его venv)
// и корень их исходников. Динамический импорт — та же причина, что у соседей.
async function loadHermesEnvModule(): Promise<HermesEnvModule> {
  const specifier = pathToFileURL(join(__dirname, '../../../../runtime/hermes-env.mjs')).href
  return (await import(/* @vite-ignore */ specifier)) as HermesEnvModule
}

interface SecretFilterModule {
  installSecretFilterEverywhere: (hermesHomeDir: string) => { changed: boolean }
}

/** Плагин в главный профиль и в профиль каждого специалиста (задачи 5.3, 3I.2):
 * ядро ищет плагины только в папке профиля, а копия конфига при создании
 * специалиста плагин не несёт — без него у специалиста нет ни фильтра секретов,
 * ни ключей при мультиплексе (D-195). */
async function armProfiles(): Promise<void> {
  try {
    const { HERMES_HOME_DIR } = await loadServeModule()
    const { installSecretFilterEverywhere } = await loadSecretFilterModule()
    installSecretFilterEverywhere(HERMES_HOME_DIR)
  } catch (error: unknown) {
    console.error('aecpilot: SECRET FILTER NOT INSTALLED, memory writes are unfiltered', error)
  }
}

/** Новый специалист — с плагином и источником ключей (D-195) и с SOUL, который
 *  начинается с SOUL главного агента (3J.4). Зовётся сразу после создания
 *  профиля любым из трёх путей: диалог донора, их страница профилей, наш IPC. */
async function finishNewProfile(name: unknown): Promise<void> {
  await armProfiles()
  if (!isValidProfileName(name)) return
  try {
    const { HERMES_HOME_DIR } = await loadServeModule()
    // T59: у нового профиля свой конфиг — граница голоса нужна и в нём.
    applyVoice(HERMES_HOME_DIR)
    // T99: задачи проекта доступны и специалисту.
    await prepareWorkbenchAgentServer(HERMES_HOME_DIR)
    const mainPath = join(HERMES_HOME_DIR, 'SOUL.md')
    const ownPath = join(HERMES_HOME_DIR, 'profiles', name, 'SOUL.md')
    if (!existsSync(mainPath)) return
    const own = existsSync(ownPath) ? readFileSync(ownPath, 'utf-8') : ''
    const next = inheritMainSoul(own, readFileSync(mainPath, 'utf-8'))
    if (next !== own) writeFileSync(ownPath, next, 'utf-8')
  } catch (error: unknown) {
    console.error('aecpilot: specialist SOUL was not inherited', error)
  }
}

// Задача 5.3, та же причина динамического импорта, что у соседей выше.
async function loadSecretFilterModule(): Promise<SecretFilterModule> {
  const specifier = pathToFileURL(
    join(__dirname, '../../../../runtime/register-secret-filter.mjs')
  ).href
  return (await import(/* @vite-ignore */ specifier)) as SecretFilterModule
}

// Same dynamic-import rationale as the loader above (task 2.12).
async function loadRegisterAecRagModule(): Promise<RegisterAecRagModule> {
  const specifier = pathToFileURL(join(__dirname, '../../../../runtime/register-aec-rag.mjs')).href
  return (await import(/* @vite-ignore */ specifier)) as RegisterAecRagModule
}

interface RegisterAecWorkbenchModule {
  registerAecWorkbench: (opts: { homeDir: string; enabled: boolean }) => {
    changed: boolean
    configPaths: string[]
  }
}

/** Task T99: the port and token of the gateway's `aec-workbench`, encrypted with
 *  safeStorage while a gateway of ours may be running (see `readyWorkbenchAgentEnv`). */
const workbenchAgentStore: AgentServerStore = {
  load() {
    try {
      const file = join(app.getPath('userData'), 'workbench-agent.bin')
      if (!existsSync(file) || !safeStorage.isEncryptionAvailable()) return null
      const value = JSON.parse(safeStorage.decryptString(readFileSync(file))) as unknown
      const { port, token } = (value ?? {}) as { port?: unknown; token?: unknown }
      return typeof port === 'number' && typeof token === 'string' && /^[0-9a-f]{64}$/.test(token)
        ? { port, token }
        : null
    } catch {
      return null
    }
  },
  save(value) {
    try {
      if (!safeStorage.isEncryptionAvailable()) return
      const file = join(app.getPath('userData'), 'workbench-agent.bin')
      writeFileSync(file, safeStorage.encryptString(JSON.stringify(value)))
    } catch (error: unknown) {
      console.warn('aecpilot: could not keep the aec-workbench port', error)
    }
  },
  clear() {
    rmSync(join(app.getPath('userData'), 'workbench-agent.bin'), { force: true })
  }
}

/** Task T99 (decision 0025): starts the `aec-workbench` server and writes its entry
 *  into every profile. Only the full installation serves the board; on the server of
 *  «server + laptop» the entry stays, turned off (UR63). Best effort: without it the
 *  agent has no task tools, the program still starts. */
async function prepareWorkbenchAgentServer(
  hermesHome: string,
  stopStaleGateway?: () => Promise<unknown>
): Promise<void> {
  const enabled = currentRole() === 'full'
  try {
    if (enabled) {
      const { portLost } = await readyWorkbenchAgentEnv(workbenchAgentStore)
      // A gateway that outlived a crash would keep sending the old token to a port that
      // is now someone else's: replace it before this run adopts it.
      if (portLost && stopStaleGateway) await stopStaleGateway()
    }
    const specifier = pathToFileURL(
      join(__dirname, '../../../../runtime/register-aec-workbench.mjs')
    ).href
    const { registerAecWorkbench } = (await import(
      /* @vite-ignore */ specifier
    )) as RegisterAecWorkbenchModule
    registerAecWorkbench({ homeDir: hermesHome, enabled })
  } catch (error: unknown) {
    console.error('aecpilot: could not prepare the aec-workbench MCP server', error)
  }
}

interface RegisterAecRosterModule {
  registerAecRoster: () => { changed: boolean; configPaths: string[] }
  writeRosterSnapshot: (specialists: { name: string; title?: string }[]) => boolean
}

// Same dynamic-import rationale as the loaders above (task 3C.7).
async function loadRegisterAecRosterModule(): Promise<RegisterAecRosterModule> {
  const specifier = pathToFileURL(
    join(__dirname, '../../../../runtime/register-aec-roster.mjs')
  ).href
  return (await import(/* @vite-ignore */ specifier)) as RegisterAecRosterModule
}

/**
 * Держит инструмент обращения в рабочем состоянии (задача 3C.7).
 *
 * ДВЕ РАЗНЫЕ ВЕЩИ, И ТОЛЬКО ОДНА ИЗ НИХ ТРЕБУЕТ ПЕРЕЗАПУСКА:
 *
 * * снимок роестра инструмент читает при каждом вызове — новая запись видна
 *   сразу, перезагружать нечего;
 * * запись в `config.yaml` профиля видна ядру только после `reload.mcp` — оно
 *   держит подключённый MCP-сервер по имени всю жизнь процесса. Поэтому
 *   перезапуск идёт ровно тогда, когда появился профиль без инструмента, то
 *   есть после создания специалиста.
 *
 * Всё лучшее-из-возможного: без собранного пакета (`uv sync` не прогоняли) или
 * при недоступном `config.yaml` роестр обязан открыться и работать — просто
 * обращения по имени не будет, пока условие не поправят.
 */
async function syncRosterTool(specialists: { name: string; title: string }[]): Promise<void> {
  try {
    const { registerAecRoster, writeRosterSnapshot } = await loadRegisterAecRosterModule()
    writeRosterSnapshot(specialists)
    if (registerAecRoster().changed) await reloadMcp()
  } catch (error: unknown) {
    console.error('aecpilot: could not sync the aec-roster tool', error)
  }
}

// reload.mcp shuts down every configured MCP server process-wide (not just
// aec-sources) and reconnects them — cheap enough (local stdio spawns) that
// 15s is generous, but still bounded well under the client's 60s default so
// project:open/create can't hang behind it (review fix, minor 3).
const RELOAD_MCP_TIMEOUT_MS = 15000
/** D-201: a `reload.mcp` asked for while the connection was not ready. */
let mcpReloadOwed = false

/** Forces hermes to disconnect and reconnect every configured MCP server via
 * the `reload.mcp` RPC (`confirm: true`, no live session to warn — see
 * `ReloadMcpParams`'s doc comment in shared/gateway/types.ts for why this is
 * needed at all: hermes caches a connected MCP server by name for the life of
 * the `hermes serve` process and does NOT reconnect it just because its
 * backing data changed underneath it). Still true on 0.20.0, re-measured by
 * `runtime/mcp-project-switch-probe.mjs` (task 1.7.8): their new lazy start
 * from an on-disk schema cache re-fingerprints when the project path in `args`
 * changes, but that only affects the tool LIST — an already-spawned stdio
 * child keeps serving the old project until this reload, and even a brand-new
 * session sees the old sources. Shared by `registerAecSourcesForProject`
 * (task 1.20) and the `sources:add`/`sources:remove` IPC handlers (bugfix:
 * an added/removed source was invisible to the agent until a project switch)
 * — those two only ever rewrite project.json, never config.yaml, so
 * `registerAecSourcesForProject`'s own "config unchanged, skip the reload"
 * gate would never fire a reload for them; they call this unconditionally
 * instead. Best-effort — no gateway connected yet, a timeout, or an RPC error
 * must never block whatever project.json write already succeeded; logged,
 * not thrown. Deliberately does not touch `sessionId`/session state: the
 * active chat session (same project, same cwd) stays alive and picks up the
 * refreshed `aec-sources` data on its very next tool call — see the "does not
 * reset the session" note on the `sources:add`/`sources:remove` handlers. */
async function reloadMcp(): Promise<void> {
  // D-201: a project opened while the core is still starting, or while the
  // gateway client exists but has not connected yet. `hermes serve` read
  // config.yaml when it was spawned — before our rewrite — and the request
  // failed with «gateway connection error»: the agent searched the previous
  // project until the app was restarted. The reload is owed and paid as soon
  // as the connection is ready.
  if (!gateway || gatewayState !== 'ready') {
    mcpReloadOwed = true
    return
  }
  try {
    const result = await gateway.request('reload.mcp', { confirm: true }, RELOAD_MCP_TIMEOUT_MS)
    if (result.status !== 'reloaded') {
      console.error(`aecpilot: reload.mcp did not reload (status=${result.status})`, result.message)
    }
  } catch (error: unknown) {
    console.error('aecpilot: could not reload MCP servers', error)
  }
}

/** Registers the `aec-sources` MCP server against the opened project's
 * `project.json` (task 1.20, mechanic 1.12) — idempotent config.yaml edit —
 * and, only if that edit actually changed anything (review fix, nit 2: an
 * unchanged config means the same project is already registered — tearing
 * down every MCP server for nothing would be pure regression), forces hermes
 * to pick up the new args via `reloadMcp()`.
 * Best-effort throughout — a missing `aec-sources` binary (not built via
 * `uv sync` yet) or a config.yaml write failure must never block opening/
 * creating a project; the agent just won't see this project's sources until
 * the condition is fixed and the project is reopened. */
async function registerAecSourcesForProject(vaultPath: string): Promise<void> {
  const projectJsonPath = join(vaultPath, '.aecpilot', 'project.json')
  let changed = false
  try {
    const { registerAecSources } = await loadRegisterAecSourcesModule()
    ;({ changed } = registerAecSources({ projectJsonPath }))
  } catch (error: unknown) {
    console.error('aecpilot: could not register aec-sources for the opened project', error)
    return
  }

  // `aec-rag` is registered in the same breath and for the same reason (task
  // 2.12): without it the agent has no way to search the project's documents
  // at all, and the `aec-qa` skill would be instructions for tools that are not
  // there. Separately caught — a project whose sources work but whose index
  // does not is still a usable project, and the reverse of that is a failed
  // `uv sync`, not a broken project.
  try {
    const { registerAecRag } = await loadRegisterAecRagModule()
    const { HERMES_HOME_DIR } = await loadServeModule()
    const rag = registerAecRag({ projectJsonPath, ragEnv: ragEnvFromProfile(HERMES_HOME_DIR) })
    changed = changed || rag.changed
  } catch (error: unknown) {
    console.error('aecpilot: could not register aec-rag for the opened project', error)
  }

  // Задача 5.2 (спека `agent-memory.md`): второй слой памяти включается и
  // получает ПРОЕКТНЫЙ скоуп. Отдельным try — профиль без расширенной памяти
  // остаётся рабочим профилем, и человек узнаёт о ней сообщением (5.1б), а не
  // закрытым проектом. Перезагрузки ядра не требует: провайдер грузится заново
  // на каждый ход и перечитывает `mem0.json` (замерено зондом 2026-09-09).
  try {
    const { applyMemoryProfile } = await loadMemoryConfigModule()
    const { HERMES_HOME_DIR } = await loadServeModule()
    applyMemoryProfile({
      hermesHomeDir: HERMES_HOME_DIR,
      vaultPath,
      provider: memoryProviderFromProfile(HERMES_HOME_DIR)
    })
  } catch (error: unknown) {
    console.error('aecpilot: could not apply the memory profile for the opened project', error)
  }

  if (!changed) return
  await reloadMcp()
}

/** Abandons the active chat session on a project switch (task 1.20): the
 * next `chat:submit`/`sessions:new` call creates a fresh session scoped to
 * whichever project is current at that time (`cwd` = its vault, tagged in
 * session-projects.ts) — the minimal scoping the spec calls for, mirroring
 * the sessionId reset `settings:save` already does after a backend restart.
 * Does not close the old session server-side — it simply stops being
 * addressed by this app instance, same as any other superseded async
 * operation in this file. */
function resetActiveSessionForProjectSwitch(): void {
  sessionId = undefined
  sessionEpoch += 1
  ensureSessionPromise = undefined
}

/** D-98 (задача 3F.7). Их рендерер заводит и переключает сессии САМ — через
 * проход `gateway:rpc`, — а всё «наследие» главного процесса (быстрый ввод,
 * панель «Изменения», вложения, ветвление) адресует `sessionId`: сессию,
 * которую главный процесс когда-то завёл сам (`ensureSession` по первому
 * `model:options`) и больше НИКОГДА не менял. Быстрый ввод «в текущую сессию»
 * уходил в сессию-сироту, которой на экране нет.
 *
 * Здесь главный процесс следует за окном: ответ `session.create`/
 * `session.activate`/`session.resume` с `session_id` и есть «текущая сессия»
 * человека — ровно то, что делают `sessions:switch`/`sessions:activate`, только
 * источник — их собственный вызов. Последняя открытая окном сессия — не
 * идеал при плитках и фоновых сессиях, но это та, на которую человек смотрел
 * последней, а не та, которой не видел никогда. */
function followWindowSession(method: string, value: unknown): void {
  const id = sessionToFollow(method, value, sessionId)
  if (id === null) return
  sessionId = id
  sessionEpoch += 1
  ensureSessionPromise = undefined
}

let serveHandle: ServeHandle | undefined
/** What main's socket dials: a fixed URL (`serve`, a remote core, the e2e mock) or, on the
 *  single gateway (decision 0017), a fresh ticketed dial per attempt. */
type GatewayTarget = string | { dial: () => Promise<GatewayDial> }
let gatewayUrl: GatewayTarget | undefined
let stopServeFn: ServeModule['stopServe'] | undefined
let gateway: GatewayClient | undefined
let sessionId: string | undefined
// Tasks 1.3/1.4: the vault currently open, if any — set by project:create or
// project:open. Switching projects mid-session replaces this and (task 1.20)
// abandons the active chat session — see resetActiveSessionForProjectSwitch.
let currentProject: OpenProject | undefined
// Bumped whenever sessions:new/sessions:switch assign sessionId directly, so
// an in-flight ensureSession() create can detect it was superseded and must
// not overwrite the newer sessionId with its own stale result.
let sessionEpoch = 0
let ensureSessionPromise: Promise<string> | undefined
// Task 1.6.B5.23: the profile new/resumed sessions are built against. Undefined
// means the profile `hermes serve` was launched with, which is the only
// behaviour before batch 5. Their `POST /api/profiles/active` does NOT retarget
// a running process (their own comment says so) — passing `profile` on
// session.create/resume is what actually moves a chat to another profile.
let sessionProfile: string | undefined

// Task 1.14: the last completed scan's report, if any — read by
// `scan:get-state` so a renderer that mounts after a scan already finished
// (or between sessions) can hydrate without waiting for the next one. The
// actual scan (spawning the aec-rag CLI) and its schedule live in
// scanScheduler; this and `scanning` below just mirror its callbacks for
// polling/broadcast. Tagged as a `ScanReportEnvelope` (task 1.15 fix-
// iteration 1, review major) — see that type's doc comment for why.
let lastScanReport: ScanReportEnvelope | null = null
let scanning = false

// Runs `aec-rag scan` against whichever project is open *at scan time* (read
// via the closure below, not captured at construction) — one long-lived
// scheduler instance survives project switches; project:create/project:open
// call `.start()` with the newly-opened project's settings.scan_interval_s,
// and a project switch mid-scan just means that in-flight scan's report
// still lands (against the project it was started for), same as any other
// async operation racing a project switch elsewhere in this file.
const scanScheduler = new ScanScheduler<ScanReportEnvelope>(
  () => {
    if (!currentProject) return Promise.reject(new Error(mainT('common.noProjectLc')))
    // Fix-iteration 1 (review major, task 1.15): `vaultPath` is captured
    // here — this runner fires synchronously when the scan *starts*, not
    // when it resolves — so a scan begun against project A stays tagged A
    // even if the user switches to project B before `runScan` returns.
    // Renderer subscribers must drop an envelope whose vaultPath doesn't
    // match the project that's current *for them*.
    const vaultPath = currentProject.vaultPath
    return runScan(vaultPath).then((report) => ({ vaultPath, report }))
  },
  {
    onScanStart: () => {
      scanning = true
      for (const win of BrowserWindow.getAllWindows()) win.webContents.send('scan:state', true)
      writeServerState()
    },
    onReport: (envelope) => {
      scanning = false
      lastScanReport = envelope
      for (const win of BrowserWindow.getAllWindows()) {
        win.webContents.send('scan:state', false)
        win.webContents.send('scan:report', envelope)
      }
      serverLastScan = { at: new Date().toISOString(), ok: true, envelope }
      writeServerState()
    },
    onError: (error: unknown) => {
      scanning = false
      console.error('aecpilot: scan FAIL', error)
      for (const win of BrowserWindow.getAllWindows()) win.webContents.send('scan:state', false)
      serverLastScan = {
        at: new Date().toISOString(),
        ok: false,
        error: error instanceof Error ? error.message : String(error)
      }
      writeServerState()
    }
  }
)

// (Re)starts scanScheduler for a newly opened/created project (task 1.14):
// resets the last report (review fix, minor 4 — otherwise `scan:get-state`
// would hand a freshly-opened project B a report that's actually project A's,
// left over from before the switch), and clamps the configured interval
// (review fix, nit) — project-config.ts's validator only requires
// scan_interval_s > 0, no upper bound, and `setTimeout` silently clamps any
// delay past Node's signed-32-bit max to 1ms, which would otherwise turn an
// absurdly large configured interval into a scan storm.
const MAX_SET_TIMEOUT_MS = 2 ** 31 - 1
function startScanSchedulerForProject(vaultPath: string): void {
  lastScanReport = null
  // То же основание, что и у `scan:trigger`: расписание, которое молча
  // перечитывает чужие документы для чужого ядра, — это трата и путаница.
  if (filesAreRemote()) {
    scanScheduler.stop()
    return
  }
  scanScheduler.start(Math.min(getScanIntervalSeconds(vaultPath) * 1000, MAX_SET_TIMEOUT_MS))
}

// --- Задачи T33/T34: проект на серверной машине (см. remote-project-pure.ts) ---------
//
// Сервер (роль `server`) следит за рабочей папкой своего ядра: клиент меняет её
// RPC `config.set cwd`, и сервер открывает этот проект у себя — регистрация наших
// расширений, расписание сканирования и индекс идут по местным для сервера путям.
// Что сервер держит открытым и чем кончился последний скан, он пишет в
// `<проект>/.aecpilot/server-state.json`; клиент читает это файловым API ядра.

const SERVER_PROJECT_POLL_MS = 5_000
let serverActivatedAt = ''
let serverLastScan: ServerScanState | null = null
let serverPolling = false
/** Рабочая папка ядра на прошлом шаге слежения; `undefined` — ещё не смотрели. */
let lastSeenCoreCwd: string | null | undefined
let serverLastRequest: ServerRequestResult | null = null
let serverStateWrittenAt = 0
let serverRequestBusy = false
/** Ход индексации пишется в состояние не чаще этого (события прогресса идут потоком). */
const SERVER_INGEST_WRITE_MS = 2_000

function writeServerState(): void {
  if (currentRole() !== 'server' || !currentProject || !serverActivatedAt) return
  const state: ServerState = {
    project: currentProject.vaultPath,
    host: hostname(),
    activatedAt: serverActivatedAt,
    scanning,
    lastScan: serverLastScan,
    lastRequest: serverLastRequest,
    ingest: {
      running: ingestState.running,
      error: ingestState.error,
      progress: ingestState.progress,
      lastReport: ingestState.lastReport
    }
  }
  serverStateWrittenAt = Date.now()
  const target = join(currentProject.vaultPath, '.aecpilot', SERVER_STATE_FILE)
  try {
    writeFileSync(`${target}.tmp`, serializeServerState(state), 'utf-8')
    renameSync(`${target}.tmp`, target)
  } catch (error: unknown) {
    console.error('aecpilot: could not write the server state', error)
  }
}

/** Задача T35.1: выполнить просьбу клиента из `.aecpilot/server-request.json` открытого
 *  проекта. Файл удаляется до выполнения — просьба не повторится; итог — в состоянии. */
async function handleServerRequest(): Promise<void> {
  if (serverRequestBusy || currentRole() !== 'server' || !currentProject || !serverActivatedAt) {
    return
  }
  const vaultPath = currentProject.vaultPath
  const file = join(vaultPath, '.aecpilot', SERVER_REQUEST_FILE)
  let text: string
  try {
    text = readFileSync(file, 'utf-8')
    unlinkSync(file)
  } catch {
    return
  }
  const request = parseServerRequest(text)
  if (!request) {
    console.warn('aecpilot: server ignored an unreadable client request')
    return
  }
  serverRequestBusy = true
  let outcome: Omit<ServerRequestResult, 'id' | 'at'>
  try {
    if (request.op === 'add-source') {
      const added = await addSourceToProject(vaultPath, request.rootPath, {
        confirmed: request.confirmed
      })
      if ('needsConfirm' in added) {
        outcome = { ok: false, errors: [], needsConfirm: added.needsConfirm }
      } else if (added.ok) {
        await reloadMcp()
        outcome = { ok: true, errors: [] }
      } else {
        outcome = { ok: false, errors: added.errors }
      }
    } else if (ingestState.running) {
      outcome = { ok: false, errors: [mainT('common.indexingAlreadyRunning')] }
    } else {
      const started = await beginIngest(vaultPath, { full: request.full, rebuild: false })
      outcome = { ok: started.started, errors: started.error ? [started.error] : [] }
    }
  } catch (error: unknown) {
    outcome = { ok: false, errors: [error instanceof Error ? error.message : String(error)] }
  } finally {
    serverRequestBusy = false
  }
  serverLastRequest = { id: request.id, ...outcome, at: new Date().toISOString() }
  writeServerState()
  console.log(`aecpilot: server handled a client request (${request.op}, ok=${outcome.ok})`)
}

/** Один шаг слежения: рабочая папка ядра сменилась — открыть там проект. Папка без
 *  проекта становится проектом с именем папки (имя поправит клиент), но только когда
 *  папку СМЕНИЛИ: без `terminal.cwd` ядро отвечает папкой своего запуска, и делать
 *  проект из неё никто не просил. Папка с чужими `AGENTS.md`/`.aecpilot` не трогается —
 *  это решение человека на сервере. */
async function followServerProject(): Promise<void> {
  if (serverPolling || !gateway || gatewayState !== 'ready') return
  serverPolling = true
  try {
    const cwd = projectCwdFromAnswer(
      await gateway.request('config.get', { key: 'project' }, 10_000)
    )
    const changed =
      lastSeenCoreCwd !== undefined &&
      !(cwd !== null && lastSeenCoreCwd !== null && sameRemotePath(cwd, lastSeenCoreCwd))
    lastSeenCoreCwd = cwd
    if (!cwd || (currentProject && sameRemotePath(cwd, currentProject.vaultPath))) {
      // Проект, восстановленный при старте, — тоже открытый: клиент должен его видеть.
      if (currentProject && !serverActivatedAt) {
        serverActivatedAt = new Date().toISOString()
        writeServerState()
      }
      return
    }
    let opened = openProject(cwd)
    if ('needsInit' in opened) {
      if (!changed) return
      const created = createProject(cwd, opened.suggestedName, agentsTemplatePath(), {
        confirmed: false
      })
      if (!('ok' in created) || !created.ok) {
        console.warn('aecpilot: server did not create a project in the core working folder')
        return
      }
      opened = { ok: true, project: created.project }
    }
    if (!opened.ok) {
      console.warn('aecpilot: server could not open the core working folder as a project')
      return
    }
    serverLastScan = null
    serverActivatedAt = new Date().toISOString()
    await activateOpenedProject(opened.project)
    writeServerState()
    console.log('aecpilot: server project switched by the core working folder')
  } catch (error: unknown) {
    console.warn('aecpilot: server project poll FAIL', error)
  } finally {
    serverPolling = false
  }
}

/** Текст файла на машине ядра или `null` (нет файла, нет связи). */
async function remoteReadText(path: string): Promise<string | null> {
  try {
    const answer = await hermesRest<{ text?: unknown }>(restTarget(), '/api/fs/read-text', {
      query: { path },
      timeoutMs: 15_000
    })
    return typeof answer?.text === 'string' ? answer.text : null
  } catch {
    return null
  }
}

async function readServerState(vaultPath: string): Promise<ServerState | null> {
  const text = await remoteReadText(joinRemote(vaultPath, '.aecpilot', SERVER_STATE_FILE))
  return text ? parseServerState(text) : null
}

// --- Задача T35.1: просьбы клиента серверу (см. remote-project-pure.ts) -------------

/** Сколько ждать итога просьбы: сервер смотрит раз в 5 с, а подключение источника
 *  перезапускает наши расширения в ядре. */
const SERVER_REQUEST_WAIT_MS = 90_000
const SERVER_INGEST_MIRROR_MS = 3_000
let serverIngestMirror: ReturnType<typeof setInterval> | null = null

async function sendServerRequest(
  request: ServerRequest
): Promise<Pick<ServerRequestResult, 'ok' | 'errors' | 'needsConfirm'>> {
  if (!currentProject) return { ok: false, errors: [mainT('common.noProjectLc')] }
  const vaultPath = currentProject.vaultPath
  try {
    await hermesRest(restTarget(), '/api/fs/write-text', {
      method: 'POST',
      body: {
        path: joinRemote(vaultPath, '.aecpilot', SERVER_REQUEST_FILE),
        content: serializeServerRequest(request)
      },
      timeoutMs: 15_000
    })
  } catch (error: unknown) {
    return {
      ok: false,
      errors: [
        mainT('remoteProject.requestFailed', error instanceof Error ? error.message : String(error))
      ]
    }
  }
  const deadline = Date.now() + SERVER_REQUEST_WAIT_MS
  for (;;) {
    const state = await readServerState(vaultPath)
    if (state?.lastRequest?.id === request.id) return state.lastRequest
    if (Date.now() > deadline) {
      return { ok: false, errors: [mainT('remoteProject.serverDidNotAnswer')] }
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 1_500))
  }
}

/** Источники проекта на сервере — из его `project.json`. */
async function remoteSources(): Promise<ProjectSource[]> {
  if (!currentProject) return []
  const text = await remoteReadText(
    joinRemote(currentProject.vaultPath, '.aecpilot', 'project.json')
  )
  return text ? sourcesFromProjectJson(text) : []
}

/** Ход индексации на сервере — в здешний индикатор, пока она идёт. */
function mirrorServerIngest(): void {
  const vaultPath = currentProject?.vaultPath
  if (serverIngestMirror || !vaultPath) return
  const stop = (): void => {
    if (serverIngestMirror) clearInterval(serverIngestMirror)
    serverIngestMirror = null
  }
  const step = async (): Promise<void> => {
    if (!filesAreRemote() || currentProject?.vaultPath !== vaultPath) return stop()
    const ingest = (await readServerState(vaultPath))?.ingest
    if (!ingest) return
    publishIngestState({
      error: ingest.error,
      lastReport: ingest.lastReport as IngestState['lastReport'],
      progress: ingest.progress as IngestState['progress'],
      running: ingest.running,
      stopping: false
    })
    if (!ingest.running) stop()
  }
  serverIngestMirror = setInterval(() => void step(), SERVER_INGEST_MIRROR_MS)
  void step()
}

const REMOTE_PROJECT_FILE = 'remote-project.json'
/** Сколько ждать, пока сервер откроет проект: первая регистрация расширений и
 *  перезагрузка MCP на холодном сервере — десятки секунд. */
const REMOTE_PROJECT_WAIT_MS = 120_000

function saveRemoteProject(project: OpenProject): void {
  try {
    writeFileSync(
      join(app.getPath('userData'), REMOTE_PROJECT_FILE),
      `${JSON.stringify(project, null, 2)}\n`,
      'utf-8'
    )
  } catch (error: unknown) {
    console.error('aecpilot: could not remember the server project', error)
  }
}

function loadRemoteProject(): OpenProject | null {
  try {
    const parsed = JSON.parse(
      readFileSync(join(app.getPath('userData'), REMOTE_PROJECT_FILE), 'utf-8')
    ) as { name?: unknown; vaultPath?: unknown }
    return typeof parsed.vaultPath === 'string' && typeof parsed.name === 'string'
      ? { name: parsed.name, vaultPath: parsed.vaultPath }
      : null
  } catch {
    return null
  }
}

/** Задача T33: открыть (или создать) проект на машине сервера. Клиент меняет рабочую
 *  папку ядра и ждёт, пока сервер подтвердит, что держит этот проект, — только тогда
 *  агент видит его документы. Путь проекта дальше — в написании сервера. */
async function openRemoteProject(
  vaultPath: string,
  requestedName?: string
): Promise<{ ok: true; project: OpenProject } | { ok: false; error: string }> {
  if (!gateway || gatewayState !== 'ready') {
    return { ok: false, error: mainT('common.noCoreConnectionLc') }
  }
  const before = await readServerState(vaultPath)
  let alreadyCwd = false
  try {
    const cwd = projectCwdFromAnswer(
      await gateway.request('config.get', { key: 'project' }, 10_000)
    )
    alreadyCwd = cwd !== null && sameRemotePath(cwd, vaultPath)
  } catch {
    // нет ответа — значит, сменим и подождём подтверждения
  }
  if (!alreadyCwd) {
    try {
      await gateway.request('config.set', { key: 'cwd', value: vaultPath }, 15_000)
    } catch (error: unknown) {
      return {
        ok: false,
        error: mainT(
          'remoteProject.folderRejected',
          error instanceof Error ? error.message : String(error)
        )
      }
    }
  }

  // Подтверждение — состояние сервера для ЭТОЙ папки, записанное после нашей смены
  // (или прежнее, если папка уже была рабочей и сервер её держит).
  const deadline = Date.now() + REMOTE_PROJECT_WAIT_MS
  let state: ServerState | null = null
  for (;;) {
    state = await readServerState(vaultPath)
    const confirmed =
      state !== null &&
      sameRemotePath(state.project, vaultPath) &&
      (alreadyCwd || before === null || state.activatedAt !== before.activatedAt)
    if (confirmed) break
    if (Date.now() > deadline) return { ok: false, error: mainT('remoteProject.serverDidNotOpen') }
    await new Promise((resolveWait) => setTimeout(resolveWait, 1_500))
  }

  const serverPath = state?.project ?? vaultPath
  const projectJsonPath = joinRemote(serverPath, '.aecpilot', 'project.json')
  const jsonText = await remoteReadText(projectJsonPath)
  let name = (jsonText && projectNameFromJson(jsonText)) || basename(serverPath)
  const wanted = requestedName?.trim()
  if (wanted && wanted !== name && jsonText) {
    const renamed = renameProjectJson(jsonText, wanted)
    if (renamed) {
      try {
        await hermesRest(restTarget(), '/api/fs/write-text', {
          method: 'POST',
          body: { path: projectJsonPath, content: renamed },
          timeoutMs: 15_000
        })
        name = wanted
      } catch (error: unknown) {
        console.warn('aecpilot: could not rename the server project', error)
      }
    }
  }

  const project: OpenProject = { name, vaultPath: serverPath }
  currentProject = project
  // The files live on the core's machine: a local watcher would watch nothing.
  watchProjectFolder(null)
  closeWorkbenchWindows()
  void openWorkbench(null)
  saveRemoteProject(project)
  resetActiveSessionForProjectSwitch()
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send('project:opened', project)
  // T35.1: индексация, начатая раньше (с этого или другого клиента), видна сразу.
  mirrorServerIngest()
  return { ok: true, project }
}

let remoteRestoreTried = false

/** После подключения к серверу — тот же проект, что был открыт в прошлый раз. */
async function restoreRemoteProject(): Promise<void> {
  const saved = loadRemoteProject()
  if (!saved) return
  const outcome = await openRemoteProject(saved.vaultPath)
  console.log(`aecpilot: server project restore ${outcome.ok ? 'ok' : 'FAIL'}`)
}

// Mirrors the gateway's connection state so a freshly-loaded renderer can pull
// the current value on mount (see `gateway:get-state`). The initial 'ready'
// fires while no window exists to receive the push, so a push-only channel
// would leave the renderer stuck at 'closed'.
let gatewayState: GatewayConnectionState = 'closed'
/** Payload of the last `gateway.ready` on the current connection (T52): every
 * renderer dial of their 0.23 client waits for one — `gateway:get-ready`. */
let lastGatewayReady: Record<string, unknown> | null = null
/** D-177: перезапуск ядра, обрыв которого окнам не показывается (ключ из окна
 * первого запуска). Состояние копится в `gatewayState` и уходит окнам одним
 * кадром, когда перезапуск закончен. */
let holdGatewayState = false
/** Метод каждого открытого вопроса ядра по его id — чтобы на ответ окна
 * поставить пометку R22 по ИМЕНИ запроса, которого в ответе нет. Запись живёт
 * до ответа или отзыва (`request.cancel`); ядро минтит один id на вопрос. */
const serverRequestMethods = new Map<string, string>()
/** Отметка догона событий: до какого номера кадра окна всё получили. */
let replayWatermark: ReplayWatermark = EMPTY_WATERMARK

/** Wires a `GatewayClient` for `url` into the app: forwards events/state to
 * every window and attempts the initial connect (tolerating failure — the
 * window still opens, chat just won't be able to connect yet). Shared by the
 * normal `hermes serve` startup path and the `AEC_GATEWAY_URL` e2e override
 * (task 0.16), which points this at a mock gateway instead of spawning
 * `hermes serve`. */
async function connectGateway(url: GatewayTarget): Promise<void> {
  // SECURITY: the url embeds the gateway auth token. It is remembered HERE, in
  // main, so a re-dial after the machine wakes (task 3.28) has something to
  // dial; it never crosses IPC and is never logged.
  gatewayUrl = url
  gateway = new GatewayClient(typeof url === 'string' ? { url } : { dial: url.dial })
  replayWatermark = EMPTY_WATERMARK
  lastGatewayReady = null
  gateway.onEvent((event: GatewayEvent) => {
    if (event.type === 'gateway.ready') {
      const payload = (event as { payload?: unknown }).payload
      lastGatewayReady =
        payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
    }
    // Отметка догона ведётся ПО ВСЕМ кадрам, включая чужие сессии и
    // бессессионные: нумерация в шлюзе сквозная, и пропуск кадра здесь
    // означал бы просьбу переслать то, что уже приходило (задача 3.B2г).
    replayWatermark = noteEvent(replayWatermark, event as GatewayEventFrame['params'])

    if (event.type === 'request.cancel') {
      // Отзыв вопроса: карточку снимает то окно, которое её показало.
      const cancelled = event.payload as { id?: unknown } | undefined
      if (typeof cancelled?.id === 'string') serverRequestMethods.delete(cancelled.id)
    }
    // Все кадры, всем окнам (D-97, задача 3F.5). До 20.09.2026 здесь стоял
    // фильтр «только сессия, которую завёл главный процесс» — наследие панели
    // чата фазы 0. Их рендерер заводит сессии САМ, через `gateway:rpc`, и
    // главный процесс их не знает: стоило `model:options` (карточка «С чего
    // начать») завести свою сессию, как ответы в их чате переставали доезжать
    // — ход висел на «загружает ответ» вечно. Мок прятал это, отвечая одним
    // id на каждый `session.create`; вскрылось на моке с разными id. В их
    // приложении сокет был у рендерера, и он видел все кадры — маршрутизация
    // по сессии у них своя (плитки, фоновые сессии).
    rememberMcpStatus(event)
    // D-132: с эпохой их фильтр узнаёт кадр, дошедший двумя их клиентами.
    broadcastToWindows('chat:event', tagReplayEpoch(replayWatermark, event))
  })
  // Вопросы ядра окну (0.21.3, задача 3.B5в): уточнение, подтверждение команды,
  // секрет, sudo, чтение терминала/предпросмотра, согласие на MCP, шаг тура.
  // Идут во ВСЕ окна без фильтра по сессии — фоновая сессия тоже вправе
  // спросить, а какому окну отвечать, решают обработчики донора (чтение
  // предпросмотра — то, чья сессия на экране). Первый ответ на id уходит
  // ядру, остальные глушит клиент.
  gateway.onServerRequest((request) => {
    serverRequestMethods.set(request.id, request.method)
    broadcastToWindows('gateway:server-request', request)
  })
  gateway.onStateChange((state) => {
    const wasReconnecting = gatewayState === 'reconnecting'
    gatewayState = state
    // A dropped connection's ready frame says nothing about the next one.
    if (state !== 'ready') lastGatewayReady = null
    if (holdGatewayState) return
    for (const win of BrowserWindow.getAllWindows()) win.webContents.send('gateway:state', state)

    // Связь вернулась после обрыва — догнать то, что окно пропустило.
    if (state === 'ready' && wasReconnecting) void catchUpAfterReconnect()
    // Review T107: a turn the agent assignee waits for may have ended while the link was
    // down; its task is not left «в работе у агента» for good.
    if (state === 'ready' && wasReconnecting) abandonAgentRuns(mainT('tasks.agentRun.lostLink'))
    // D-201: перезагрузка MCP, которую просили, пока связи не было.
    if (state === 'ready' && mcpReloadOwed) {
      mcpReloadOwed = false
      void reloadMcp()
    }
    // Задача T33: клиент сервера возвращается к проекту, открытому там в прошлый раз.
    if (state === 'ready' && filesAreRemote() && !currentProject && !remoteRestoreTried) {
      remoteRestoreTried = true
      void restoreRemoteProject()
    }
  })

  try {
    await gateway.connect()
  } catch (error: unknown) {
    // Same tolerance as a serve-start failure — the window still
    // opens, the chat just won't be able to connect yet.
    console.error('aecpilot: gateway connect FAIL', error)
  }

  // Задача 3D.4. Снимок роестра кормится отсюда, а не из окна: связь с ядром
  // есть здесь, и она переживает и закрытое окно, и смену поверхности роестра.
  // Опрос идёт и при неудачном `connect()` — клиент сам переподключается, а
  // тик, попавший в момент обрыва, просто ничего не запишет.
  startRosterSnapshotPolling()
}

/** Догон событий после обрыва связи (задача 3.B2г).
 *
 * Обрыв посреди хода — это окно, в котором обычное восстановление бессильно:
 * сессия читается из базы, а строка хода попадает туда по его завершении.
 * Замер `runtime/session-events-probe.mjs`: на одном таком обрыве переигровка
 * вернула 61 дельту, а `session.resume` — ответ ассистента длиной ноль.
 *
 * Кадры уходят окну ТЕМ ЖЕ каналом, что и живые: для него они неотличимы, и
 * код донора не трогается вовсе. */
async function catchUpAfterReconnect(): Promise<void> {
  const client = gateway
  if (!client) return

  // Задача T53.2 (решение 0017): на едином шлюзе догон ведёт их `HermesGateway` в окне —
  // каноническим `session.events.since` с эпохой и номером кадра своей подписки. Наш
  // прежний догон (`last_seen`) шлюз отверг бы как неверные параметры.
  if (windowWire() === 'canonical') {
    console.info('aecpilot: догон событий ведёт окно (единый шлюз)')
    return
  }

  const plan = planCatchUp(replayWatermark, Boolean(sessionId))
  if (plan.action === 'skip') {
    // Тишина здесь законна, но её причина должна быть видна в журнале: иначе
    // «догон не сработал» и «догонять было нечего» выглядят одинаково.
    console.info(`aecpilot: догон событий пропущен (${plan.reason})`)
    return
  }

  try {
    const answer = await client.request('session.events.since', {
      session_id: sessionId ?? '',
      last_seen: plan.lastSeen
    })

    const reading = readCatchUp(replayWatermark, answer)
    replayWatermark = reading.watermark

    for (const frame of reading.deliver) {
      const event = frame.params as GatewayEvent
      if (event.session_id && event.session_id !== sessionId) continue
      rememberMcpStatus(event)
      const tagged = tagReplayEpoch(replayWatermark, event)
      for (const win of BrowserWindow.getAllWindows()) win.webContents.send('chat:event', tagged)
    }

    console.info(
      `aecpilot: догнано событий ${reading.deliver.length}` + (reading.gap ? ' (с пропуском)' : '')
    )

    if (reading.gap) {
      // Дыру догон не закрыл — часть кадров потеряна безвозвратно. Врать об
      // этом нечем: историю окно перечитывает своим путём при восстановлении,
      // и запись в журнале нужна, чтобы потерю можно было объяснить.
      console.warn('aecpilot: часть событий потеряна — кольцо шлюза проехало точку догона')
    }
  } catch (error: unknown) {
    // Старое ядро не знает метода, и это не сбой: догон просто не работает.
    console.warn('aecpilot: догон событий не удался', error)
  }
}

/** Одно сообщение всем живым окнам. */
function broadcastToWindows(channel: string, payload: unknown): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(channel, payload)
  }
}

/** Сколько ждать ответа на проверочный вопрос после пробуждения. Секунда с
 * запасом: шлюз локальный, и если он жив, он отвечает мгновенно. */
const RESUME_PROBE_TIMEOUT_MS = 5000
/** Сколько раз пробовать перезвонить и с каким промежутком. Шлюз просыпается
 * вместе с машиной и может быть ещё не готов принимать соединения. */
const RESUME_REDIAL_ATTEMPTS = 5
const RESUME_REDIAL_DELAY_MS = 3000

/** Проверка связи после пробуждения машины (задача 3.28).
 *
 * Спрашивать имеет смысл ТОЛЬКО когда клиент считает себя подключённым: если он
 * уже переподключается, у него свой отсчёт с нарастающей паузой, и вмешиваться
 * значит его сбить. А `close()` выключает автоматическое переподключение —
 * поэтому за ним обязан идти собственный цикл повторов, иначе неудачный первый
 * звонок оставил бы приложение отключённым навсегда.
 */
async function revalidateGatewayAfterResume(): Promise<void> {
  if (!gateway || !gatewayUrl || gatewayState !== 'ready') return

  try {
    await gateway.request('session.list', { limit: 1 }, RESUME_PROBE_TIMEOUT_MS)
    return
  } catch {
    console.warn('aecpilot: gateway did not answer after resume — re-dialing')
  }

  const url = gatewayUrl
  gateway.close()

  for (let attempt = 0; attempt < RESUME_REDIAL_ATTEMPTS; attempt += 1) {
    await connectGateway(url)
    if (gatewayState === 'ready') return
    await new Promise((resolve) => setTimeout(resolve, RESUME_REDIAL_DELAY_MS))
  }

  console.error('aecpilot: gateway still unreachable after resume')
}

/** Reads `<homeDir>/config.yaml`, merges in the saved model/baseUrl override
 * (task 0.15) via the pure line-based transform, and writes it back if
 * anything changed. Plaintext — model/baseUrl are not secrets. Logs (does
 * not throw) if config.yaml can't be read/parsed as expected, since a
 * missing model override must never block startup or a settings save. */
function applyModelConfigOverride(
  homeDir: string,
  settings: { model?: string; baseUrl?: string }
): void {
  if (!settings.model && !settings.baseUrl) return
  const configPath = join(homeDir, 'config.yaml')
  let original: string
  try {
    original = readFileSync(configPath, 'utf-8')
  } catch (error: unknown) {
    console.error('aecpilot: could not read config.yaml to apply LLM settings', error)
    return
  }
  const merged = mergeModelIntoConfigYaml(original, settings)
  if (merged.unexpectedStructure) {
    console.warn(
      'aecpilot: config.yaml did not have the expected model: mapping — leaving it untouched'
    )
    return
  }
  if (!merged.changed) return
  try {
    writeFileSync(configPath, merged.text, 'utf-8')
  } catch (error: unknown) {
    console.error('aecpilot: could not write config.yaml with LLM settings', error)
  }
}

/** Задачи 3H.4 и T59 — граница голоса (SPEC HX19, UR49) на каждом старте и во всех
 * профилях: слово-активатор выключен, распознавание включено только с нашей моделью на
 * диске и только локальное, русское.
 *
 * Почему не просто снять кнопки. Слово-активатор взводило ОКНО (`wake.start`),
 * и ядро в ответ ставило пакеты распознавания в своё окружение — замер
 * 2026-10-07 нашёл снятые метаданные `numpy` и `onnxruntime` (D-184). Окно
 * больше не взводит, но выключенный конфиг закрывает и вход со стороны ядра:
 * `wake_surface_enabled` и `is_stt_enabled` читают именно эти поля. Синтез
 * речи как инструмент модели выключен отдельно — `agent.disabled_toolsets`
 * (D-67). Неудача здесь не останавливает старт. */
function applyVoice(homeDir: string): void {
  holdVoiceConfig(homeDir, dictationInstalled(homeDir))
}

/** Задача 3.B1д — граница длительности одного прогона агента.
 *
 * ЗАЧЕМ. До 0.20.5 у агента был предел ходов (500), и он был единственной
 * встроенной границей цикла. В 0.20.5 ядро его сняло — обоснованно: предел
 * рвал задачу на середине. Взамен появился бюджет по часам, но ВЫКЛЮЧЕННЫЙ,
 * а сторожа от зацикливания только помечают повтор, никогда не останавливая.
 * Итог без этой правки: зациклившийся агент считает деньги на платной модели,
 * пока человек не остановит его руками. Решение владельца 2026-08-23 — бюджет.
 *
 * ПОЧЕМУ ЧАС. Их же таймаут зависшего ХОДА — 1800 секунд, значит бюджет на
 * весь прогон обязан быть заметно больше одного хода, иначе он будет срабатывать
 * на честной длинной работе. Час даёт запас на многошаговую задачу и при этом
 * превращает «бесконечно» в «до часа». Значение подобрано, а не измерено: точку
 * даст ручная приёмка на настоящем проекте, и менять его человек может прямо в
 * этом файле — правило ниже его выбор не трогает.
 *
 * ЧЕГО ЭТО НЕ ДЕЛАЕТ: не обрывает на полуслове. За 80% бюджета ядро само
 * предупреждает агента, и тот успевает свернуть мысль. */
const RUN_BUDGET_SECONDS = 3600

/**
 * Потолок повторяющихся пробуждений внутри сессии (`/loop`, замечание D-40,
 * решение владельца 2026-08-24).
 *
 * ПОЧЕМУ ЭТО ВООБЩЕ НАС КАСАЕТСЯ. Каталог слэш-команд наш интерфейс берёт у
 * ядра, значит `/loop` появляется в композере БЕЗ нашей работы. Каждый тик —
 * настоящий ход агента, а их умолчание `loops.max_ticks` = 100: одной строкой
 * заводится цикл на сто ходов. Сто — это не умолчание, а ловушка.
 *
 * ЧЕМ ЭТО НЕ ЯВЛЯЕТСЯ: запретом. Дойдя до потолка, ядро ЖДЁТ, а не обрывает —
 * цикл встаёт на паузу с текстом «/loop resume to keep going, /loop stop to end
 * it». Человек продолжает одной командой; счётчик при этом не сбрасывается, то
 * есть каждое «продолжить» покупает следующий тик и спрашивает снова.
 *
 * ЧТОБЫ ИДТИ ДОЛГО, НЕ ПЕРЕСПРАШИВАЯ, число правится прямо в `config.yaml`
 * (`0` = без предела). Правило ниже дописывает ключ ТОЛЬКО если его там нет —
 * выбранное человеком значение переживает все следующие запуски.
 */
const LOOP_MAX_TICKS = 10

/** Провайдер веб-поиска по умолчанию (задача 3E.2, UR32). Пакет `ddgs` стоит в
 * venv ядра; без него ядро ответит честной ошибкой, а не уйдёт на бесключевой
 * ярус — см. `applyWebBackend`. */
const DEFAULT_WEB_BACKEND = 'ddgs'

/** Замечание D-173: на чистом профиле `config.yaml` ещё нет — ядро само его не
 * создаёт, а все правила ниже на отсутствующем файле молча выходят. Итог был:
 * первый запуск шёл без запретов подтверждений, бюджетов, голоса и отключённых
 * наборов инструментов. Пустой файл безопасен: конфиг без `_config_version`
 * ядро считает последней версией и не мигрирует. Существующий не трогается. */
function ensureConfigFile(homeDir: string): void {
  try {
    mkdirSync(homeDir, { recursive: true })
    writeFileSync(join(homeDir, 'config.yaml'), '', { encoding: 'utf-8', flag: 'wx' })
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
      console.error('aecpilot: could not create config.yaml', error)
    }
  }
}

/** Дописывает умолчание в `config.yaml`, не трогая уже выбранное человеком. */
function applyConfigDefault(
  homeDir: string,
  section: string,
  key: string,
  value: boolean | number | string,
  what: string
): void {
  applyConfigMerge(homeDir, section, what, (text) => ensureSectionScalar(text, section, key, value))
}

/** Общая половина правил выше: прочитать `config.yaml`, применить чистое
 * слияние, записать, только если оно что-то поменяло. */
function applyConfigMerge(
  homeDir: string,
  section: string,
  what: string,
  merge: (text: string) => ConfigScalarResult
): void {
  const configPath = join(homeDir, 'config.yaml')

  let original: string
  try {
    original = readFileSync(configPath, 'utf-8')
  } catch (error: unknown) {
    console.error(`aecpilot: could not read config.yaml to apply ${what}`, error)
    return
  }

  const merged = merge(original)
  if (merged.unexpectedStructure) {
    console.warn(`aecpilot: config.yaml has a ${section}: scalar — leaving ${what} untouched`)
    return
  }
  if (!merged.changed) return

  try {
    writeFileSync(configPath, merged.text, 'utf-8')
  } catch (error: unknown) {
    console.error(`aecpilot: could not write config.yaml with ${what}`, error)
  }
}

function applyRunBudget(homeDir: string): void {
  applyConfigDefault(homeDir, 'agent', 'run_budget_seconds', RUN_BUDGET_SECONDS, 'the run budget')
}

function applyLoopBudget(homeDir: string): void {
  applyConfigDefault(homeDir, 'loops', 'max_ticks', LOOP_MAX_TICKS, 'the loop tick budget')
}

/** Задача 3.B4д (решение владельца 2026-09-14, интервью 3.B4б). Два умолчания
 * ядра 0.21.2, которые нам не подходят, закрепляются в профиле — именно
 * УМОЛЧАНИЕМ: человек правит значение в том же файле, и правило его больше
 * не трогает.
 *
 * `sessions.auto_prune` — с 0.21.2 `true`: удалять завершённые сессии старше
 * 90 дней при старте. У `hermes serve` этот код не исполняется вовсе
 * (`reading-0.21.2.md` §2.2); строка страхует историю разговоров (UR4) на
 * случай ручного `hermes` на нашем профиле или переноса вызова в `serve`.
 *
 * `nous.guest` — бесплатный ярус их облака: без настроенного провайдера ядро
 * само заводит анонимную личность Nous. Их облако — SPEC HX3; сегодня код
 * стоит за их же флагом предрелиза, и `false` закрепляет отказ на случай,
 * когда флаг снимут.
 *
 * `updates.check` — задача 3.B5д (решение владельца 2026-09-15, замечание
 * D-88, SPEC R10). Каждый старт шлюза ходит на `api.github.com` сравнить наш
 * HEAD с их `main` (`prefetch_update_check` → `check_for_updates(passive=True)`
 * в `hermes_cli/banner.py`) и пишет `.update_check` в профиль. Пин по SHA
 * делает это бесполезным, а исходящего запроса ядра нет на экране каналов.
 * Passive-ветка чтит ключ: `updates.check: false` — и запроса нет. */
function applyCoreOptOuts(homeDir: string): void {
  applyConfigDefault(homeDir, 'sessions', 'auto_prune', false, 'the session auto-prune opt-out')
  applyConfigDefault(homeDir, 'nous', 'guest', false, 'the Nous free-tier opt-out')
  applyConfigDefault(homeDir, 'updates', 'check', false, 'the core update-check opt-out')
  // Задача 3.B6г. С ядра 0.21.5 найденный на PATH `bw` или `op` САМ становится
  // источником логинов для их сейфа автозаполнения — отказ только явным
  // `enabled: false` (`agent/vault_backends/base.py::is_enabled`). Сейф — HX24,
  // поэтому оба менеджера закрываются тем же их ключом. Секреты в окружение
  // (`secrets.*`) это не затрагивает: там нужен явный `enabled: true`.
  for (const manager of ['bitwarden', 'onepassword']) {
    applyConfigMerge(homeDir, 'vault', `the ${manager} vault opt-out`, (text) =>
      ensureNestedScalar(text, 'vault', manager, 'enabled', false)
    )
  }
  // Задача T20.5: умолчания ядра 0.22 — ленивые установки, чужие логины,
  // коннекторы Nous, общая телеметрия, проверка обновлений плагинов.
  for (const { path, value, what } of CORE_OPT_OUTS) {
    if (path.length === 2) applyConfigDefault(homeDir, path[0], path[1], value, what)
    else
      applyConfigMerge(homeDir, path[0], what, (text) =>
        ensureNestedScalar(text, path[0], path[1], path[2], value)
      )
  }
  // Задача T89 (HX36, техдолг ревью): вход браузера агента и предпросмотра настоящим профилем
  // браузера человека выключается ВСЕГДА, а не только когда ключа нет: сборка T86 могла его
  // включить. Сохранение настроек окна включить его не может (`guardRealProfileConsent`).
  applyConfigMerge(homeDir, 'browser', 'the real-profile browser off (HX36)', (text) =>
    forceSectionScalar(text, 'browser', 'use_real_profile', false)
  )
  // Задача 3G.10 (UR42): канбан, браузер и сейф — за поиском инструментов.
  // Ключ заменяет их умолчание целиком, поэтому оно внутри списка. Наш прежний
  // список (ядро 0.21.5) заменяется новым, свой список человека — нет (T20.5).
  applyConfigMerge(homeDir, 'tools', 'the deferred tools upgrade', (text) =>
    upgradeNestedList(
      text,
      'tools',
      'tool_search',
      'defer',
      PREVIOUS_DEFERRED_TOOLS,
      DEFERRED_TOOLS
    )
  )
  applyConfigMerge(homeDir, 'tools', 'the deferred tools', (text) =>
    ensureNestedList(text, 'tools', 'tool_search', 'defer', DEFERRED_TOOLS)
  )
  // UR5 (T20.5): навык ответа по источникам загружен в каждой новой сессии; T70 (UR51) —
  // и правило записи в Revit, 2026-12-01 (UR50) — в ЛИРУ. Любой наш прежний список
  // заменяется новым, свой — нет.
  for (const previous of PREVIOUS_AUTO_LOAD_SKILLS) {
    applyConfigMerge(homeDir, 'skills', 'the auto-loaded skills upgrade', (text) =>
      upgradeSectionList(text, 'skills', 'auto_load', previous, AUTO_LOAD_SKILLS)
    )
  }
  applyConfigMerge(homeDir, 'skills', 'the auto-loaded skills', (text) =>
    ensureSectionList(text, 'skills', 'auto_load', AUTO_LOAD_SKILLS)
  )
  // Задача 3G.11 (UR42): навыки ядра не про проектирование выключены умолчанием.
  applyConfigMerge(homeDir, 'skills', 'the disabled skills', (text) =>
    ensureSectionList(text, 'skills', 'disabled', DISABLED_SKILLS)
  )
}

/** Задача 3E.2 — ВЫБОР ПРОВАЙДЕРА ВЕБ-ПОИСКА, а не его включение.
 *
 * Поиск у агента был и до этой задачи, и в этом всё дело. Без записанного
 * выбора ядро идёт по лестнице автоопределения и заканчивает БЕСКЛЮЧЕВЫМ
 * ярусом: запрос уходит на публичную точку Exa (`plugins/web/keyless_mcp.py`,
 * замерено 2026-09-05 — `use_keyless('exa','')` вернул True). То есть запросы
 * человека покидали машину через третью сторону, которую никто не выбирал и
 * человеку не назвал. Для продукта, отказавшегося от иконок сайтов, чтобы не
 * платить исходящим запросом за картинку (HX21), это не мелочь.
 *
 * `web.backend` записан у ядра как ОКОНЧАТЕЛЬНЫЙ: «stored selection is final —
 * no availability probe, no fallback», чтобы сломанный выбор давал честную
 * ошибку вместо тихого перенаправления (`tools/web_tools.py::_get_backend`).
 * Это ровно то поведение, которого требует задача: молчаливый отказ — дефект.
 *
 * Умолчание `ddgs` — решение владельца 2026-09-05 («по максимуму все
 * провайдеры, по умолчанию DuckDuckGo»). Ключа не требует, запрос идёт с
 * машины человека прямо в DuckDuckGo, а не через чужой ретранслятор. Выбор,
 * сделанный человеком в их панели настроек, переживает перезапуск — правило
 * `applyConfigDefault` дописывает ключ только когда его нет. */
function applyWebBackend(homeDir: string): void {
  applyConfigDefault(homeDir, 'web', 'backend', DEFAULT_WEB_BACKEND, 'the web search provider')
}

/**
 * Задача 3E.3 (UR31), ПЕРЕПИСАНА решением владельца 2026-09-08 (задача 3E.17).
 *
 * ЧТО ЗДЕСЬ БЫЛО И ПОЧЕМУ ЭТОГО БОЛЬШЕ НЕТ. Задача 3E.3 записывала
 * `browser.backend: "off"` — их же документированный способ вернуть встроенный
 * набор из десяти узких инструментов (`browser_navigate`, `browser_click`, …).
 * Основанием были три требования: R19 (скрытых ходов нет — `browser_click(ref)`
 * человек читает в ленте, а `browser_exec(code=…)` виден только тем, что он
 * был), R21 (разрушающее подтверждает человек, а код в отдельном демоне
 * `detect_dangerous_command` не видит вовсе) и R22 (действия в странице видны).
 *
 * ВЛАДЕЛЕЦ ВЫБРАЛ ДРУГОЕ, и цена предъявлена ему полностью: берём `browser_exec`
 * — «SOTA web harness», их собственная оценка, — и вместе с ним все три
 * следствия выше плюс четвёртое: `uvx browser-use` тянет пакет с PyPI В МОМЕНТ
 * ВЫЗОВА, без нашего веттинга и без работы офлайн (спрошено отдельным вопросом,
 * ответ — «оставить как у донора»). Записано словами в SPEC R21 и UR32, чтобы
 * цена не растворилась в фразе «браузер стал мощнее».
 *
 * ПОЭТОМУ КЛЮЧА ЗДЕСЬ БОЛЬШЕ НЕТ — и это не «вернули умолчание», а решение с
 * последствием: при пустом `browser.backend` ядро включало режим Browser Use CLI.
 * С ядра 0.23.0 (задача T51) выбора больше нет вовсе: десять узких инструментов и
 * `agent-browser` ядро убрало, `browser_exec` — единственный браузер, и он идёт через
 * `browser-harness` из venv ядра (`tools/browser_use_cli.py::_find_cli`), то есть
 * больше не тянет пакет с PyPI в момент вызова.
 *
 * СТАРЫЙ КЛЮЧ `browser.backend` МЫ НЕ ТРОГАЕМ — и с 0.23.0 это не нужно: миграция
 * конфига ядра v52 удаляет его сама (разбор `runtime/contracts/reading-0.23.0.md`),
 * а без узких инструментов ему и нечего выбирать.
 *
 * `cloud_provider: "local"` ОСТАЁТСЯ. Это другой вопрос — ГДЕ работает браузер,
 * а не какой формы инструмент. Их строка «★ recommended · free · Headless
 * Chromium, no API key needed»; облачные (Browserbase, Firecrawl, Nous
 * Subscription) остаются в их панели со своими ключами и без нашего
 * вмешательства.
 *
 * Выбор человека не трогается: `applyConfigDefault` дописывает ключ только
 * когда его нет.
 */
function applyBrowserBackend(homeDir: string): void {
  applyConfigDefault(homeDir, 'browser', 'cloud_provider', 'local', 'where the browser runs')
}

/**
 * Задача 3E.7 (риск R21) — ПОДТВЕРЖДАЕТ ЧЕЛОВЕК, и это записано, а не унаследовано.
 *
 * У ядра три режима: `manual` — спрашивает человека, `smart` — решает
 * вспомогательная модель, `off` — не спрашивает никого. R21 говорит
 * «подтверждение ЧЕЛОВЕКОМ на разрушающие команды», то есть подходит ровно
 * один из трёх.
 *
 * ПОЧЕМУ НЕ ПОЛОЖИТЬСЯ НА УМОЛЧАНИЕ ЯДРА — ЗАМЕРЕНО, А НЕ ВЫЧИТАНО. Чтение
 * кода вводит в заблуждение: `_get_approval_mode` кончается на
 * `.get("mode", "manual")`, и по исходнику кажется, что без ключа будет
 * `manual`. На деле оно читает УЖЕ СЛИТЫЙ конфиг, а в шаблоне умолчаний ядра
 * стоит `"mode": "smart"` — то есть запасное значение не срабатывает никогда.
 * Прогон `node runtime/execution-boundary.mjs` на профиле без блока
 * `approvals:` печатает `smart` (замерено 2026-09-07).
 *
 * Цена этого была бы двойной: разрушающую команду подтверждала бы модель
 * вместо человека (R21 говорит «человеком»), а наш экран настроек показывал бы
 * при этом `manual` — наш `parseApprovalsMode` без блока отвечает именно так.
 * То есть не отказ, а уверенный неверный ответ про настройку безопасности.
 *
 * Выбор человека не трогается: `applyConfigDefault` дописывает ключ только
 * когда его нет, а наш экран настроек (задача 0.17) правит его же.
 */
function applyApprovalsMode(homeDir: string): void {
  applyConfigDefault(homeDir, 'approvals', 'mode', 'manual', 'the approvals mode')
  // D-165: CLI ядра мимо наших карточек согласия — запрещён безусловно. Свой
  // список `deny` человека не трогается (ключ есть — файл не меняется).
  applyConfigMerge(homeDir, 'approvals', 'the command deny rules', (text) =>
    ensureSectionList(text, 'approvals', 'deny', APPROVAL_DENY)
  )
}

/**
 * Задача 3E.13 (UR38) — ДОСКА ЗАДАЧ, КОТОРОЙ УПРАВЛЯЕТ АГЕНТ.
 *
 * Их ядро прячет инструменты доски от обычного разговора НАМЕРЕННО, и это
 * записано их же словами: «Humans running `hermes chat` without the kanban
 * toolset see zero kanban tools» (`tools/kanban_tools.py::_check_kanban_mode`).
 * Дверей к доске у них ровно две: рабочий, порождённый диспетчером
 * (`HERMES_KANBAN_TASK` + проверка владения), либо профиль, у которого
 * `kanban` записан в `toolsets`. Первая дверь — про их флот воркеров, у нас
 * такого хоста нет; вторая — наша.
 *
 * ЗАМЕРЕНО, А НЕ ВЫЧИТАНО (`node runtime/kanban-probe.mjs`, 2026-09-07). До
 * этой записи: REST доски отвечал `200` и без единого включения, набор
 * `kanban` стоял среди 22 включённых у десктопной сессии, — а агент на прямую
 * просьбу завести задачу отвечал «я не вижу инструмента kanban_create», и в
 * ходе не было НИ ОДНОГО вызова инструмента. То есть доска у нас была
 * читаемой и мёртвой: UR38 говорит «канбан, которым агент управляет сам».
 *
 * ЧТО ЭТО ОТКРЫВАЕТ И ЧЕГО НЕ ОТКРЫВАЕТ. Ключ `toolsets` в их конфиге читает
 * ровно один потребитель — этот шлюз доски (второй, `hermes_cli/dump.py`, это
 * диагностика). Список ВКЛЮЧЁННЫХ наборов считается в другом месте и по
 * другим ключам (`_load_enabled_toolsets`: `HERMES_TUI_TOOLSETS` и рабочая
 * поза), поэтому запись сюда ничего не сужает — проверено отдельно, потому
 * что ровно так нас однажды подвёл `platform_toolsets` (замечание D-66:
 * десктопная сессия получала 8 наборов вместо 19).
 *
 * ЦЕНУ НАЗЫВАЮ ЧЕСТНО. Вместе с жизненным циклом задачи открывается и
 * `_check_kanban_orchestrator_mode` — `kanban_list` и `kanban_unblock`, то
 * есть маршрутизация доски целиком. У них эта поверхность принадлежит
 * профилям-оркестраторам (`techlead`), а не собеседнику человека. Для нас это
 * и есть требование: доской управляет тот же агент, с которым человек
 * разговаривает, — другого у продукта нет.
 *
 * `hermes-cli` в списке — их собственное умолчание (`config_defaults.py`), и
 * оно остаётся: мы ДОБАВЛЯЕМ набор, а не подменяем список. Свой блок
 * `toolsets:` человека не трогается вовсе — правило то же, что у всех
 * умолчаний выше.
 *
 * ЭТОТ КЛЮЧ НЕ ВКЛЮЧАЕТ ИНСТРУМЕНТЫ МОДЕЛИ — он открывает доску, и только.
 * Замерено при задаче 3E.19: попытка добавить сюда третий набор (`video`) не
 * изменила НИ ОДНОГО предложенного инструмента. Причина в том же, что написано
 * выше: список наборов модели считает `_get_platform_tools`, а он читает
 * `platform_toolsets`, а не `toolsets`. Соседняя функция ниже — про тот ключ.
 */
function applyKanbanToolset(homeDir: string): void {
  const configPath = join(homeDir, 'config.yaml')

  let original: string
  try {
    original = readFileSync(configPath, 'utf-8')
  } catch (error: unknown) {
    console.error('aecpilot: could not read config.yaml to apply the kanban toolset', error)
    return
  }

  const merged = ensureTopLevelList(original, 'toolsets', ['hermes-cli', 'kanban'])
  if (!merged.changed) return

  try {
    writeFileSync(configPath, merged.text, 'utf-8')
  } catch (error: unknown) {
    console.error('aecpilot: could not write config.yaml with the kanban toolset', error)
  }
}

/**
 * Задача 3E.19 — понимание видео предложено модели (SPEC UR33, решение
 * владельца 2026-09-08).
 *
 * ПОЧЕМУ ЭТО НЕ ОДНА СТРОКА В СОСЕДНЕЙ ФУНКЦИИ. У ядра есть список наборов,
 * выключенных по умолчанию (`_DEFAULT_OFF_TOOLSETS`,
 * `hermes_cli/tools_config.py:159`): `video`, `video_gen`, `spotify`,
 * `discord`, `discord_admin`, `homeassistant`, `x_search`, `a2a`. Такой набор
 * выживает фильтрацию ТОЛЬКО будучи названным явно — их словами, «anything the
 * user explicitly listed … must survive», — и «явно» означает `platform_toolsets`,
 * потому что именно его читает `_get_platform_tools`. Ключ `toolsets` к
 * инструментам модели отношения не имеет (см. выше).
 *
 * И ЭТО ТОТ САМЫЙ КЛЮЧ, КОТОРЫЙ ОДНАЖДЫ ОБРЕЗАЛ НАС С 19 НАБОРОВ ДО 8
 * (замечание D-66): он задаёт СПИСОК РАЗРЕШЁННОГО. Поэтому рядом с `video`
 * обязателен `hermes-cli` — их разбор «смешанного списка» тогда берёт наш явный
 * набор И разворачивает их составной, вместо того чтобы оставить один наш.
 * Цена записана тестом рядом: пропажа `hermes-cli` из этого списка — поломка.
 *
 * ЗАМЕРЕНО ДО И ПОСЛЕ, инструментами модели, а не наборами: 53 предложенных
 * инструмента → 54, ни один не пропал, добавился ровно `video_analyze`
 * (в собранном виде каталог к тому же переходит на их мост `tool_search` —
 * это их механизм для больших каталогов, а не потеря). Генерация видео
 * (`video_gen`) остаётся выключенной: её исключает SPEC HX11 поимённо, и в
 * список она не попадает.
 *
 * ВЫКЛЮЧЕН 2026-09-28 (задача 3G.10, SPEC UR42 и уточнение UR33): `video_analyze`
 * остаётся в объёме, но по умолчанию выключен — включается в настройках наборов.
 * Профиль с нашими прежними умолчаниями получает новое (`upgradeSectionList`);
 * их панель сохраняет выбор человека развёрнутым отсортированным списком без
 * `hermes-cli` (`_save_platform_tools`), поэтому с нашим прежним он не совпадёт.
 */
const CLI_TOOLSETS = ['hermes-cli', 'kanban']
const PREVIOUS_CLI_TOOLSETS = [
  ['hermes-cli', 'video'],
  ['hermes-cli', 'video', 'kanban']
]

function applyVideoToolset(homeDir: string): void {
  const configPath = join(homeDir, 'config.yaml')

  let original: string
  try {
    original = readFileSync(configPath, 'utf-8')
  } catch (error: unknown) {
    console.error('aecpilot: could not read config.yaml to apply the video toolset', error)
    return
  }

  // Дефект D-129: на ядре 0.21.3 `kanban` из верхнего `toolsets` (функция выше)
  // до сессии больше не доходит — `_get_platform_tools` разворачивает `hermes-cli`
  // в наборы без него, и агент не видел ни одного `kanban_*` (UR38). Набор должен
  // быть назван здесь. Профиль с нашим прежним умолчанием получает новое; список,
  // который человек поменял сам, не трогается (`upgradeSectionList`).
  const ensured = ensureSectionList(original, 'platform_toolsets', 'cli', CLI_TOOLSETS)
  const merged =
    ensured.changed || ensured.unexpectedStructure
      ? ensured
      : PREVIOUS_CLI_TOOLSETS.reduce(
          (result, previous) =>
            result.changed
              ? result
              : upgradeSectionList(original, 'platform_toolsets', 'cli', previous, CLI_TOOLSETS),
          ensured
        )
  if (merged.unexpectedStructure) {
    console.warn(
      'aecpilot: config.yaml has a platform_toolsets: scalar — leaving the video toolset alone'
    )
    return
  }
  if (!merged.changed) return

  try {
    writeFileSync(configPath, merged.text, 'utf-8')
  } catch (error: unknown) {
    console.error('aecpilot: could not write config.yaml with the video toolset', error)
  }
}

/**
 * Замечание D-67 — SPEC HX19 в силе НЕ ТОЛЬКО НА БУМАГЕ.
 *
 * HX19 (решение владельца 2026-09-05) говорит: «Ответ агента вслух (`tts_tool`)
 * … не входит в объём». Реестр инструментов записывает `text_to_speech` как
 * исключённый по HX19 — а замер показывал обратное: свежий профиль отдавал
 * десктопной сессии набор `tts` среди 22 включённых, то есть инструмент был
 * предложен модели. Исключение, записанное только в документе, — это не
 * исключение.
 *
 * ПОЧЕМУ ИМЕННО `agent.disabled_toolsets`. У ядра есть второй ключ,
 * `platform_toolsets`, и он выглядит подходящим — но именно он однажды тихо
 * обрезал нашего агента с 19 наборов до 8 (замечание D-66), потому что задаёт
 * СПИСОК РАЗРЕШЁННЫХ, а не запрет. `disabled_toolsets` вычитается ПОСЛЕ всех
 * правил (`hermes_cli/tools_config.py`: «This runs last so it overrides
 * everything above») и трогает ровно названный набор.
 *
 * ЧЕГО ЭТО НЕ ДЕЛАЕТ И ЧТО ОСТАЁТСЯ ВОПРОСОМ. Речь тут только об ИНСТРУМЕНТЕ
 * модели. Голосовая поверхность самого окна (кнопка «прочитать вслух» у ответа,
 * авточтение, непрерывный разговор — задача 3.7a, `lib/voice-playback.ts`) идёт
 * не через инструмент, а прямо в `/api/audio/speak-stream`, и этой правкой не
 * затрагивается. Она противоречит той же HX19, и это отдельная находка D-72:
 * снимать делённую поверхность — решение владельца, а не правка по дороге.
 *
 * ВТОРОЙ ВЫЧИТАЕМЫЙ НАБОР — `project` (задача 3E.20, решение владельца
 * 2026-09-08, SPEC HX23). В нём ровно один инструмент, `desktop_project`: он
 * даёт АГЕНТУ создавать «Проекты» ядра и переключаться между ними, а шлюз при
 * этом переносит рабочую папку живой сессии. Основание исключения — граница
 * источников R7: переключая проект, агент менял бы и рабочую папку, и набор
 * видимых ему источников, то есть сам расширял бы себе доступ к файлам.
 *
 * Почему это вообще потребовалось вычитать: набор приходит не из нашего
 * конфига, а из их `_gui_surface_toolsets` — шлюз добавляет «поверхностные»
 * наборы десктопной сессии сам, и замер 2026-09-08 показал `project` среди 21
 * включённого. Наши собственные каналы `project:*` к этому отношения не имеют и
 * продолжают работать: исключается инструмент МОДЕЛИ, а не поверхность проекта.
 *
 * Выбор человека не трогается: свой блок `agent.disabled_toolsets` переживает
 * все следующие запуски.
 */
function applyDisabledToolsets(homeDir: string): void {
  const configPath = join(homeDir, 'config.yaml')

  let original: string
  try {
    original = readFileSync(configPath, 'utf-8')
  } catch (error: unknown) {
    console.error('aecpilot: could not read config.yaml to apply the disabled toolsets', error)
    return
  }

  const merged = ensureSectionList(original, 'agent', 'disabled_toolsets', ['tts', 'project'])
  if (merged.unexpectedStructure) {
    console.warn('aecpilot: config.yaml has an agent: scalar — leaving the disabled toolsets alone')
    return
  }
  if (!merged.changed) return

  try {
    writeFileSync(configPath, merged.text, 'utf-8')
  } catch (error: unknown) {
    console.error('aecpilot: could not write config.yaml with the disabled toolsets', error)
  }
}

/** Builds the spawn-env override for `startServe` (task 0.15, extended to a
 * provider map by 1.6.B2.5): every stored credential env var that decrypts on
 * this machine. SECURITY: the decrypted values live in this object only long
 * enough to be handed to `startServe`'s child_process spawn — never logged,
 * never returned from here to anything but that call. */
function buildExtraEnv(): Record<string, string> {
  return {
    ...ragEnvFromProfile(knownHermesHome),
    ...withProviderKeyNames({ ...buildProviderKeyEnv(), ...localKeyEnv() })
  }
}

/** The local embedding server's key (stage 5 security review), for the processes that
 *  reach it; none when the core runs elsewhere — there it is never started. */
function localKeyEnv(): Record<string, string> {
  return localRemoteReason() ? {} : localKeyEnvSync(knownHermesHome)
}

/** `buildExtraEnv` plus the `aec-workbench` port and token (task T99), for the processes
 *  that run the agent — the gateway and `serve` — and no others (review T99): indexing
 *  and exclusions have no use for them. They ride with the provider keys because under
 *  the profile multiplexer the core renders `${VAR}` only from a profile's secrets, which
 *  our secret source fills from this list of names. */
function buildAgentEnv(): Record<string, string> {
  return {
    ...ragEnvFromProfile(knownHermesHome),
    ...withProviderKeyNames({ ...buildProviderKeyEnv(), ...localKeyEnv(), ...workbenchAgentEnv() })
  }
}

/** Lazily creates the initial chat session (task 0.11) and caches its id.
 * Concurrent callers await the same in-flight creation rather than racing
 * separate `session.create` calls. The `sessions:new`/`sessions:switch`
 * handlers (task 0.14) also update `sessionId` directly once a session
 * already exists via them. */
async function ensureSession(): Promise<string> {
  if (sessionId) return sessionId
  if (!gateway) throw new Error('cannot create a chat session — gateway is not connected')
  if (!ensureSessionPromise) {
    const epoch = sessionEpoch
    const project = currentProject
    ensureSessionPromise = gateway
      .request('session.create', {
        source: sessionSource(),
        // Task 1.20 (docs/history/specs/workspace-sources.md § API — "working dir агента
        // = vault"): only sent when a project is open, so a Phase 0-style
        // chat with no project keeps falling back to the gateway's own
        // launch cwd, unchanged.
        ...(project ? { cwd: project.vaultPath } : {}),
        ...(sessionProfile ? { profile: sessionProfile } : {})
      })
      .then((result) => {
        if (sessionEpoch !== epoch) {
          throw new Error('session changed during submit — try again')
        }
        sessionId = result.session_id
        if (project && result.stored_session_id) {
          tagSessionProject(result.stored_session_id, project.vaultPath)
        }
        return sessionId
      })
      .finally(() => {
        ensureSessionPromise = undefined
      })
  }
  return ensureSessionPromise
}

/** Окна, открытые НА КОНКРЕТНОЙ сессии (задача 3.14). Их контракт говорит
 * «открыть ИЛИ показать»: второй вызов на ту же сессию обязан поднять уже
 * открытое окно, иначе кнопка плодит копии одного разговора. */
const sessionWindows = new Map<string, BrowserWindow>()

/** Вынесенные вкладки браузера (задача 3E.5, UR31). Тот же контракт «открыть
 * ИЛИ показать»: второе нажатие на ту же вкладку поднимает её окно, а не
 * плодит копии одной страницы. Закрытие окна возвращает вкладку в панель —
 * их сторона слушает `browser-popout:closed` и приставляет её обратно.
 */
const browserWindows = new Map<string, BrowserWindow>()

/** Задача 3E.11 (UR35). «В каких чатах прямо сейчас идёт ход» — по окнам.
 *
 * Знает об этом только окно, а перехватить выход может только главный процесс;
 * карта и есть мост между ними. Ключ — `webContents.id`, потому что окон может
 * быть несколько и одну сессию видно из двух сразу. */
const activeWorkByWindow = new Map<number, ActiveWork>()

// Задача 3G.23 (D-146). Окна, у которых F12 назначен командой: нажатие уходит
// им, а не Chromium (их `f12ShortcutActiveWindows`).
const f12ShortcutWindows = new Set<number>()

// Задача 3G.23 (D-146). Трей заводится при старте, до первого окна; главное
// окно — первое обычное окно приложения, и закрытие прячет в трей только его,
// как у них.
let minimizeToTray: ReturnType<typeof createMinimizeToTray> | undefined
let trayPrimary: BrowserWindow | null = null

/** The main window brought to the front — from the tray and from a click on an OS
 *  notification (never another window of the app: board, Gantt, canvases, the hidden
 *  canvas helper). A main window closed to the tray is shown; none at all — a new one. */
/** A path as it really is — links followed, 8.3 short names expanded — or the path itself
 *  when it does not exist (full review 2026-12-02, M3). */
function realPathOrSelf(p: string): string {
  try {
    return fs.realpathSync.native(p)
  } catch {
    return p
  }
}

/** Full review 2026-12-02 (M5): which local file a preview guest may load — the open
 *  project, its sources, our attachments folder or a file the person picked — judged both
 *  as written and as it really is, so a link inside the project cannot lead out. */
function previewGuestFileAllowed(absPath: string): boolean {
  const vaultPath = currentProject?.vaultPath
  const roots = vaultPath
    ? [
        ...projectFenceRoots(vaultPath),
        ...listProjectSources(vaultPath).flatMap((s) => [s.root_path, realPathOrSelf(s.root_path)])
      ]
    : []
  const admitted = (candidate: string): boolean =>
    isInside(roots, candidate) ||
    isInsideAttachmentsDir(ATTACHMENTS_DIR, candidate) ||
    wasPickedByUser(candidate)
  return admitted(absPath) && admitted(realPathOrSelf(absPath))
}

function raiseMainWindow(): void {
  const win = trayPrimary && !trayPrimary.isDestroyed() ? trayPrimary : createWindow()
  if (win.isMinimized()) win.restore()
  if (!win.isVisible()) win.show()
  win.focus()
}

function createWindow(plan: WindowPlan = planAppWindow()): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 840,
    show: process.env.AEC_SMOKE !== '1' && !plan.hidden,
    // Decision 0028 (T115): the installed exe carries our icon; a development run is
    // electron.exe, so the window is given the same picture from build/.
    ...(app.isPackaged ? {} : { icon: join(__dirname, '../../build/icon.png') }),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Задача 3E.5 (UR31). Выключатель, который держал HX13: без него
      // `<webview>` в панели предпросмотра существует, но мёртв. HX13
      // отменён решением владельца 05.09.2026, и цена названа в самой
      // записи — произвольная страница становится входом в контекст
      // агента. Поэтому включается он ПОСЛЕ 3E.4, а не вместе с ней:
      // текст страницы приходит модели в рамке «данные, не инструкции»,
      // а уход за пределы источника спрашивает человека
      // (`preview-nav-policy.ts`, подключён ниже к гостю).
      //
      // Три другие настройки НЕ ослабляются и остаются под тем же
      // стражем e2e: гость живёт в своём процессе, а не в нашем.
      webviewTag: true
    }
  })

  // Задача 3.29. Падение САМОГО процесса окна их аварийный экран поймать не
  // может — он умирает вместе с ним. Здесь остаётся единственный след, и без
  // него «окно вдруг стало пустым» не отличить ни от чего другого.
  win.webContents.on('render-process-gone', (_event, details) => {
    console.error(
      `aecpilot: renderer process gone (${details.reason}, exitCode ${details.exitCode})`
    )
  })

  win.webContents.on('unresponsive', () => console.warn('aecpilot: renderer unresponsive'))

  // Задача 3E.11. Запрет F12, если человек его включил. Гасится ровно эта
  // клавиша и ровно здесь — до того, как её увидит Chromium.
  win.webContents.on('before-input-event', (event, input) => {
    // Задача 3G.23: назначенный F12 окно получает первым.
    if (shouldForwardF12(input, f12ShortcutWindows.has(win.webContents.id))) {
      event.preventDefault()
      win.webContents.send('f12-shortcut', f12Payload(input))
      return
    }
    if (shouldBlockDevtoolsKey(input, isDevtoolsBlocked())) event.preventDefault()
  })

  const primary =
    Object.keys(plan.query).length === 0 && (!trayPrimary || trayPrimary.isDestroyed())
  if (primary) trayPrimary = win
  minimizeToTray?.registerWindow(win, { closeToTray: primary })

  // Задача 3E.11. Сводка «в каких чатах идёт ход» приходит из окна и живёт до
  // его смерти: сводка мёртвого окна, оставшаяся в карте, спрашивала бы о
  // работе, которой давно нет.
  const contentsId = win.webContents.id
  win.webContents.once('destroyed', () => {
    activeWorkByWindow.delete(contentsId)
    noteWorking(mergeActiveWork(activeWorkByWindow.values()).count > 0)
    f12ShortcutWindows.delete(contentsId)
  })

  // Задача 3E.10: координаты правого клика и факты орфографии — то, что видит
  // только главный процесс.
  installContextMenuBridge(win)

  // Задача 3E.5 (UR31): жесты «назад/вперёд» боковыми кнопками мыши и свайпом.
  // Без перехвата Chromium применил бы их к документу САМОГО приложения.
  installBrowserNavGestures(win)

  // Task 3.26: the saved interface scale applies to every window, including a
  // second one opened later, and Ctrl +/-/0 changes it from anywhere.
  applyZoom(win.webContents)
  installZoomShortcuts(win)

  // Task 1.6.4a — the window itself must never leave the app. Since task 1.6.4
  // the transcript renders agent-authored markdown, so a link in that text is
  // content we did not write; a navigation would carry our preload API onto a
  // foreign page. Both escape routes are closed here, and a legitimate web
  // link is handed to the OS browser instead of being followed in place.
  const devUrl = process.env.ELECTRON_RENDERER_URL
  const ownUrl = devUrl
    ? plan.page
      ? new URL(plan.page, devUrl).toString()
      : devUrl
    : rendererFileUrl(plan.page)

  win.webContents.setWindowOpenHandler(({ url }) => {
    const decision = decideExternalLink(url)
    if (decision.allowed) openExternalInBackground(decision.url)
    return { action: 'deny' }
  })

  win.webContents.on('will-navigate', (event, url) => {
    if (isOwnRendererUrl(url, ownUrl)) return
    event.preventDefault()
    const decision = decideExternalLink(url)
    if (decision.allowed) openExternalInBackground(decision.url)
  })

  if (process.env.AEC_SMOKE === '1') {
    win.webContents.once('did-finish-load', () => {
      console.log('aecpilot: smoke ok')
      app.quit()
    })
    win.webContents.once('did-fail-load', (_event, _errorCode, errorDescription) => {
      console.error(`aecpilot: smoke FAIL ${errorDescription}`)
      process.exitCode = 1
      app.quit()
    })
  }

  // Вид окна их рендерер читает из строки запроса ДО маршрутизатора, поэтому
  // параметры передаются загрузчику по отдельности, а не склеиваются в адрес
  // (задача 3.14, разбор — `windows-pure.ts`).
  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(windowUrl(process.env.ELECTRON_RENDERER_URL, plan))
  } else {
    // Пустые `query`/`hash` НЕ передаются: они меняют адрес окна (`index.html?#/`
    // вместо `index.html`), а главное окно должно открываться ровно тем адресом,
    // которым открывалось до появления второго.
    void win.loadFile(join(__dirname, '../renderer', plan.page ?? 'index.html'), {
      ...(Object.keys(plan.query).length === 0 ? {} : { query: plan.query }),
      ...(plan.hash === '' ? {} : { hash: plan.hash })
    })
  }

  return win
}

/** The packaged entry point as a URL, so `will-navigate` can tell "our own
 * page" from anywhere else in the same `file:` scheme. */
function rendererFileUrl(page = 'index.html'): string {
  return pathToFileURL(join(__dirname, '../renderer', page)).toString()
}

/** Opens a link from the transcript in the OS browser (task 1.6.4a). The
 * renderer asks; the decision is made here, because the renderer is the side
 * that displays untrusted text. */
ipcMain.handle('shell:open-external', async (_event, payload: unknown) => {
  const url =
    typeof payload === 'object' && payload !== null ? (payload as { url?: unknown }).url : undefined
  const decision = decideExternalLink(url)
  if (!decision.allowed) return { ok: false, error: decision.reason }
  try {
    await openExternalReporting(decision.url)
    return { ok: true }
  } catch (error: unknown) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
})

// Задача 3H.3: здесь стояли запрос микрофона (`media:request-microphone`) и
// поток синтеза речи (`speech:open/send/close`, задача 3.7a). Голос вне
// продукта целиком — SPEC HX19, решение владельца 2026-10-07.

// --- Artifacts: files on disk (tasks 1.6.B7.4/B7.5) -------------------------
//
// An artifact path is a string a language model wrote, so the three handlers
// below are deliberately unequal in what they grant:
//
//   `artifacts:stat`    — does it exist, is it inside the project. Read-only.
//   `artifacts:reveal`  — highlights it in the OS file manager. Selects; does
//                         not launch. Allowed outside the project too — the
//                         user asked to be shown where a file is.
//   `artifacts:preview` — reads BYTES and hands them to the window. Fenced to
//                         the project, capped in size, raster formats only.
//
// What is deliberately NOT here is "open with the OS default application".
// `shell.openPath` on a model-authored path is an arbitrary-file-open — and,
// for anything executable, arbitrary code execution — primitive; the same
// reasoning already keeps `file:` out of `decideExternalLink`'s allow-list, and
// the explorer this app already ships offers reveal, not launch. A LINK
// artifact opens through `shell:open-external`, which validates the scheme.

ipcMain.handle('artifacts:stat', async (_event, value: unknown) => {
  // Задача 3.13b. Артефакт — файл, который создал агент; при удалённом ядре он
  // лежит там же, где агент работал. Проверять его наличие здесь бессмысленно:
  // ответ был бы про чужой диск.
  if (filesAreRemote()) {
    const path = typeof value === 'string' ? value : ''
    if (path === '') return { ok: false, error: mainT('common.emptyPath') }
    const info = await statRemoteFile(restTarget(), path)
    return {
      ok: true,
      exists: info.exists,
      isFile: info.isFile,
      size: info.size,
      // «Внутри проекта» — понятие этой машины; на той стороне проекта в нашем
      // смысле нет, и притворяться, что есть, значило бы обещать проверку,
      // которой не делается.
      insideProject: false,
      previewable: info.exists && info.isFile && isPreviewableImage(path)
    }
  }

  const resolved = resolveArtifactPath(projectFenceRoots(currentProject?.vaultPath), value)
  if (!resolved.ok) return { ok: false, error: resolved.error }
  try {
    const info = await fs.promises.stat(resolved.absPath)
    return {
      ok: true,
      exists: true,
      isFile: info.isFile(),
      size: info.size,
      insideProject: resolved.insideProject,
      previewable: resolved.insideProject && info.isFile() && isPreviewableImage(resolved.absPath)
    }
  } catch {
    // A missing file is an ANSWER here, not a failure: the tab marks the row
    // rather than hiding it, so the user learns the agent's file is gone.
    return {
      ok: true,
      exists: false,
      isFile: false,
      size: 0,
      insideProject: resolved.insideProject,
      previewable: false
    }
  }
})

ipcMain.handle('artifacts:reveal', async (_event, value: unknown) => {
  // «Показать в проводнике» при удалённом ядре не значит ничего: проводник
  // открылся бы на ЭТОЙ машине, где файла нет. Решение 3.13a — выключить и
  // объяснить, а не открывать пустую папку.
  if (filesAreRemote()) return { ok: false, error: filesLiveOnCoreMachine() }

  const resolved = resolveArtifactPath(projectFenceRoots(currentProject?.vaultPath), value)
  if (!resolved.ok) return { ok: false, error: resolved.error }
  try {
    await fs.promises.stat(resolved.absPath)
  } catch {
    return { ok: false, error: mainT('preview.fileGone') }
  }
  shell.showItemInFolder(resolved.absPath)
  return { ok: true }
})

// Task T72 (owner's remark 4): their `revealPath` — «Открыть содержащую папку» on
// a file card and in their file menus. Fence in `reveal-path-pure.ts`: the
// project and its connected source folders, checked again after `realpath`.
// Their contract is a boolean; a refusal travels as `error` and the shim
// raises it, so their card shows the reason instead of "not on this computer".
ipcMain.handle('shell:reveal-path', async (_event, value: unknown) => {
  if (filesAreRemote()) return { ok: false, error: filesLiveOnCoreMachine() }

  const vaultPath = currentProject?.vaultPath
  const projectRoots = projectFenceRoots(vaultPath)
  const sourceRoots = vaultPath
    ? listProjectSources(vaultPath).flatMap((source) => projectFenceRoots(source.root_path))
    : []
  const decided = decideReveal(projectRoots, sourceRoots, value)
  if (!decided.ok) return decided

  try {
    const realPath = await fs.promises.realpath(decided.absPath)
    if (!revealAllowed(projectRoots, sourceRoots, realPath)) {
      return { ok: false, error: revealOutsideError() }
    }
  } catch {
    return { ok: false, error: mainT('preview.fileGone') }
  }
  shell.showItemInFolder(decided.absPath)
  return { ok: true }
})

// Задача T77 (UR55): файл, на который сослался агент, — документ проекта? Тогда
// окно документов получает пару «корень + путь» (оно читает только так), а
// ссылка вне хранилища и источников остаётся предпросмотру. Путь сверяется и как
// написан, и после realpath: агент мог назвать файл через соединение папок.
ipcMain.handle('document:locate', async (_event, payload: unknown) => {
  if (filesAreRemote()) return { ok: false, error: filesLiveOnCoreMachine() }
  const vaultPath = currentProject?.vaultPath
  if (!vaultPath) return { ok: false, error: mainT('chat.projectNotOpen') }
  const { target, baseDir } = (payload ?? {}) as { baseDir?: unknown; target?: unknown }
  const resolved = resolveArtifactPath(
    typeof baseDir === 'string' && baseDir !== '' ? baseDir : vaultPath,
    target
  )
  if (!resolved.ok) return { ok: false, error: resolved.error }
  const sources = listProjectSources(vaultPath).map((source) => ({
    roots: projectFenceRoots(source.root_path),
    sourceId: source.id
  }))
  const roots = projectFenceRoots(vaultPath)
  let located = locateDocument(resolved.absPath, roots, sources)
  // Сетевой путь вне проекта не трогаем на диске: realpath постучался бы на чужой
  // сервер SMB (ревью T84).
  if (!located && !isNetworkPath(resolved.absPath)) {
    const real = await fs.promises.realpath(resolved.absPath).catch(() => null)
    if (real) located = locateDocument(real, roots, sources)
  }
  return located ? { ok: true, ...located } : { ok: false, error: mainT('document.outside') }
})

ipcMain.handle('artifacts:preview', async (_event, value: unknown) => {
  if (filesAreRemote()) {
    const path = typeof value === 'string' ? value : ''
    if (path === '') return { ok: false, error: mainT('common.emptyPath') }
    if (!isPreviewableImage(path)) {
      return { ok: false, error: mainT('preview.rasterOnly') }
    }
    // Размер ограничивает ядро (`_FS_DATA_URL_MAX_BYTES`), и его отказ приходит
    // сюда словами — своего предела мы не заводим: два предела на одну картинку
    // разошлись бы при первом же обновлении ядра.
    return readRemoteDataUrl(restTarget(), path)
  }

  const resolved = resolveArtifactPath(projectFenceRoots(currentProject?.vaultPath), value)
  if (!resolved.ok) return { ok: false, error: resolved.error }
  if (!resolved.insideProject) return { ok: false, error: previewOutsideProjectError() }
  if (!isPreviewableImage(resolved.absPath)) {
    return { ok: false, error: mainT('preview.rasterOnly') }
  }
  try {
    // The containment check above is lexical; `realpath` closes the symlink
    // hole — a link inside the vault pointing anywhere on disk would otherwise
    // read those bytes into the window. Same layering as `vault-fs.ts`.
    const realPath = await fs.promises.realpath(resolved.absPath)
    if (!isInside(projectFenceRoots(currentProject?.vaultPath), realPath)) {
      return { ok: false, error: previewOutsideProjectError() }
    }
    const info = await fs.promises.stat(realPath)
    if (!info.isFile()) return { ok: false, error: mainT('common.notAFile') }
    if (info.size > PREVIEW_MAX_BYTES) {
      return {
        ok: false,
        error: mainT('preview.imageTooLarge', Math.round(PREVIEW_MAX_BYTES / (1024 * 1024)))
      }
    }
    const bytes = await fs.promises.readFile(realPath)
    return { ok: true, dataUrl: `data:${imageMime(realPath)};base64,${bytes.toString('base64')}` }
  } catch (error: unknown) {
    return {
      ok: false,
      error: mainT('preview.readFailed', error instanceof Error ? error.message : String(error))
    }
  }
})

// Задача 3E.25 (SPEC UR22, замечание D-75). Их панель перерисовывается сама,
// когда файл на диске изменился, и ждёт для этого трёх членов моста. Решение,
// за чем можно следить, — в `preview-watch-pure.ts`; здесь диск и отказы.
//
// ОТКАЗ СЛОВАМИ, А НЕ ТИШИНОЙ: их эффект ловит исключение и печатает причину в
// консоль панели (`copy.watchFailed`), поэтому отказ поднимается ошибкой, а не
// возвращается пустым наблюдателем, который никогда ничего не пришлёт.
ipcMain.handle('preview:watch', async (event, value: unknown) => {
  if (filesAreRemote()) {
    // Файл лежит на машине ядра, и `fs.watch` этой машины смотрел бы на пустое
    // место — или, хуже, на СВОЙ файл с тем же путём.
    return { ok: false, error: mainT('preview.remoteNoWatch') }
  }

  const decided = decideWatch(projectFenceRoots(currentProject?.vaultPath), value, wasPickedByUser)
  if (!decided.ok) return { ok: false, error: decided.error }

  try {
    // Проверка выше лексическая; `realpath` закрывает дыру со ссылкой — ссылка
    // внутри проекта, ведущая наружу, иначе дала бы слежение за чужим файлом.
    // Слой тот же, что у `artifacts:preview`.
    const realPath = await fs.promises.realpath(decided.absPath)
    if (!realPathAllowed(projectFenceRoots(currentProject?.vaultPath), realPath, wasPickedByUser)) {
      return { ok: false, error: watchOutsideError() }
    }

    const info = await fs.promises.stat(realPath)
    if (!info.isFile()) return { ok: false, error: mainT('common.notAFile') }

    return { ok: true, watch: startPreviewWatch(realPath, event.sender) }
  } catch (error: unknown) {
    return {
      ok: false,
      error: mainT('preview.watchFailed', error instanceof Error ? error.message : String(error))
    }
  }
})

// Задача 3E.31 (замечание D-79, решение владельца 2026-09-09). Сохранение
// правки в ИХ редакторе предпросмотра (`preview-file.tsx`). До этого член
// `writeTextFile` мост не отдавал, и их «Сохранить» отвечало внутренней
// ошибкой вместо работы: заглушка непроброшенного члена истинна на вид, их же
// честная ветка «сохранение недоступно» до человека не доходила.
//
// Что можно писать — в `preview-write-pure.ts`; здесь диск и отказы. Взят ОДИН
// член из трёх (D-79): `renamePath` и `trashPath` остаются непроброшенными.
ipcMain.handle('preview:write-text', async (_event, payload: unknown) => {
  if (filesAreRemote()) return { ok: false, error: filesLiveOnCoreMachine() }

  const value = payload as { content?: unknown; path?: unknown } | null
  if (typeof value?.content !== 'string')
    return { ok: false, error: mainT('preview.nothingToSave') }

  const decided = decideWrite(
    projectFenceRoots(currentProject?.vaultPath),
    value.path,
    wasPickedByUser
  )
  if (!decided.ok) return { ok: false, error: decided.error }

  try {
    // Файл обязан УЖЕ БЫТЬ. Редактор сохраняет то, что открыл, и создание
    // файла ему не нужно ни разу; `realpath` заодно закрывает дыру со ссылкой
    // наружу — на несуществующем пути он и отвечает отказом.
    const realPath = await fs.promises.realpath(decided.absPath)
    if (
      !realPathWritable(projectFenceRoots(currentProject?.vaultPath), realPath, wasPickedByUser)
    ) {
      return { ok: false, error: writeOutsideError() }
    }

    const info = await fs.promises.stat(realPath)
    if (!info.isFile()) return { ok: false, error: mainT('common.notAFile') }

    // Full review 2026-12-02 (L5): whole or not at all.
    writeFileAtomicSync(realPath, value.content)

    return { ok: true, path: realPath }
  } catch (error: unknown) {
    return {
      ok: false,
      error: mainT('preview.saveFailed', error instanceof Error ? error.message : String(error))
    }
  }
})

// Дефект D-127: текст файла для ИХ панели предпросмотра (`preview-file.tsx`
// зовёт `readFileText`). Правило то же, что у слежения: файл проекта либо
// выбранный человеком, со сверкой после `realpath`. Разбор байтов — в
// `preview-read-pure.ts`; здесь диск и отказы. Отказ поднимается в окне
// ошибкой, и их панель показывает его человеку.
ipcMain.handle('preview:read-text', async (_event, value: unknown) => {
  if (filesAreRemote()) return { ok: false, error: filesLiveOnCoreMachine() }

  const decided = decideWatch(projectFenceRoots(currentProject?.vaultPath), value, wasPickedByUser)
  if (!decided.ok) return { ok: false, error: decided.error }

  try {
    const realPath = await fs.promises.realpath(decided.absPath)
    if (!realPathAllowed(projectFenceRoots(currentProject?.vaultPath), realPath, wasPickedByUser)) {
      return { ok: false, error: watchOutsideError() }
    }

    const info = await fs.promises.stat(realPath)
    if (!info.isFile()) return { ok: false, error: mainT('common.notAFile') }

    const handle = await fs.promises.open(realPath, 'r')
    try {
      const head = Buffer.alloc(Math.min(info.size, PREVIEW_TEXT_MAX_BYTES))
      const { bytesRead } = await handle.read(head, 0, head.byteLength, 0)
      return {
        ok: true,
        path: realPath,
        ...decodePreviewText(head.subarray(0, bytesRead), info.size)
      }
    } finally {
      await handle.close()
    }
  } catch (error: unknown) {
    return {
      ok: false,
      error: mainT('preview.readFailed', error instanceof Error ? error.message : String(error))
    }
  }
})

// D-208: папка для ИХ дерева файлов проекта в правой панели (`readDir`).
// Правило то же, что у `preview:read-text`; отказ — полем `error`, как у их
// главного процесса (`electron/fs-read-dir.ts`): дерево показывает его в узле.
ipcMain.handle('preview:read-dir', async (_event, value: unknown) => {
  if (filesAreRemote()) return { entries: [], error: filesLiveOnCoreMachine() }

  const decided = decideWatch(projectFenceRoots(currentProject?.vaultPath), value, wasPickedByUser)
  if (!decided.ok) return { entries: [], error: decided.error }

  try {
    const realPath = await fs.promises.realpath(decided.absPath)
    if (!realPathAllowed(projectFenceRoots(currentProject?.vaultPath), realPath, wasPickedByUser)) {
      return { entries: [], error: watchOutsideError() }
    }

    const dirents = await fs.promises.readdir(realPath, { withFileTypes: true })
    const entries: DirEntry[] = await Promise.all(
      dirents.map(async (dirent) => {
        const fullPath = join(realPath, dirent.name)
        let isDirectory = dirent.isDirectory()
        if (dirent.isSymbolicLink()) {
          isDirectory = await fs.promises
            .stat(fullPath)
            .then((info) => info.isDirectory())
            .catch(() => false)
        }
        return { isDirectory, name: dirent.name, path: fullPath }
      })
    )
    return { entries: visibleDirEntries(entries) }
  } catch (error: unknown) {
    return { entries: [], error: (error as NodeJS.ErrnoException).code ?? 'read-error' }
  }
})

ipcMain.handle('preview:stop-watch', (event, id: unknown) =>
  typeof id === 'string' ? stopPreviewWatch(id, event.sender.id) : false
)

/** Тестовая ручка: сколько наблюдателей живо. Нужна e2e «повторное открытие их
 *  не копит» — утечку иначе пришлось бы ловить по памяти процесса. */
ipcMain.handle('preview:watch-count', () => previewWatchCount())

// Задача 3E.25. Путь, названный человеком или агентом, приводится к абсолютному
// ЗДЕСЬ, потому что правила путей знает node, а не окно: их собственный
// запасной разбор (`lib/local-preview.ts`) приклеивает рабочую папку ко всему,
// что не начинается со `/`, — то есть на Windows ломает `D:\отчёт.html`.
// Классификацию (текст / html / картинка / pdf) оставляем ИХ таблице: она у них
// есть, и вторая такая же рядом разошлась бы с первой.
ipcMain.handle('preview:resolve-target', (_event, payload: unknown) => {
  const { target, baseDir } = (payload ?? {}) as { baseDir?: unknown; target?: unknown }
  const root = typeof baseDir === 'string' && baseDir !== '' ? baseDir : currentProject?.vaultPath
  const resolved = resolveArtifactPath(root, target)

  return resolved.ok
    ? { ok: true, absPath: resolved.absPath }
    : { ok: false, error: resolved.error }
})

// --- Quick entry: the global-hotkey capture window (task 3.15) --------------
//
// Its window has no gateway of its own and no session state; it hands text
// here, and here it goes through the SAME `prompt.submit` the composer uses.
// "New session" is the ordinary create-then-submit, so a prompt captured from
// another app lands exactly where the same words typed in the app would.

/** A prompt into the project's chat — the current session, or a new one — through the
 *  same `prompt.submit` the composer uses (quick entry, T106 «Отправить выделенное агенту»). */
async function submitToProjectChat(text: string, fresh: boolean): Promise<void> {
  if (!gateway) throw new Error(mainT('common.noGatewayLc'))
  if (fresh) await newSession()
  const activeSessionId = await ensureSession()
  noteAgentTurn('prompt.submit', { session_id: activeSessionId, text })
  await ensureSecretFilter('prompt.submit', { session_id: activeSessionId })
  // The single gateway admits a turn only into a session THIS socket attached, and only
  // identified input (`session_controls.submission`: permission_denied, 4001 invalid_params).
  // Main's cached session may predate a reconnect, so it attaches first — cheaply, without
  // the transcript. The legacy contract refuses both, so they ride only on the canonical wire
  // (found by the canonical e2e mock, 2026-11-20).
  const canonical = windowWire() === 'canonical'
  if (canonical) {
    await gateway.request('session.resume', {
      session_id: activeSessionId,
      defer_history: true,
      omit_messages: true,
      ...(sessionProfile ? { profile: sessionProfile } : {})
    })
  }
  await gateway.request('prompt.submit', {
    session_id: activeSessionId,
    text,
    ...(canonical ? { submission_id: randomUUID() } : {})
  })
}

ipcMain.handle('quick:submit', async (_event, payload: unknown) => {
  const { text, target } =
    typeof payload === 'object' && payload !== null
      ? (payload as { text?: unknown; target?: unknown })
      : {}

  if (typeof text !== 'string' || text.trim() === '')
    return { ok: false, error: mainT('chat.emptyMessage') }
  if (!isQuickEntryTarget(target)) return { ok: false, error: mainT('chat.unknownTarget') }
  if (!gateway) return { ok: false, error: mainT('common.noGatewayLc') }
  if (!currentProject) return { ok: false, error: mainT('chat.projectNotOpen') }

  try {
    await submitToProjectChat(text, target === 'new')
    // The answer arrives in the main window, so bring it forward — otherwise a
    // prompt fired from another app looks like it went nowhere.
    for (const win of BrowserWindow.getAllWindows()) {
      const url = win.webContents.getURL()
      // Task T106: the hidden canvas helper stays hidden.
      if (url.includes('quick-entry') || url.includes('win=helper')) continue
      win.show()
    }

    return { ok: true }
  } catch (error: unknown) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
})

ipcMain.on('quick:hide', () => hideQuickEntry())

/** Task 3.18. Their settings row mirrors the preference into the renderer's own
 * storage and calls this; main keeps its own copy because the blocker has to be
 * back in force after a restart without anyone visiting Settings. */
// Task 3.26 (SPEC HX14). Zoom is accessibility, not decoration — an engineer
// reads drawings for hours. Main owns it: the level lives on `webContents`,
// survives a restart and must be the same in every window.
ipcMain.handle('zoom:get', () => ({
  level: levelForPercent(zoomPercent()),
  percent: zoomPercent()
}))

ipcMain.handle('zoom:set-percent', (_event, percent: unknown) => setZoomPercent(percent))

// Язык ответов агента — третий уровень SPEC G7 (задача 5.14). Настройка
// ПОЛЬЗОВАТЕЛЬСКАЯ и видимая; строка в SOUL нового специалиста дописывается из
// неё на проходе `profiles.create` (см. обработчик `gateway:rpc`).
ipcMain.handle('agent-language:get', () => ({ language: loadAgentLanguage() }))

// Язык интерфейса (T27): окно присылает выбор, главный процесс говорит на нём в
// диалогах, меню трея и ошибках. См. `i18n.ts` и `ui-language.ts`.
registerUiLanguageIpc()

ipcMain.handle('agent-language:set', (_event, language: unknown) => ({
  language: saveAgentLanguage(language)
}))

// С 0.22.2 (задача T20.7) окно шлёт режим ('off' | 'while-working' | 'always');
// прежнее булево принимается как раньше. Не режим — не трогаем ничего.
ipcMain.handle('power:keep-awake', (_event, value: unknown) => {
  const mode = parseKeepAwakeMode(value)
  if (mode === null) return { enabled: false }

  return { enabled: setKeepAwakeMode(mode) }
})

// Slash-command completions for the composer (task 1.6.8). Read-only and
// best-effort by design: this fires on every keystroke after "/", so a
// disconnected gateway or a slow answer must degrade to "no suggestions"
// rather than surface an error over the composer.
ipcMain.handle('chat:complete-slash', async (_event, text: unknown) => {
  if (typeof text !== 'string' || !gateway) return { items: [] }
  try {
    return await gateway.request('complete.slash', { text })
  } catch (error: unknown) {
    console.error('aecpilot: complete.slash failed', error)
    return { items: [] }
  }
})

// --- Attachments (task 1.6.A4) ---------------------------------------------
// The list itself lives in the gateway session; these calls only add to and
// remove from it, and report the count back so the composer mirrors the truth
// rather than keeping a second copy that could drift.
//
// Errors are returned, not thrown: attaching is one of the places where a
// refusal is normal and informative (no image in the clipboard, no poppler for
// a PDF), and a rejected IPC call would surface as a bare stack trace.
type AttachOutcome = { ok: true; path?: string; count: number } | { ok: false; error: string }

async function attachViaGateway(method: 'image.attach' | 'pdf.attach', path: string) {
  if (!gateway) return { ok: false as const, error: mainT('common.noGatewayLc') }
  const activeSessionId = await ensureSession()
  try {
    const result = await gateway.request(method, { session_id: activeSessionId, path })
    if (!result.attached) {
      return { ok: false as const, error: result.message ?? mainT('attach.rejected') }
    }
    return { ok: true as const, path: result.path, count: result.count ?? 0 }
  } catch (error: unknown) {
    return { ok: false as const, error: error instanceof Error ? error.message : String(error) }
  }
}

/** Opens the OS picker and attaches what was chosen. The picker runs here
 * because the renderer must never be handed a filesystem path it did not get
 * from the user through a trusted dialog. */
ipcMain.handle('attach:pick', async (event): Promise<AttachOutcome[]> => {
  const window = BrowserWindow.fromWebContents(event.sender)
  if (!window) return [{ ok: false, error: mainT('chat.noWindow') }]
  const picked = await dialog.showOpenDialog(window, {
    title: mainT('attach.dialogTitle'),
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: mainT('attach.filterImagesPdf'), extensions: [...IMAGE_DIALOG_EXTENSIONS, 'pdf'] },
      { name: mainT('attach.filterAll'), extensions: ['*'] }
    ]
  })
  if (picked.canceled) return []
  const outcomes: AttachOutcome[] = []
  for (const filePath of picked.filePaths) {
    const kind = classifyAttachment(filePath)
    if (kind === 'unsupported') {
      outcomes.push({ ok: false, error: mainT('attach.unsupported', basename(filePath)) })
      continue
    }
    outcomes.push(await attachViaGateway(kind === 'pdf' ? 'pdf.attach' : 'image.attach', filePath))
  }
  return outcomes
})

/** Attaches the image sitting in the OS clipboard. Their handler reads the
 * clipboard on the GATEWAY's host — which is this machine, because this app
 * spawns its own gateway (runtime/serve.mjs). It would be the wrong call for a
 * remote gateway; there their `image.attach_bytes` is the path. */
ipcMain.handle('attach:paste', async (): Promise<AttachOutcome> => {
  if (!gateway) return { ok: false, error: mainT('common.noGatewayLc') }
  const activeSessionId = await ensureSession()
  try {
    const result = await gateway.request('clipboard.paste', { session_id: activeSessionId })
    if (!result.attached)
      return { ok: false, error: result.message ?? mainT('attach.noClipboardImage') }
    return { ok: true, path: result.path, count: result.count ?? 0 }
  } catch (error: unknown) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
})

ipcMain.handle('attach:detach', async (_event, path: unknown): Promise<{ count: number }> => {
  if (typeof path !== 'string' || !gateway) return { count: 0 }
  const activeSessionId = await ensureSession()
  try {
    const result = await gateway.request('image.detach', { session_id: activeSessionId, path })
    return { count: result.count }
  } catch (error: unknown) {
    console.error('aecpilot: image.detach failed', error)
    return { count: 0 }
  }
})

// `@`-reference completions (task 1.6.A3). Same best-effort contract as the
// slash completions above, and for the same reason. `session_id` is what binds
// the search to the open project's directory — their `_completion_cwd` reads
// the session's cwd, so without it the listing would come from whatever
// directory the gateway process happens to be in.
ipcMain.handle('chat:complete-path', async (_event, word: unknown) => {
  if (typeof word !== 'string' || !gateway) return { items: [] }
  try {
    const activeSessionId = await ensureSession()
    return await gateway.request('complete.path', { word, session_id: activeSessionId })
  } catch (error: unknown) {
    console.error('aecpilot: complete.path failed', error)
    return { items: [] }
  }
})

// --- Model / effort / fast picker (task 1.6.9) -----------------------------
// The catalogue. `refresh` is passed through only when the renderer explicitly
// asks for it: their handler treats it as "re-fetch every provider's live
// catalog and probe custom endpoints", which can block on a slow or offline
// local endpoint, so a normal picker open must not set it.
ipcMain.handle('model:options', async (_event, refresh: unknown) => {
  if (!gateway) throw new Error('no gateway connection')
  // D-178: без сессии — ядро отвечает и так (`_session_agent` даёт None), а
  // сессия, заведённая ради списка моделей до выбора провайдера, падает на
  // сборке агента и приходит человеку тостом ядра «Hermes could not start the
  // assistant…» (замечание владельца 7.3.2, 2026-10-07). Есть своя — берём её:
  // живой агент знает текущую модель точнее конфига.
  return gateway.request('model.options', {
    ...(sessionId ? { session_id: sessionId } : {}),
    // REQUIRED since hermes 0.19.0, and silently so. Up to 0.18.0 their
    // handler forced `include_unconfigured=True` itself; 0.19.0 turned it into
    // a parameter that defaults to FALSE. Measured on the upgrade: without
    // this flag the answer carries 3 providers, with it 41 (38 of them not yet
    // configured, 28 naming the env var their key would go into). Dropping it
    // does not break anything loudly — the provider screen just quietly stops
    // being able to say "нужен ключ XAI_API_KEY", and the picker stops showing
    // the models you could switch to after setting one up.
    include_unconfigured: true,
    ...(refresh === true ? { refresh: true } : {})
  })
})

// The three `config.set` keys this app writes. The allowlist is the point:
// `config.set` also reaches yolo, approvals and display settings, and the
// composer must not become a way to reach those by passing a different key.
const PICKER_CONFIG_KEYS = ['model', 'reasoning', 'fast'] as const
type PickerConfigKey = (typeof PICKER_CONFIG_KEYS)[number]
function isPickerConfigKey(value: unknown): value is PickerConfigKey {
  return typeof value === 'string' && (PICKER_CONFIG_KEYS as readonly string[]).includes(value)
}

ipcMain.handle('model:set-config', async (_event, payload: unknown) => {
  if (!gateway) throw new Error('no gateway connection')
  const { key, value, confirmExpensive } =
    typeof payload === 'object' && payload !== null
      ? (payload as { key?: unknown; value?: unknown; confirmExpensive?: unknown })
      : {}
  if (!isPickerConfigKey(key)) throw new Error('invalid config key')
  if (typeof value !== 'string') throw new Error('invalid config value')
  const activeSessionId = await ensureSession()
  return gateway.request('config.set', {
    key,
    value,
    session_id: activeSessionId,
    ...(key === 'model' && confirmExpensive === true ? { confirm_expensive_model: true } : {})
  })
})

// --- The standing goal (task 1.6.A5) ---------------------------------------
// Only the four read/control actions. Setting a goal is NOT here: `/goal
// <text>` returns a `send` directive their side expects to be submitted as a
// user turn, which is what typing `/goal …` in the composer already does. A
// second path to it would be a second, divergent implementation of the same
// thing.
const GOAL_ACTIONS = ['status', 'pause', 'resume', 'clear'] as const
type GoalAction = (typeof GOAL_ACTIONS)[number]
function isGoalAction(value: unknown): value is GoalAction {
  return typeof value === 'string' && (GOAL_ACTIONS as readonly string[]).includes(value)
}

ipcMain.handle('goal:dispatch', async (_event, action: unknown) => {
  if (!isGoalAction(action)) throw new Error('invalid goal action')
  // Best-effort like the slash completions: the badge polls this, and a
  // gateway that is down or has no goals module must leave the chat alone
  // rather than raise over it.
  if (!gateway) return { output: '' }
  try {
    const activeSessionId = await ensureSession()
    const result = await gateway.request('command.dispatch', {
      name: 'goal',
      arg: action,
      session_id: activeSessionId
    })
    return { output: result.output ?? '' }
  } catch (error: unknown) {
    console.error('aecpilot: goal dispatch failed', error)
    return { output: '' }
  }
})

// --- Checkpoints / rollback (task 1.6.C2) ----------------------------------
// Contract: docs/history/specs/checkpoints-rollback.md. Everything below addresses the
// session's cwd (= the open vault) because the gateway offers no directory
// parameter; `checkpointScope()` is what lets the screen explain an empty
// list instead of just showing one.

function checkpointScope(): CheckpointScope | { kind: 'remote' } | { kind: 'unknown' } {
  // Задача 3.13b. Диагноз — это обход ДИСКА в поисках папки-признака. При ядре
  // на другой машине обходить надо её диск, а не наш: наш ответ описывал бы
  // чужую машину с полной уверенностью. Уверенная неправда хуже отказа.
  if (filesAreRemote()) return { kind: 'remote' }
  if (!currentProject) return { kind: 'unknown' }
  try {
    return resolveCheckpointScope(
      resolve(currentProject.vaultPath),
      homedir(),
      (dir) => CHECKPOINT_MARKERS.some((marker) => existsSync(join(dir, marker))),
      dirname
    )
  } catch (error: unknown) {
    // An unreadable/removed vault root must not take the screen down — the
    // list itself may still be answerable.
    console.error('aecpilot: checkpoint scope probe failed', error)
    return { kind: 'unknown' }
  }
}

/** Same shape their `_validate_commit_hash` accepts (4–64 hex). Checking it
 * here means a malformed id never reaches the gateway, and in particular that
 * a plain integer can never get through — their `_resolve_checkpoint_hash`
 * would silently reinterpret one as a 1-based position in the list. */
function isCheckpointHash(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-fA-F]{4,64}$/.test(value)
}

/** A vault-relative path, mirroring their `_validate_file_path`: non-empty,
 * not absolute, no `..` segment. */
function isRestorableRelPath(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim() === '') return false
  if (isAbsolute(value) || /^[a-zA-Z]:/.test(value)) return false
  return !value.split(/[/\\]/).includes('..')
}

ipcMain.handle('rollback:list', async () => {
  if (!gateway) throw new Error('no gateway connection')
  const activeSessionId = await ensureSession()
  const result = await gateway.request('rollback.list', { session_id: activeSessionId })
  return {
    enabled: result.enabled === true,
    checkpoints: Array.isArray(result.checkpoints) ? result.checkpoints : [],
    scope: checkpointScope()
  }
})

ipcMain.handle('rollback:diff', async (_event, payload: unknown) => {
  if (!gateway) throw new Error('no gateway connection')
  const { hash } = (payload ?? {}) as { hash?: unknown }
  if (!isCheckpointHash(hash)) throw new Error('invalid checkpoint hash')
  const activeSessionId = await ensureSession()
  return gateway.request('rollback.diff', { session_id: activeSessionId, hash })
})

// DESTRUCTIVE: overwrites files in the user's vault. `confirmed` is required
// and is checked here rather than only in the renderer, so there is no way to
// reach a restore without the screen's explicit confirmation step having been
// taken — a bug or a stray call in the renderer cannot skip it.
ipcMain.handle('rollback:restore', async (_event, payload: unknown) => {
  if (!gateway) throw new Error('no gateway connection')
  const { hash, filePath, confirmed } = (payload ?? {}) as {
    hash?: unknown
    filePath?: unknown
    confirmed?: unknown
  }
  if (confirmed !== true) throw new Error('rollback.restore requires explicit confirmation')
  if (!isCheckpointHash(hash)) throw new Error('invalid checkpoint hash')
  if (filePath !== undefined && !isRestorableRelPath(filePath)) {
    throw new Error('invalid file path')
  }
  const activeSessionId = await ensureSession()
  return gateway.request('rollback.restore', {
    session_id: activeSessionId,
    hash,
    ...(filePath === undefined ? {} : { file_path: filePath })
  })
})

// --- Skills and learning, batch 3 (contract: docs/history/specs/agent-skills.md) --------
// Split across both transports on purpose, and both choices are measured
// rather than assumed (probe `runtime/skills-probe.mjs`, task 1.6.B3.1):
//   - the skill LIST and the learning GRAPH come over REST, because the RPC
//     list carries only names and `learning.frames` raises on Windows
//     ("Invalid format string" — their `%-d` strftime);
//   - reload, node detail and the two mutations stay on RPC, which is where
//     they work.

ipcMain.handle('skills:list', async () => {
  return hermesRest<SkillRow[]>(restTarget(), '/api/skills')
})

// Enabling/disabling one skill (task 1.6.B3.17, owner decision 2026-07-31).
//
// Over REST, and that is the whole reason this exists: decision B3-2 said "do
// not write skills.disabled" on the premise that the only way would be editing
// their config.yaml by hand, which rule R3 forbids. The premise was wrong —
// `PUT /api/skills/toggle` is their own supported path and writes the same
// key through their own code. The owner reversed the decision once measured.
ipcMain.handle('skills:toggle', async (_event, payload: unknown) => {
  const { name, enabled } = (payload ?? {}) as { name?: unknown; enabled?: unknown }
  if (typeof name !== 'string' || name.trim() === '') throw new Error('invalid skill name')
  if (typeof enabled !== 'boolean') throw new Error('invalid enabled flag')
  const result = await hermesRest<{ ok?: boolean }>(restTarget(), '/api/skills/toggle', {
    method: 'PUT',
    body: { name, enabled }
  })
  // Their toggle writes config and stops there. `skills.reload` re-scans the
  // directories so the slash-command map matches — best-effort, because the
  // config write already succeeded and a reload failure must not be reported
  // as the toggle having failed. Their own comment records that reload does
  // NOT drop the prompt cache, so this costs nothing beyond the re-scan.
  if (gateway) {
    try {
      await gateway.request('skills.reload', {})
    } catch (error: unknown) {
      console.error('aecpilot: skills.reload after a toggle failed', error)
    }
  }
  return result
})

ipcMain.handle('skills:reload', async () => {
  if (!gateway) throw new Error('no gateway connection')
  const result = await gateway.request('skills.reload', {})
  const inner = result.result ?? {}
  return {
    added: (inner.added ?? []).map((item) => item.name ?? '').filter((name) => name !== ''),
    removed: (inner.removed ?? []).map((item) => item.name ?? '').filter((name) => name !== ''),
    total: typeof inner.total === 'number' ? inner.total : 0
  }
})

function isLearningNodeId(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '' && value.length <= 512
}

ipcMain.handle('learning:detail', async (_event, id: unknown) => {
  if (!gateway) throw new Error('no gateway connection')
  if (!isLearningNodeId(id)) throw new Error('invalid node id')
  return gateway.request('learning.detail', { id })
})

// Both mutations check `confirmed` here rather than only in the renderer —
// same rule as `rollback:restore`. Editing overwrites a file the agent reads
// as instructions; deleting either archives a skill or removes a memory chunk
// for good.
ipcMain.handle('learning:edit', async (_event, payload: unknown) => {
  if (!gateway) throw new Error('no gateway connection')
  const { id, content, confirmed } = (payload ?? {}) as {
    id?: unknown
    content?: unknown
    confirmed?: unknown
  }
  if (confirmed !== true) throw new Error('learning.edit requires explicit confirmation')
  if (!isLearningNodeId(id)) throw new Error('invalid node id')
  if (typeof content !== 'string') throw new Error('invalid content')
  return gateway.request('learning.edit', { id, content })
})

ipcMain.handle('learning:delete', async (_event, payload: unknown) => {
  if (!gateway) throw new Error('no gateway connection')
  const { id, confirmed } = (payload ?? {}) as { id?: unknown; confirmed?: unknown }
  if (confirmed !== true) throw new Error('learning.delete requires explicit confirmation')
  if (!isLearningNodeId(id)) throw new Error('invalid node id')
  return gateway.request('learning.delete', { id })
})

ipcMain.handle('learning:graph', async () => {
  return hermesRest<LearningGraph>(restTarget(), '/api/learning/graph')
})

ipcMain.handle('curator:status', async () => {
  return hermesRest<CuratorStatus>(restTarget(), '/api/curator')
})

// `/learn <тема>` — the same dispatch path the composer uses for `/goal`. The
// answer is returned verbatim: deciding what to do with a `type` other than
// `send` belongs to the caller, and quietly submitting an unexpected shape as
// a user turn is exactly the failure to avoid.
ipcMain.handle('learn:dispatch', async (_event, topic: unknown) => {
  if (!gateway) throw new Error('no gateway connection')
  if (typeof topic !== 'string' || topic.trim() === '') throw new Error('invalid topic')
  const activeSessionId = await ensureSession()
  return gateway.request('command.dispatch', {
    name: 'learn',
    arg: topic,
    session_id: activeSessionId
  })
})

// --- Our own settings that live in the project (tasks 1.6.B2.17–B2.19) -----
// Wiki language, scan interval and embedding model belong to the VAULT, not to
// the app: they travel with the project (docs/history/specs/workspace-sources.md § Data
// schemas), so they are read from and written to `project.json`.

ipcMain.handle('project:get-settings', () => {
  if (!currentProject) return null
  return getProjectSettings(currentProject.vaultPath) ?? null
})

ipcMain.handle('project:update-settings', (_event, payload: unknown) => {
  if (!currentProject) return { ok: false, error: mainT('common.noProjectLc') }
  const { wikiLang, scanIntervalS, embeddingModel, extractionLanguage } = (payload ?? {}) as {
    wikiLang?: unknown
    scanIntervalS?: unknown
    embeddingModel?: unknown
    extractionLanguage?: unknown
  }
  const patch: Parameters<typeof updateProjectSettings>[1] = {}
  if (wikiLang !== undefined) {
    if (typeof wikiLang !== 'string') return { ok: false, error: 'язык вики должен быть строкой' }
    patch.wiki_lang = wikiLang
  }
  if (scanIntervalS !== undefined) {
    if (typeof scanIntervalS !== 'number' || !Number.isFinite(scanIntervalS)) {
      return { ok: false, error: 'интервал должен быть числом' }
    }
    patch.scan_interval_s = scanIntervalS
  }
  if (embeddingModel !== undefined) {
    if (typeof embeddingModel !== 'string') {
      return { ok: false, error: 'модель эмбеддингов должна быть строкой' }
    }
    patch.embedding_model = embeddingModel
  }
  if (extractionLanguage !== undefined) {
    if (typeof extractionLanguage !== 'string') {
      return { ok: false, error: 'язык извлечения должен быть строкой' }
    }
    patch.extraction_language = extractionLanguage
  }

  const result = updateProjectSettings(currentProject.vaultPath, patch)
  // A changed interval has to reach the running scheduler, otherwise the new
  // value sits in project.json while the old one keeps firing.
  if (result.ok && patch.scan_interval_s !== undefined) {
    startScanSchedulerForProject(currentProject.vaultPath)
  }
  return result
})

// --- MCP servers (tasks 1.6.B2.8–B2.12) ------------------------------------
// There are NO `mcp.*` JSON-RPC methods — measured, not assumed: server CRUD
// exists only on the REST surface of the same `hermes serve` process (owner
// decision R1 allows REST exactly for gaps like this one).
//
// The live connection state is a different source: it rides along on
// `session.info.mcp_servers`, which main already forwards to the renderer.
// Caching it here means the settings screen gets config and liveness in one
// call and does not have to grow a dependency on the chat's state.

let lastMcpStatus: McpLiveStatus[] = []

/** Keeps the newest `session.info.mcp_servers` seen on the active session. */
function rememberMcpStatus(event: GatewayEvent): void {
  if (event.type !== 'session.info') return
  const servers = (event.payload as { mcp_servers?: unknown } | undefined)?.mcp_servers
  if (Array.isArray(servers)) lastMcpStatus = servers as McpLiveStatus[]
}

/** Файлы сейчас на машине ядра, а не на этой (задача 3.13b).
 *
 * Один вопрос на все файловые поверхности. Раньше каждая из них молча
 * предполагала «локально» — и при удалённом ядре показывала бы МЕСТНЫЙ файл с
 * тем же именем: не отказ, а уверенный неверный ответ. */
function filesAreRemote(): boolean {
  return remoteTarget() !== undefined
}

function restTarget(): RestTarget | undefined {
  // Задача 3.12: удалённое ядро отвечает по своему адресу и своим токеном.
  // Проверяется ПЕРВЫМ: когда человек подключился к серверу, локальный процесс
  // мы не поднимаем вовсе, и `serveHandle` пуст — но если бы он остался с
  // прошлого режима, запрос обязан уйти туда, куда человек подключён.
  const remote = remoteTarget()
  if (remote) {
    return { host: '', port: 0, token: remote.token, baseUrl: remote.baseUrl }
  }

  // Задача T53.2 (решение 0017): своё ядро — единый шлюз, билет на каждый запрос. На
  // сервере (T53.4) шлюз тоже работает, но окно сервера, как и клиенты, говорит с `serve`.
  // Запрос, пришедший до готовности шлюза, ждёт его, а не отказывает (техдолг T53.3).
  if (windowWire() === 'canonical') {
    // e2e: the mock stands in for the gateway — the same tickets and profile selectors, its
    // own address (the ticket is checked there, not minted by the core's client).
    // Under the mock there is no core to wait for: without its REST address, no REST.
    if (process.env.AEC_GATEWAY_URL) {
      const mockRest = process.env.AEC_GATEWAY_REST_URL
      return mockRest
        ? mockGatewayRestTarget(mockRest, () => windowProfile(sessionProfile), randomUUID)
        : undefined
    }
    return gatewayRestTarget(() => windowProfile(sessionProfile))
  }

  if (serveHandle) {
    return { host: serveHandle.host, port: serveHandle.port, token: serveHandle.token }
  }

  // Режим e2e (задача 3.16). Собственный процесс ядра не поднят, но список
  // сессий у донора идёт по REST, а не по сокету — без этого адреса боковая
  // панель в тесте ПУСТА всегда, и «работает» не отличить от «не доехало».
  // Проверяется последним: живой процесс и удалённое ядро всегда важнее.
  const mockRest = process.env.AEC_GATEWAY_REST_URL
  return mockRest ? { host: '', port: 0, token: '', baseUrl: mockRest } : undefined
}

ipcMain.handle('mcp:list', async () => {
  const result = await hermesRest<{ servers?: McpServerSummary[] }>(
    restTarget(),
    '/api/mcp/servers'
  )
  // `env` VALUES never leave main. Their REST layer already redacts them
  // (`_redact_mcp_env`), but a redacted secret is still a secret's shape, and
  // the screen has no use for either — it shows which variables a server
  // defines, not what they hold.
  const servers = (result.servers ?? []).map((server) => ({
    ...server,
    envNames: Object.keys(server.env ?? {}),
    env: undefined
  }))
  return { servers, live: lastMcpStatus }
})

ipcMain.handle('mcp:set-enabled', async (_event, payload: unknown) => {
  const { name, enabled } = (payload ?? {}) as { name?: unknown; enabled?: unknown }
  if (typeof name !== 'string' || name.trim() === '') throw new Error('invalid server name')
  if (typeof enabled !== 'boolean') throw new Error('invalid enabled flag')
  const result = await hermesRest(
    restTarget(),
    `/api/mcp/servers/${encodeURIComponent(name)}/enabled`,
    { method: 'PUT', body: { enabled } }
  )
  // Their toggle writes config.yaml; the running gateway keeps its cached MCP
  // connections until told otherwise (the same caching that made task 1.20
  // necessary), so the change is not live until this reload.
  await reloadMcp()
  return result
})

ipcMain.handle('mcp:add', async (_event, payload: unknown) => {
  const body = (payload ?? {}) as Record<string, unknown>
  if (typeof body.name !== 'string' || body.name.trim() === '') {
    throw new Error('invalid server name')
  }
  if (typeof body.url !== 'string' && typeof body.command !== 'string') {
    throw new Error('server needs a url or a command')
  }
  const created = await hermesRest(restTarget(), '/api/mcp/servers', { method: 'POST', body })
  await reloadMcp()
  return created
})

// DESTRUCTIVE: removes the server's configuration entirely (their DELETE has
// no undo, and the env map goes with it). `confirmed` is checked here, not
// only in the renderer — same rule as `rollback:restore`.
ipcMain.handle('mcp:remove', async (_event, payload: unknown) => {
  const { name, confirmed } = (payload ?? {}) as { name?: unknown; confirmed?: unknown }
  if (confirmed !== true) throw new Error('removing an MCP server requires explicit confirmation')
  if (typeof name !== 'string' || name.trim() === '') throw new Error('invalid server name')
  const result = await hermesRest(restTarget(), `/api/mcp/servers/${encodeURIComponent(name)}`, {
    method: 'DELETE'
  })
  await reloadMcp()
  return result
})

ipcMain.handle('mcp:test', async (_event, payload: unknown) => {
  const { name } = (payload ?? {}) as { name?: unknown }
  if (typeof name !== 'string' || name.trim() === '') throw new Error('invalid server name')
  // Their probe spawns the server and lists its tools; 60 s is their own
  // budget for it, and a shorter one here would report a timeout for a server
  // that was about to answer.
  return hermesRest(restTarget(), `/api/mcp/servers/${encodeURIComponent(name)}/test`, {
    method: 'POST',
    timeoutMs: 60000
  })
})

// "Перечитать серверы". The first call goes WITHOUT `confirm` on purpose: their
// handler answers `confirm_required` with the warning about invalidating the
// prompt cache, and the user should see that warning rather than have this app
// suppress it. The `always` option (which silences the warning forever in
// their config) is not offered.
ipcMain.handle('mcp:reload', async (_event, payload: unknown) => {
  if (!gateway) throw new Error('no gateway connection')
  const { confirm } = (payload ?? {}) as { confirm?: unknown }
  const activeSessionId = await ensureSession()
  return gateway.request(
    'reload.mcp',
    {
      session_id: activeSessionId,
      ...(confirm === true ? { confirm: true } : {})
    },
    RELOAD_MCP_TIMEOUT_MS
  )
})

// --- Settings screen: agent behaviour, toolsets, plugins, processes --------
// (batch 2 / 2a, task 1.6.B2.2). Contracts read off the installed gateway's
// `tui_gateway/server.py`; see shared/gateway/types.ts for the per-method
// notes and error codes.

// The `config.get`/`config.set` keys the SETTINGS screen may reach. Two
// allowlists exist on purpose (this one and PICKER_CONFIG_KEYS above): the
// composer must not be able to rewrite the system prompt, and this screen must
// not be able to switch the model behind the picker's back. `full` — which
// answers with the entire config.yaml, api key and all — is reachable from
// neither.
const AGENT_CONFIG_READ_KEYS = ['reasoning', 'fast', 'busy', 'prompt'] as const
type AgentConfigReadKey = (typeof AGENT_CONFIG_READ_KEYS)[number]
const AGENT_CONFIG_WRITE_KEYS = ['reasoning', 'fast', 'busy', 'prompt', 'verbose'] as const
type AgentConfigWriteKey = (typeof AGENT_CONFIG_WRITE_KEYS)[number]

function isAgentConfigReadKey(value: unknown): value is AgentConfigReadKey {
  return typeof value === 'string' && (AGENT_CONFIG_READ_KEYS as readonly string[]).includes(value)
}
function isAgentConfigWriteKey(value: unknown): value is AgentConfigWriteKey {
  return typeof value === 'string' && (AGENT_CONFIG_WRITE_KEYS as readonly string[]).includes(value)
}

ipcMain.handle('agent-config:get', async (_event, key: unknown) => {
  if (!gateway) throw new Error('no gateway connection')
  if (!isAgentConfigReadKey(key)) throw new Error('invalid config key')
  const activeSessionId = await ensureSession()
  return gateway.request('config.get', { key, session_id: activeSessionId })
})

ipcMain.handle('agent-config:set', async (_event, payload: unknown) => {
  if (!gateway) throw new Error('no gateway connection')
  const { key, value } = (payload ?? {}) as { key?: unknown; value?: unknown }
  if (!isAgentConfigWriteKey(key)) throw new Error('invalid config key')
  if (typeof value !== 'string') throw new Error('invalid config value')
  const activeSessionId = await ensureSession()
  return gateway.request('config.set', { key, value, session_id: activeSessionId })
})

// `config.show`, not `config.get {key:'full'}` — their handler masks the API
// key (`****last4`) and pre-renders the sections. Asking for the full config
// and formatting it here would put an unmasked key in the renderer for the
// sake of the same three sections.
ipcMain.handle('config:show', async () => {
  if (!gateway) throw new Error('no gateway connection')
  return gateway.request('config.show', {})
})

ipcMain.handle('tools:list', async () => {
  if (!gateway) throw new Error('no gateway connection')
  const activeSessionId = await ensureSession()
  return gateway.request('tools.list', { session_id: activeSessionId })
})

ipcMain.handle('tools:configure', async (_event, payload: unknown) => {
  if (!gateway) throw new Error('no gateway connection')
  const { action, names } = (payload ?? {}) as { action?: unknown; names?: unknown }
  if (action !== 'enable' && action !== 'disable') throw new Error('invalid tools action')
  if (!Array.isArray(names) || names.some((name) => typeof name !== 'string')) {
    throw new Error('invalid toolset names')
  }
  if (names.length === 0) throw new Error('no toolsets given')
  const activeSessionId = await ensureSession()
  return gateway.request('tools.configure', {
    action,
    names: names as string[],
    session_id: activeSessionId
  })
})

ipcMain.handle('plugins:list', async () => {
  if (!gateway) throw new Error('no gateway connection')
  const result = await gateway.request('plugins.manage', { action: 'list' })
  return {
    plugins: Array.isArray(result.plugins) ? result.plugins : [],
    userCount: typeof result.user_count === 'number' ? result.user_count : 0,
    bundledCount: typeof result.bundled_count === 'number' ? result.bundled_count : 0
  }
})

// Enabling a NON-bundled plugin runs third-party code inside the gateway
// process, so it takes an explicit confirmation — and the check is here, not
// in the renderer: `source` is re-read from the gateway's own list rather than
// trusted from the caller, so a renderer bug cannot mislabel a user plugin as
// bundled to skip the gate. Disabling never needs confirmation (it only ever
// removes capability).
ipcMain.handle('plugins:toggle', async (_event, payload: unknown) => {
  if (!gateway) throw new Error('no gateway connection')
  const { name, enable, confirmed } = (payload ?? {}) as {
    name?: unknown
    enable?: unknown
    confirmed?: unknown
  }
  if (typeof name !== 'string' || name.trim() === '') throw new Error('invalid plugin name')
  if (typeof enable !== 'boolean') throw new Error('invalid plugin state')

  if (enable) {
    const listing = await gateway.request('plugins.manage', { action: 'list' })
    const row = (listing.plugins ?? []).find((plugin) => plugin.name === name)
    if (row && row.source !== 'bundled' && confirmed !== true) {
      throw new Error('enabling a user plugin requires explicit confirmation')
    }
  }

  const result = await gateway.request('plugins.manage', { action: 'toggle', name, enable })
  return {
    ok: result.ok === true,
    unchanged: result.unchanged === true,
    plugin: result.plugin ?? null
  }
})

// Stops one process. `confirmed` is checked here for the same reason as
// `rollback:restore`: the confirmation step must not be skippable from the
// renderer. There is no "stop everything" channel — `process.stop` is
// `kill_all()` across every session of the gateway (decision R8).
ipcMain.handle('processes:kill', async (_event, payload: unknown) => {
  if (!gateway) throw new Error('no gateway connection')
  const { processId, confirmed } = (payload ?? {}) as {
    processId?: unknown
    confirmed?: unknown
  }
  if (confirmed !== true) throw new Error('process.kill requires explicit confirmation')
  if (typeof processId !== 'string' || processId.trim() === '') {
    throw new Error('invalid process id')
  }
  const activeSessionId = await ensureSession()
  return gateway.request('process.kill', {
    session_id: activeSessionId,
    process_id: processId
  })
})

// Never rejects on a provider problem: "no usable credentials" IS the answer
// this screen exists to show.
ipcMain.handle('setup:runtime-check', async () => {
  if (!gateway) throw new Error('no gateway connection')
  try {
    return await gateway.request('setup.runtime_check', {})
  } catch (error: unknown) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
})

// Task 1.20: scoped to the open project — a session.list row only shows up
// once this app has tagged its (persisted, gateway-side) id against the
// current vault (see session-projects.ts's header comment for why the
// gateway's own session.list can't do this filtering itself). With no
// project open, the list is filtered down to NEVER-tagged sessions (review
// fix, minor 1) — otherwise every project's sessions would show up mixed
// together at app startup (currentProject is unset until a project is
// opened) and clicking one would silently resume a session that belongs to
// a different vault. Phase 0 sessions and chat-smoke.spec.ts's project-less
// mock-gateway session (neither ever tagged) stay visible either way.
ipcMain.handle('sessions:list', async () => {
  if (!gateway) throw new Error('gateway is not connected')
  const result = await gateway.request('session.list', { limit: 100 })
  if (currentProject) {
    const taggedIds = sessionIdsForProject(currentProject.vaultPath)
    return { sessions: result.sessions.filter((s) => taggedIds.has(s.id)) }
  }
  const untagged = new Set(untaggedSessionIds(result.sessions.map((s) => s.id)))
  return { sessions: result.sessions.filter((s) => untagged.has(s.id)) }
})

/** Task 3.15 lifted this out of the `sessions:new` handler so the quick-entry
 * window's "new session" is the same act as pressing New Chat — one creation
 * path, one set of race guards. */
async function newSession(): Promise<{ sessionId: string }> {
  if (!gateway) throw new Error('gateway is not connected')
  const project = currentProject
  const epoch = sessionEpoch
  const result = await gateway.request('session.create', {
    source: sessionSource(),
    ...(project ? { cwd: project.vaultPath } : {}),
    ...(sessionProfile ? { profile: sessionProfile } : {})
  })
  // Tag regardless of whether this call wins the race below — even a
  // superseded session still belongs to `project` (captured above) and
  // should show up in ITS session list once that project is open again,
  // rather than being orphaned untagged.
  if (project && result.stored_session_id) {
    tagSessionProject(result.stored_session_id, project.vaultPath)
  }
  // Review fix, minor 2: a project switch (resetActiveSessionForProjectSwitch)
  // — or another sessions:new/sessions:switch — may have bumped sessionEpoch
  // while session.create above was in flight. Adopting this result as the
  // active session now would silently overwrite that reset with a session
  // built against the WRONG (now stale) project. Same guard ensureSession()
  // already uses.
  if (sessionEpoch !== epoch) return { sessionId: result.session_id }
  sessionId = result.session_id
  sessionEpoch += 1
  ensureSessionPromise = undefined
  return { sessionId: sessionId as string }
}

ipcMain.handle('sessions:new', async () => newSession())

ipcMain.handle('sessions:switch', async (_event, id: string) => {
  if (!gateway) throw new Error('gateway is not connected')
  if (typeof id !== 'string' || id.length === 0) throw new Error('invalid session id')
  const result = await gateway.request('session.resume', {
    session_id: id,
    ...(sessionProfile ? { profile: sessionProfile } : {})
  })
  sessionId = result.session_id
  sessionEpoch += 1
  ensureSessionPromise = undefined
  return { sessionId: result.session_id, messages: result.messages ?? [] }
})

// --- Sessions, details, palette, YOLO: batch 5 ------------------------------
// Contract: docs/history/specs/agent-sessions.md. The one rule that runs through all of it:
// a LIVE sid and a STORED id are different things (see `LiveSessionId` /
// `StoredSessionId` in shared/gateway/types.ts). `session.list`/`resume`/
// `delete` take the stored one; everything else here takes the live one.

/** Live sessions of the gateway process, with `current` resolved against the
 * session THIS window is attached to (task 1.6.B5.9). A different question from
 * `sessions:list`, which reads the database — hence a separate channel rather
 * than a flag on that one. */
ipcMain.handle('sessions:list-active', async () => {
  if (!gateway) throw new Error('gateway is not connected')
  return gateway.request('session.active_list', {
    ...(sessionId ? { current_session_id: sessionId } : {})
  })
})

// The transcript of a STORED session (task 1.6.B7.3, the artifacts tab).
//
// Over REST, and rule R1 ("REST only where RPC does not reach") is satisfied
// twice over — both halves MEASURED in hermes 0.19.0:
//   1. `session.history` resolves a LIVE sid (`server.py::_sess_nowait`)
//      and answers 4001 for a stored id, so a finished session is unreadable
//      through it at all.
//   2. Even for a live one it strips the tool arguments:
//      `server.py::_history_to_messages` parses `tool_calls`, throws them away
//      and keeps an 80-character label — not enough to recover a path.
// `GET /api/sessions/{id}/messages` (`web_routers/sessions.py`) returns the raw rows
// of their `messages` table instead: `content`, parsed `tool_calls`, and a
// `timestamp` per message.
//
// `limit` is the core's own cap (500 max, its clamp); asking for the tail of a
// long session is not possible there — `offset` counts from the start — so the
// cap is left generous and the scan simply reads what it gets.
ipcMain.handle('sessions:messages', async (_event, storedId: unknown) => {
  if (typeof storedId !== 'string' || storedId === '') throw new Error('invalid session id')
  const result = await hermesRest<{ messages?: unknown[] }>(
    restTarget(),
    `/api/sessions/${encodeURIComponent(storedId)}/messages`,
    { query: { limit: '500' } }
  )
  return { messages: Array.isArray(result.messages) ? result.messages : [] }
})

ipcMain.handle('session:context-breakdown', async () => {
  if (!gateway) throw new Error('gateway is not connected')
  return gateway.request('session.context_breakdown', { session_id: await ensureSession() })
})

ipcMain.handle('commands:catalog', async () => {
  if (!gateway) throw new Error('gateway is not connected')
  return gateway.request('commands.catalog', {})
})

ipcMain.handle('commands:dispatch', async (_event, payload: unknown) => {
  if (!gateway) throw new Error('gateway is not connected')
  const { name, arg } = (payload ?? {}) as { name?: unknown; arg?: unknown }
  if (typeof name !== 'string' || name.trim() === '') throw new Error('invalid command name')
  return gateway.request('command.dispatch', {
    name: name.trim(),
    arg: typeof arg === 'string' ? arg : '',
    session_id: await ensureSession()
  })
})

// The YOLO zap (tasks 1.6.B5.21/B5.22). Two guarantees live here rather than in
// the renderer, because both protect something outside this window:
//   - no `scope` is ever sent, so their global branch (which rewrites
//     `approvals.mode` in config.yaml and would destroy this app's `smart`
//     mode) is unreachable from the UI. The type has no 'global' member either.
//   - a session is REQUIRED and is never created for this: with no live
//     session their handler falls through to `HERMES_YOLO_MODE` in the
//     gateway's own environment, i.e. it would flip approvals for every
//     session of the process.
// `value` is an explicit '1'/'0' — any other value, empty string included,
// makes their handler invert the current state instead.
// --- Profiles (task 1.6.B5.23) ---------------------------------------------
// The batch's one REST surface, and the reason is not preference: there are no
// `profile.*` methods in the gateway at all (owner decision B5-1=C, rule R1).
// Every route below was measured by `runtime/profiles-probe.mjs` against a live
// process before this was written.
//
// What this app deliberately does NOT call: `POST /api/profiles/active`. It
// writes a sticky preference that changes which profile the user's own CLI
// picks up next time, and their handler's comment says it does not retarget a
// running process anyway. Switching a chat is done the way that actually works
// — the `profile` parameter on `session.create`/`session.resume`, measured
// accepted by the probe.

ipcMain.handle('profiles:list', async () => {
  const target = restTarget()
  const [listed, active] = await Promise.all([
    hermesRest<unknown>(target, '/api/profiles'),
    hermesRest<unknown>(target, '/api/profiles/active')
  ])
  const { current, active: sticky } = parseActiveProfile(active)
  return {
    profiles: parseProfileList(listed),
    // What sessions are actually built against right now: the profile the user
    // picked in this app, or the one the gateway was launched with.
    current: sessionProfile ?? current,
    launched: current,
    active: sticky
  }
})

ipcMain.handle('profiles:create', async (_event, payload: unknown) => {
  const { name } = (payload ?? {}) as { name?: unknown }
  if (!isValidProfileName(name)) throw new Error(mainT('profile.invalidName'))
  const created = await hermesRest(restTarget(), '/api/profiles', {
    method: 'POST',
    body: { name }
  })
  await finishNewProfile(name) // D-195, 3J.4
  return created
})

// DESTRUCTIVE — removes the profile's whole directory: its config, keys, skills
// and session history. Three checks live here rather than in the renderer:
// the confirmation, the name (it goes into a URL path segment), and the two
// profiles that must never be deleted.
ipcMain.handle('profiles:delete', async (_event, payload: unknown) => {
  const { name, confirmed } = (payload ?? {}) as { name?: unknown; confirmed?: unknown }
  if (confirmed !== true) throw new Error('удаление профиля требует подтверждения')
  if (!isValidProfileName(name)) throw new Error(mainT('profile.invalidName'))
  const target = restTarget()
  const { current } = parseActiveProfile(await hermesRest<unknown>(target, '/api/profiles/active'))
  const refusal = refuseProfileDeletion(name, sessionProfile ?? current)
  if (refusal) throw new Error(refusal)
  return hermesRest(target, `/api/profiles/${encodeURIComponent(name)}`, { method: 'DELETE' })
})

// Points new and resumed sessions at another profile. The active session is
// abandoned the same way a project switch abandons it (task 1.20): the next
// send builds a session under the new profile, and the renderer clears the
// transcript to match.
ipcMain.handle('profiles:use', async (_event, payload: unknown) => {
  const { name } = (payload ?? {}) as { name?: unknown }
  if (!isValidProfileName(name)) throw new Error(mainT('profile.invalidName'))
  const target = restTarget()
  const { current } = parseActiveProfile(await hermesRest<unknown>(target, '/api/profiles/active'))
  sessionProfile = name === current ? undefined : name
  resetActiveSessionForProjectSwitch()
  return { ok: true, current: sessionProfile ?? current }
})

// Задачи 3C.1 и 3D.6 (SPEC UR27). От нашей проводки роестра осталось одно:
// список профилей для снимка, который читает инструмент `aec-roster`. Экраны
// ведёт их плагин (3D.3), обращения к ядру идут его путём.
//
// Зависимость вносится здесь, потому что здесь живёт шлюз: модуль роестра не
// должен знать, к какому ядру мы сейчас подключены.
configureRoster({
  request: async (method, params) => {
    if (!gateway) throw new Error(mainT('common.noCoreConnectionLc'))
    // Метод приходит строкой из модуля роестра, а карта методов типизирована по
    // именам. Сужение здесь, в одном месте: проверять имя метода в каждом
    // вызове значило бы повторять карту вторым списком.
    return gateway.request(method as Parameters<typeof gateway.request>[0], params as never)
  }
})

// Задача 3D.4. Снимок роестра больше НЕ может держаться на `roster:list`:
// после 3D.3 роестр ведёт их плагин, а он этот обработчик не зовёт. Оставить
// как было значило бы получить худший вид отказа — `@имя` замолчало бы МОЛЧА,
// прочитав файл, который никто не обновляет.
//
// ПОЧЕМУ ОПРОС, А НЕ СОБЫТИЕ. Ядро о создании профиля не сообщает: в
// `tui_gateway/**` нет ни одного события про профили (замерено 2026-09-05).
// Их плагин узнаёт о новом боте своим опросом в рендерере, но рендерер — не
// источник для главного процесса: снимок нужен и когда окно закрыто, а агент
// работает.
//
// ЧТО СТОИТ ОПРОС. Один `profiles.list` в минуту по уже открытому сокету, и
// запись на диск только при изменении (`writeRosterSnapshot` возвращает false,
// когда содержимое совпало) — то есть перезапуск MCP-сервера случается ровно
// тогда, когда роестр действительно поменялся.
const ROSTER_SNAPSHOT_POLL_MS = 60_000
let rosterSnapshotTimer: NodeJS.Timeout | undefined

async function refreshRosterSnapshot(): Promise<void> {
  if (!gateway) return
  try {
    await syncRosterTool(await listRoster())
  } catch (error: unknown) {
    // Ядро могло ещё не подняться или отвалиться — это не повод шуметь на
    // каждый тик. Причина уходит в журнал (задача 3.29), а следующий тик
    // попробует снова.
    console.error('aecpilot: roster snapshot refresh failed', error)
  }
}

export function startRosterSnapshotPolling(): void {
  if (rosterSnapshotTimer) return
  rosterSnapshotTimer = setInterval(() => void refreshRosterSnapshot(), ROSTER_SNAPSHOT_POLL_MS)
  // Первый снимок — сразу, а не через минуту: приложение только что открыли,
  // и обращение по имени должно работать с первой реплики.
  void refreshRosterSnapshot()
}

export function stopRosterSnapshotPolling(): void {
  if (!rosterSnapshotTimer) return
  clearInterval(rosterSnapshotTimer)
  rosterSnapshotTimer = undefined
}

ipcMain.handle('yolo:set', async (_event, enabled: unknown) => {
  if (!gateway) throw new Error('gateway is not connected')
  if (typeof enabled !== 'boolean') throw new Error('invalid yolo flag')
  if (!sessionId) throw new Error(mainT('yolo.noLiveSession'))
  return gateway.request('config.set', {
    key: 'yolo',
    value: enabled ? '1' : '0',
    session_id: sessionId
  })
})

// ── Задача 3E.11. Служебная механика окна (UR35) ───────────────────────────
//
// Три канала, у которых нет своего экрана: окно сообщает, что агент работает;
// человек запрещает F12; экран «о программе» спрашивает версию. Четвёртый из
// этой группы — фоновые подсказки (`ambient:claim`) — подключён раньше.

ipcMain.on('active-work:set', (event, payload: unknown) => {
  activeWorkByWindow.set(event.sender.id, normalizeActiveWork(payload))
  // Режим «пока агент работает» (T20.7) едет на этой же сводке, как у них.
  noteWorking(mergeActiveWork(activeWorkByWindow.values()).count > 0)
})

ipcMain.on('devtools:disable-f12', (_event, blocked: unknown) => {
  setDevtoolsBlocked(blocked === true)
})

// Задача 3G.23 (D-146): окно сообщает, что F12 у него назначен командой.
ipcMain.on('f12-shortcut:active', (event, active: unknown) => {
  if (active === true) f12ShortcutWindows.add(event.sender.id)
  else f12ShortcutWindows.delete(event.sender.id)
})

// ── Задача 3E.10. Правый клик и проверка орфографии (UR37) ─────────────────
//
// Меню рисует ОКНО — так у них, и поэтому подписи в нём переведены вместе со
// всем остальным. Здесь остаётся то, чего окно не может: глаголы правки
// действуют на сфокусированный элемент отправителя, байты картинки достаёт
// только `copyImageAt`, а словарь принадлежит сессии.

ipcMain.handle('context-menu:edit', (event, command: unknown) => {
  const verb = readEditCommand(command)
  if (verb === 'copy') event.sender.copy()
  else if (verb === 'cut') event.sender.cut()
  else if (verb === 'paste') event.sender.paste()
  else if (verb === 'selectAll') event.sender.selectAll()
})

ipcMain.handle('context-menu:copy-image', (event) => copyImageAtLastGesture(event.sender))

ipcMain.handle('context-menu-spellcheck:apply', (event, action: unknown) => {
  const parsed = readSpellcheckAction(action)
  if (parsed) applySpellcheckAction(event.sender, parsed)
})

ipcMain.handle('context-menu-spellcheck:guest-add-word', (_event, payload: unknown) => {
  const raw = (payload ?? {}) as { webContentsId?: unknown; word?: unknown }
  const word = typeof raw.word === 'string' ? raw.word.trim() : ''
  if (word !== '' && typeof raw.webContentsId === 'number') {
    addWordToGuestDictionary(raw.webContentsId, word)
  }
})

/** Версия — НАША, а не донорская (C12). Их поля про рассинхронизацию сборки
 * (`bundleOutOfSync`, `bundleCommitsBehind`) не заполняются: они про их
 * механизм обновления из исходников, которого у нас нет. Необязательные поля
 * их контракта, поэтому пропуск честнее выдуманного числа. */
ipcMain.handle('version:get', async () => {
  let hermesRoot = ''
  try {
    hermesRoot = (await loadServeModule()).HERMES_HOME_DIR
  } catch {
    // Удалённое ядро: его корень не на этой машине, и показывать нечего.
  }

  return {
    appVersion: app.getVersion(),
    electronVersion: process.versions.electron,
    nodeVersion: process.versions.node,
    platform: process.platform,
    hermesRoot
  }
})

ipcMain.handle('gateway:get-state', () => gatewayState)
ipcMain.handle('gateway:get-ready', () => lastGatewayReady)

// The two generic doors the donor's gateway client rides on (task 1.8.5).
// Their ~200 typed wrappers all funnel into one `request(method, params)` and
// one REST call, so these two handlers replace what would otherwise have been
// 200 edits to their files. Rules — including the two surfaces rule R2 forbids
// — live in `gateway-passthrough-pure.ts`; the token and the socket stay here.
/** Задача T20.10: сессии, в которых фильтр секретов проверен, — для каждого
 * шлюза свои (новый процесс ядра грузит плагины заново). Проверяется только
 * своё ядро: на ядро по адресу или через SSH фильтр ставим не мы, а mock-стенд
 * автотестов (`AEC_GATEWAY_URL`) плагинов не грузит. См. `secret-filter-guard-pure.ts`. */
let filterChecked: { gateway: unknown; sessions: Set<string> } | null = null

async function ensureSecretFilter(method: string, params: unknown): Promise<void> {
  if (!gateway || !startsTurn(method, params)) return
  if (remoteTarget() !== undefined || connectionMode() === 'ssh' || process.env.AEC_GATEWAY_URL)
    return
  const sessionId = turnSessionId(params)
  if (sessionId === null) return
  if (filterChecked?.gateway !== gateway) filterChecked = { gateway, sessions: new Set() }
  if (filterChecked.sessions.has(sessionId)) return
  let result: unknown
  try {
    result = await gateway.request('command.dispatch', {
      name: FILTER_STATUS_COMMAND,
      arg: '',
      session_id: sessionId
    })
  } catch (error: unknown) {
    result = undefined
    console.error('aecpilot: secret filter status check failed', error)
  }
  if (!filterLoaded(result)) {
    console.error('aecpilot: secret filter is NOT loaded in the core — turn refused')
    throw new Error(filterNotLoaded())
  }
  filterChecked.sessions.add(sessionId)
}

// --8<-- [start:gateway_rpc]
ipcMain.handle(
  'gateway:rpc',
  async (
    _event,
    payload: { method?: unknown; params?: unknown; timeoutMs?: unknown }
  ): Promise<GatewayRpcOutcome<unknown>> => {
    // Отказ возвращается ЗНАЧЕНИЕМ, а не исключением: `ipcRenderer.invoke`
    // доносит только текст, и код с данными JSON-RPC терялись по дороге
    // (находка D-37). Собирает их обратно `gateway-bridge.ts`.
    try {
      if (!gateway) throw new Error('gateway is not connected')
      const method = checkRpcCall(payload?.method)
      // A hidden turn is not a thing this product has (task 3.4в, risk R19).
      // Задача 5.14: язык ответов агента дописывается в SOUL создаваемого
      // специалиста здесь — их диалог собирает SOUL сам и про язык не знает, а
      // правка вендорного файла не входит в пять разрешённых (AGENTS §14).
      // D-121: сеанс, созданный их окном, работает в папке проекта.
      const params = applyProjectCwd(
        method,
        applySoulLanguage(
          method,
          sanitizeRpcParams(payload?.params),
          soulLanguageLine(loadAgentLanguage())
        ),
        currentProject?.vaultPath ?? null
      ) as never
      checkRpcAction(method, params as Record<string, unknown>)
      const timeoutMs = typeof payload?.timeoutMs === 'number' ? payload.timeoutMs : undefined
      // Task T99: a turn the person starts is «the agent's request» of the task journal.
      noteAgentTurn(method, params)
      await ensureSecretFilter(method, params)
      const value = await gateway.request(method as never, params, timeoutMs)
      // D-195: профиль специалиста, созданный их окном, получает плагин до того,
      // как ядро начнёт его обслуживать и загрузит его плагины; 3J.4 — SOUL.
      if (method === 'profiles.create') {
        await finishNewProfile((params as { name?: unknown } | null)?.name)
      }
      followWindowSession(method, value)
      return { ok: true, value }
    } catch (error: unknown) {
      return { ok: false, error: describeRpcFailure(error) }
    }
  }
)
// --8<-- [end:gateway_rpc]

// Ответ окна на вопрос ядра (0.21.3, задача 3.B5в) — кадр с id вопроса. Задача
// 3E.4 (R22): текст страницы предпросмотра, который окно шлёт ядру, помечается
// недоверенным ЗДЕСЬ, по имени запроса — дальше по пути правку делать негде
// (ядро не патчится, обработчик в окне — зона донора). Секрет (`secret`) едет
// в `answer.result.value` и здесь не читается, не пишется в журнал и не
// попадает в текст ошибки.
ipcMain.handle(
  'gateway:server-respond',
  (_event, payload: { id?: unknown; answer?: unknown }): boolean => {
    if (!gateway) return false
    const id = payload?.id
    const answer = payload?.answer as GatewayServerResponse | undefined
    if (typeof id !== 'string' || id === '' || !answer || typeof answer !== 'object') return false
    const method = serverRequestMethods.get(id)
    let outcome: boolean
    if ('result' in answer) {
      const result = isPlainRecord(answer.result) ? answer.result : {}
      outcome = gateway.respondToServerRequest(id, {
        result: method ? markUntrustedPageText(method, result) : result
      })
    } else if ('error' in answer && isPlainRecord(answer.error)) {
      const code = typeof answer.error.code === 'number' ? answer.error.code : -32000
      const message = typeof answer.error.message === 'string' ? answer.error.message : 'error'
      outcome = gateway.respondToServerRequest(id, { error: { code, message } })
    } else {
      return false
    }
    if (outcome) serverRequestMethods.delete(id)
    return outcome
  }
)

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Записать учётные данные, пришедшие из ИХ панели настроек, по нашему правилу
 * (задача 3E.2, C10/R2). Возвращает то же `{ ok: true }`, что вернуло бы ядро,
 * — их панель не знает, что запись поехала другим путём, и знать не должна.
 *
 * Отказы здесь ГРОМКИЕ: их панель показывает брошенную ошибку человеку. Тихо
 * ответить «сохранено», не сохранив, было бы худшим из вариантов — человек
 * ушёл бы с экрана, считая ключ введённым.
 */
async function captureCredentialWrite(write: {
  action: 'store' | 'clear'
  envVar: string
  value: string
}): Promise<{ ok: boolean }> {
  let profileDir: string | undefined
  try {
    profileDir = (await loadServeModule()).HERMES_HOME_DIR
  } catch {
    // Удалённое ядро: `.env` его профиля не на этой машине, проверять нечего.
  }

  // Full review 2026-12-02 (M8): the same checks as `keys:save`. Without them a reserved
  // name was answered «saved» while the start filtered it out, and the key silently did
  // nothing.
  if (write.action === 'store' && !isStorableKeyName(write.envVar)) {
    throw new Error(mainT('providerKey.reservedName', write.envVar))
  }
  if (write.action === 'store' && !isStorableKeyValue(write.value)) {
    throw new Error(mainT('providerKey.invalidValue'))
  }

  // Строка в `.env` профиля СИЛЬНЕЕ окружения (`get_env_value_prefer_dotenv` в
  // ядре), поэтому сохранить поверх неё значит сохранить в никуда.
  if (write.action === 'store' && profileDir && keyEnvVarStatus(profileDir, write.envVar)) {
    throw new Error(mainT('providerKey.envWins', write.envVar))
  }

  if (!setProviderKey(write.envVar, write.action === 'store' ? write.value : null)) {
    throw new Error(mainT('providerKey.noSafeStorage'))
  }

  // Удаление идёт и у ядра: значение могло лечь в `.env` до этого правила.
  if (write.action === 'clear') {
    try {
      await hermesRest(restTarget(), '/api/env', {
        method: 'DELETE',
        body: { key: write.envVar }
      })
    } catch (error: unknown) {
      console.error('aecpilot: could not clear the credential in the core .env', error)
    }
  }

  // Ключ доходит до ядра только окружением дочернего процесса — значит
  // вступает в силу со следующего старта и не раньше.
  await restartBackend()
  return { ok: true }
}

ipcMain.handle(
  'gateway:rest',
  async (
    _event,
    payload: { path?: unknown; method?: unknown; body?: unknown; timeoutMs?: unknown }
  ) => {
    const { method, path } = checkRestCall(payload?.method, payload?.path, {
      remoteCore: filesAreRemote()
    })

    // Задача 3E.2. Ключ, введённый в ИХ панели настроек инструментов, обязан
    // лечь в наше шифрованное хранилище, а не в `.env` профиля открытым
    // текстом (C10, R2). Правило разбирает значение по смыслу, а не по тому,
    // кто позвал: их файл при этом не правится вовсе.
    const envWrite = classifyEnvWrite(method, path, payload?.body)
    if (envWrite.action !== 'forward') return captureCredentialWrite(envWrite)

    // Task T90: a backup goes only into the profile's own folder (UR57), is never read back
    // through the core's file routes, and is made only where it can be saved — on this machine.
    guardBackupRequest(method, path, payload?.body)
    guardBackupArchiveAccess(path, payload?.body)
    const startsBackup = method === 'POST' && canonicalRoute(path) === '/api/ops/backup'
    if (startsBackup && remoteTarget() !== undefined) throw new Error(mainT('gateway.backupRemote'))

    // UR49: the sound goes to the core only while its recogniser is the local one. Asked again
    // here, not only at the press: a recording lasts up to minutes, and the agent may have
    // edited `config.yaml` meanwhile.
    if (
      isDictationUpload(method, canonicalRoute(path)) &&
      !(await dictation.mayRecord(requestProfile(path)))
    ) {
      throw new Error(mainT('dictation.notReady'))
    }

    // Task T54: a subagent route never carries a model key into config.yaml (C10).
    // Task T89 (review): a settings save never turns the real-profile browser on (HX36).
    const body = guardRealProfileConsent(
      method,
      path,
      guardDelegationRouteKeys(method, path, payload?.body)
    )
    if (body !== payload?.body) {
      console.warn(
        'aecpilot: model keys under `delegation` were left out of a settings save (C10); ' +
          'a subagent route that had one now uses its provider’s key'
      )
    }

    try {
      const result = await hermesRest(restTarget(), path, {
        method: method as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
        ...(body === undefined ? {} : { body }),
        ...(typeof payload?.timeoutMs === 'number' ? { timeoutMs: payload.timeoutMs } : {})
      })
      // Task T90: the archive this backup writes is the only one `save:backup` will take.
      const archive = (result as { archive?: unknown } | null)?.archive
      if (startsBackup && typeof archive === 'string') backupsThisRun.add(archive)
      // Их страница профилей создаёт специалиста REST-ом — тот же шаг, что у
      // диалога (D-195, 3J.4).
      const created = createdProfileByRest(method, path, payload?.body)
      if (created !== null) await finishNewProfile(created)
      return result
    } catch (error: unknown) {
      // One known core regression gets a message the user can act on instead
      // of a raw 500 (D-14); everything else is passed through untouched.
      const message = error instanceof Error ? error.message : String(error)
      const explained = explainProfileDeleteFailure(method, path, message)
      throw explained ? new Error(explained) : error
    }
  }
)

ipcMain.handle('settings:get', async () => {
  const settings = loadLlmSettings()
  let envOverridesKey = false
  try {
    const { HERMES_HOME_DIR } = await loadServeModule()
    envOverridesKey = keyEnvVarStatus(HERMES_HOME_DIR)
  } catch (error: unknown) {
    console.error('aecpilot: could not check profile .env for a key override', error)
  }
  return {
    model: settings.model,
    baseUrl: settings.baseUrl,
    hasKey: Boolean(settings.encryptedKey),
    encryptionAvailable: isEncryptionAvailable(),
    envOverridesKey
  }
})

ipcMain.handle('settings:save', async (_event, payload: unknown) => {
  const validated = validateSaveLlmSettingsPayload(payload)
  if (!validated.ok) throw new Error(validated.error)
  const { model, baseUrl, key } = validated.payload

  const current = loadLlmSettings()
  const next = {
    model: model !== undefined ? model : current.model,
    baseUrl: baseUrl !== undefined ? baseUrl : current.baseUrl,
    encryptedKey:
      key === null ? undefined : key !== undefined ? encryptKey(key) : current.encryptedKey
  }
  saveLlmSettings(next)

  return restartBackend(next)
})

/**
 * Переподключается к тому ядру, которое выбрано сейчас (задача 3.12).
 *
 * ДВА РАЗНЫХ МИРА. В удалённом режиме своего процесса быть НЕ ДОЛЖНО: он не
 * просто лишний — он второй агент на тех же файлах, со своими расписаниями и
 * своим индексом. Поэтому переход в удалённый режим его останавливает, а не
 * оставляет «на всякий случай».
 *
 * Обратный переход поднимает его заново — той же последовательностью, что и
 * старт приложения, иначе получилось бы два способа завести один процесс.
 */
/** Настройка ssh в том виде, в каком её понимает транспорт. Один перевод на
 * всё приложение: поля у нас и у них называются по-разному, и делать этот
 * перевод в каждом месте — верный способ развести их со временем. */
function sshTargetOf(settings: SshSettings): SshTarget | null {
  return readSshTarget({
    sshHost: settings.host,
    sshUser: settings.user,
    sshPort: settings.port,
    sshKeyPath: settings.keyPath,
    sshRemoteHermesPath: settings.remoteHermesPath,
    sshRemoteProfile: settings.remoteProfile
  })
}

/** Поднимает ядро на той машине и подключается к нему через туннель.
 *
 * Возвращает ответ, а не бросает: отказ сервера — это то, что человеку надо
 * показать словами, а не запись в журнале при пустом окне. */
async function connectViaSsh(): Promise<ReconnectOutcome> {
  const target = sshTargetOf(sshSettings())
  if (!target) return { ok: false, error: mainT('connection.noMachine') }

  const result = await startSshTunnel(target)
  if (!result.ok) {
    console.warn('aecpilot: ssh tunnel FAIL', result.sshError)
    return { ok: false, error: result.error, sshError: result.sshError }
  }

  const remote = remoteTarget()
  if (!remote) return { ok: false, error: mainT('connection.tunnelNoConnect') }

  // SECURITY: адрес сокета несёт токен — он собирается здесь и здесь остаётся.
  await connectGateway(wsUrlFor(remote.baseUrl, remote.token))
  return { ok: true }
}

/** Чем закончилась попытка подключиться. `sshError` — их код ошибки: их экран
 * по нему показывает СВОЙ текст с нужным действием, и терять его значило бы
 * заменять шесть разных советов одним «не получилось». */
interface ReconnectOutcome {
  ok: boolean
  error?: string
  sshError?: string
}

async function reconnectForConnection(): Promise<ReconnectOutcome> {
  abandonAgentRuns(mainT('tasks.agentRun.lostLink'))
  gateway?.close()
  gateway = undefined
  sessionId = undefined
  sessionEpoch += 1
  ensureSessionPromise = undefined

  // Свой процесс не нужен ни в одном удалённом режиме — останавливаем до того,
  // как подключаться: два агента на тех же файлах это два индекса и два
  // расписания.
  const stopLocal = async (): Promise<void> => {
    // Задача T53.2: и единый шлюз (решение 0017) — свои расписания на этой машине,
    // пока работаем с ядром на той, означали бы второго агента на тех же задачах.
    if (localGatewayActive()) await stopLocalGateway()
    if (serveHandle && stopServeFn) {
      const handle = serveHandle
      serveHandle = undefined
      await stopServeFn(handle)
    }
  }

  if (connectionMode() === 'ssh') {
    await stopLocal()
    return connectViaSsh()
  }

  // Возврат из ssh: туннель, оставшийся жить, держал бы ядро на той машине.
  await stopSshTunnel()

  const remote = remoteTarget()

  if (remote) {
    await stopLocal()
    // SECURITY: адрес сокета несёт токен. Он собирается здесь и здесь же
    // остаётся — ни в журнал, ни через IPC он не уходит (см. `app-log`).
    await connectGateway(wsUrlFor(remote.baseUrl, remote.token))
    return { ok: true }
  }

  const restarted = await restartBackend()
  return { ok: restarted.ok, error: restarted.error }
}

/** Stops the hermes backend, applies `configOverride` to the profile's
 * config.yaml if given, and starts it again with the current credential env.
 *
 * Extracted from `settings:save` (task 1.6.B2.5) because saving a provider key
 * in the new "Доступы" section needs exactly the same sequence: keys are
 * injected into the child process's environment at spawn time, so a key that
 * arrives later only takes effect on the next start. One implementation means
 * the two paths cannot drift into leaving the app connected to a backend
 * running with stale credentials. */
// Задачи T31/T32 (решение владельца 2026-10-19): у сервера токен шлюза постоянный —
// клиент вводит его один раз, и перезагрузка сервера его не обнуляет. У приложения
// со своим ядром токен по-прежнему новый на каждый запуск: его никто не вводит.
let serverTokenValue: string | undefined
let serverTray: ServerTray | undefined

function serverTokenDeps(): Parameters<typeof loadOrCreateServerToken>[0] {
  return {
    userDataDir: app.getPath('userData'),
    secure: safeStorage,
    log: (message) => console.warn(message)
  }
}

/** Токен для `startServe`: постоянный у сервера, `undefined` (новый) у остальных. */
function serveToken(): string | undefined {
  if (currentRole() !== 'server') return undefined
  serverTokenValue ??= loadOrCreateServerToken(serverTokenDeps())
  return serverTokenValue
}

/** «Выдать новый токен» в меню значка сервера: шлюз перезапускается с ним, и
 *  клиенты со старым отключаются. */
async function rotateServerTokenAndRestart(): Promise<void> {
  serverTokenValue = rotateServerToken(serverTokenDeps())
  const outcome = await restartBackend()
  serverTray?.setState(outcome.ok ? 'running' : 'failed')
}

/** Задача T35.2 (решение владельца 2026-10-20): окно ключей моделей на сервере —
 *  тот же путь, что `keys:save` у окна приложения: наше шифрованное хранилище, затем
 *  перезапуск ядра, потому что ключ доходит до него только окружением при запуске. */
function openServerKeys(): void {
  openServerKeysWindow({
    rows: async () => {
      let profileDir: string | undefined
      try {
        profileDir = (await loadServeModule()).HERMES_HOME_DIR
      } catch (error: unknown) {
        console.error('aecpilot: could not locate the hermes profile for .env checks', error)
      }
      return serverKeyRows(
        Object.values(PROVIDER_PRESETS).map((preset) => preset.keyEnvVar),
        storedProviderKeyNames(),
        (envVar) => (profileDir ? keyEnvVarStatus(profileDir, envVar) : false)
      )
    },
    encryptionAvailable: isEncryptionAvailable,
    save: async (envVar, key) => {
      if (!setProviderKey(envVar, key)) return { stored: false, restarted: false }
      serverTray?.setState('starting')
      const outcome = await restartBackend()
      serverTray?.setState(outcome.ok ? 'running' : 'failed')
      return { stored: true, restarted: outcome.ok, error: outcome.error }
    },
    // Только в разработке: в установленной программе адрес из окружения увёл бы окно
    // с мостом сохранения ключа на чужую страницу (ревью 2026-10-21).
    ...(!app.isPackaged && process.env.ELECTRON_RENDERER_URL
      ? { rendererUrl: process.env.ELECTRON_RENDERER_URL }
      : {})
  })
}

/** Перезапуски ядра — по одному (ревью T35.2, 2026-10-21). На сервере их может
 *  начать и окно ключей, и «Выдать новый токен» в трее; второй, пришедший во время
 *  первого, видел бы `serveHandle === undefined`, пропускал остановку и упирался в
 *  занятый порт. Очередь, а не отказ: каждый из двух просил своё. */
let restartQueue: Promise<unknown> = Promise.resolve()

/** Full review 2026-12-02 (M9): restarts queued or running. While one runs, the gateway is
 *  between its stop and its new start, and `before-quit` must wait for it, not judge by
 *  `localGatewayActive()` at that moment. */
let restartsPending = 0

function restartBackend(
  ...args: Parameters<typeof restartBackendNow>
): ReturnType<typeof restartBackendNow> {
  restartsPending += 1
  const run = restartQueue.then(() => restartBackendNow(...args))
  restartQueue = run
    .catch(() => undefined)
    .finally(() => {
      restartsPending -= 1
    })
  return run
}

async function restartBackendNow(
  configOverride?: {
    model?: string
    baseUrl?: string
  },
  options: { keepConnection?: boolean } = {}
): Promise<{ ok: boolean; restarted: boolean; error?: string }> {
  // AEC_GATEWAY_URL (task 0.16 e2e mode): no hermes serve process is running
  // to restart — settings are saved, but nothing to reconnect.
  if (process.env.AEC_GATEWAY_URL) {
    return { ok: true, restarted: false }
  }
  // Задача T31: в установке «только приложение» своего ядра нет — запускать нечего.
  if (currentRole() === 'client') {
    return { ok: false, restarted: false, error: mainT('connection.clientHasNoCore') }
  }

  holdGatewayState = options.keepConnection === true
  try {
    const {
      startServe,
      waitHealthy,
      stopServe,
      ensureGateway,
      stopGateway,
      ticketRuntime,
      HERMES_HOME_DIR
    } = await loadServeModule()

    if (currentRole() === 'full') {
      // Задача T53.2 (решение 0017): ключ доходит до шлюза только окружением при его
      // запуске — как и до `serve`. Поэтому аккуратная остановка (`gateway stop`, не kill)
      // и снова `ensure`.
      gateway?.close()
      await stopLocalGateway()
      if (configOverride) applyModelConfigOverride(HERMES_HOME_DIR, configOverride)
      // M9: the app began to quit while the gateway was stopping — do not start it again.
      if (quitting) return { ok: false, restarted: false }
      // Task T99: also when this run started in another mode and the server never came up.
      await prepareWorkbenchAgentServer(HERMES_HOME_DIR)
      await startLocalGateway({ ensureGateway, stopGateway, ticketRuntime }, () => buildAgentEnv())
      sessionId = undefined
      sessionEpoch += 1
      ensureSessionPromise = undefined
      await connectGateway({ dial: gatewayDial })
      return { ok: true, restarted: true }
    }

    if (serveHandle && stopServeFn) {
      const oldHandle = serveHandle
      serveHandle = undefined
      await stopServeFn(oldHandle)
    }
    // Задача T53.4: на сервере рядом с `serve` живёт единый шлюз; ключ доходит до него
    // только окружением при запуске, поэтому он перезапускается вместе с `serve`.
    await stopLocalGateway()

    if (configOverride) applyModelConfigOverride(HERMES_HOME_DIR, configOverride)
    if (currentRole() === 'server') {
      await startServerGateway({ ensureGateway, stopGateway, ticketRuntime })
    }
    serveHandle = await startServeUnlessQuitting(startServe, stopServe)
    stopServeFn = stopServe
    // Без числа — окно берётся из `serve.mjs` (`HEALTH_TIMEOUT_MS`), где рядом
    // лежит замер холодного старта. Здесь стояло 30000, и это ровно тот случай,
    // ради которого находка D-36 заведена: человек меняет модель, шлюз
    // перезапускается, и на холодной машине «не поднялся» читается как поломка.
    await waitHealthy(serveHandle)

    // Close the old gateway client before wiring a new one — avoids two
    // live clients racing to forward events/state to the same windows.
    gateway?.close()
    sessionId = undefined
    sessionEpoch += 1
    ensureSessionPromise = undefined
    await connectGateway(serveHandle.wsUrl)

    return { ok: true, restarted: true }
  } catch (error: unknown) {
    console.error('aecpilot: backend restart FAIL', error)
    return {
      ok: false,
      restarted: false,
      error: error instanceof Error ? error.message : 'backend restart failed'
    }
  } finally {
    if (holdGatewayState) {
      holdGatewayState = false
      for (const win of BrowserWindow.getAllWindows()) {
        win.webContents.send('gateway:state', gatewayState)
      }
      // Окна не видели переподключения и не перечитали готовность ядра — строка
      // состояния так и показывала бы «нужна настройка». `setup.ready` ядро шлёт
      // само после своей загрузки, но до того, как мы подключились; по их же
      // коду это только подсказка «перечитай», без данных.
      broadcastToWindows(
        'chat:event',
        tagReplayEpoch(replayWatermark, { type: 'setup.ready', payload: {} } as GatewayEvent)
      )
    }
  }
}

// --- Provider keys, "Доступы" (task 1.6.B2.5) ------------------------------
// Owner decision R2: our own encrypted store, never their plaintext `.env`.
// The renderer learns exactly three things per credential env var — whether a
// key is stored, whether the profile's dev `.env` would override it, and
// whether this machine can encrypt at all. No value, and no mask of a value,
// crosses this boundary in either direction except the key being SET.

ipcMain.handle('keys:list', async (_event, envVars: unknown) => {
  const names = Array.isArray(envVars) ? envVars.filter(isCredentialEnvVarName) : []
  const stored = new Set(storedProviderKeyNames())
  let profileDir: string | undefined
  try {
    profileDir = (await loadServeModule()).HERMES_HOME_DIR
  } catch (error: unknown) {
    console.error('aecpilot: could not locate the hermes profile for .env checks', error)
  }
  // Names with a stored key are always listed, even if the catalogue no longer
  // mentions them: a key the user can no longer see is a key they cannot
  // delete.
  const allNames = [...new Set([...names, ...stored])].sort()
  return {
    encryptionAvailable: isEncryptionAvailable(),
    keys: allNames.map((envVar) => ({
      envVar,
      hasKey: stored.has(envVar),
      envOverrides: profileDir ? keyEnvVarStatus(profileDir, envVar) : false
    }))
  }
})

ipcMain.handle('keys:save', async (_event, payload: unknown) => {
  const { envVar, key, keepConnection } = (payload ?? {}) as {
    envVar?: unknown
    key?: unknown
    keepConnection?: unknown
  }
  if (!isCredentialEnvVarName(envVar)) throw new Error('invalid credential env var name')
  if (key !== null && typeof key !== 'string') throw new Error('invalid key')
  const value = key === null ? null : key.trim()
  if (value !== null && value === '') throw new Error('empty key')
  // Задача T35.2 (ревью 2026-10-21): сохранить — только под именем ключа, не системной
  // переменной, и только значение без управляющих символов; удалить — любое.
  if (value !== null && !isStorableKeyName(envVar)) throw new Error('reserved env var name')
  if (value !== null && !isStorableKeyValue(value)) throw new Error('invalid key')

  if (!setProviderKey(envVar, value)) {
    return {
      ok: false,
      restarted: false,
      error: mainT('providerKey.noSafeStorage')
    }
  }
  // A key only reaches hermes through the child process's environment, so it
  // takes effect on the next start and not before.
  return restartBackend(undefined, { keepConnection: keepConnection === true })
})

// --- Доступы Microsoft Graph (задача 3E.9а, SPECIFICATION UR34) ------------
//
// ТОЛЬКО ЧТЕНИЕ. Записывать учётные данные здесь нечем и не нужно: для этого
// уже есть `keys:save` — наше шифрованное хранилище, из которого значения
// попадают в окружение дочернего процесса ядра и никогда в `.env` профиля
// (решение владельца R2). Второй путь записи был бы вторым местом, где можно
// ошибиться секретом.
//
// ЗАЧЕМ ТОГДА ЭТОТ ОБРАБОТЧИК. Доступ к Graph складывается из четырёх мест
// (см. `graph-access-pure.ts`), и три из них живут в профиле, а не у нас.
// Человеку нужен один ответ на вопрос «чего не хватает», иначе он вводит секрет
// и получает тишину.
ipcMain.handle('graph:access', async (): Promise<GraphAccessState> => {
  const stored = new Set(storedProviderKeyNames())
  let profileDir: string | undefined
  try {
    profileDir = (await loadServeModule()).HERMES_HOME_DIR
  } catch (error: unknown) {
    console.error('aecpilot: could not locate the hermes profile for Graph access', error)
  }

  let configText: string | undefined
  if (profileDir) {
    try {
      configText = readFileSync(join(profileDir, 'config.yaml'), 'utf-8')
    } catch (error: unknown) {
      console.error('aecpilot: could not read config.yaml for Graph access', error)
    }
  }

  return {
    encryptionAvailable: isEncryptionAvailable(),
    keys: GRAPH_ENV_VARS.map((envVar) => ({
      envVar,
      hasKey: stored.has(envVar),
      envOverrides: profileDir ? keyEnvVarStatus(profileDir, envVar) : false
    })),
    // Профиль не прочитан — говорим это значением, а не показываем четыре
    // «выключено»: ядро на другой машине, и выключателей тут нет вовсе.
    profileRead: configText !== undefined,
    readiness: readGraphReadiness(configText ?? '')
  }
})

// --- Окно «Индекс и память» (задачи 3G.46–3G.47, D-172) ----------------------
//
// Выбор провайдеров RAG и памяти лежит в профиле ядра (`aec-providers.json`), а не
// в настройках приложения: он едет вместе с профилем, и на серверную машину фазы 6
// тоже. Ни значения ключа, ни его маски здесь нет — только `hasKey` по имени.

const DATA_PRESET_IDS = ['gemini', 'openai-api'] as const

ipcMain.handle('data-providers:get', async (): Promise<DataProvidersState> => {
  let profileDir: string | undefined
  try {
    profileDir = (await loadServeModule()).HERMES_HOME_DIR
  } catch (error: unknown) {
    console.error('aecpilot: could not locate the hermes profile for data providers', error)
  }
  const { agent, choices } = profileDir
    ? readDataProviderInputs(profileDir)
    : { agent: { provider: null }, choices: DEFAULT_DATA_PROVIDERS }
  const rag = ragProvider(agent, choices, profileDir ? localTargetSync(profileDir) : null)
  const memory = memoryProvider(agent, choices)
  const stored = new Set(storedProviderKeyNames())
  const keyNames = [
    ...new Set([
      ...DATA_PRESET_IDS.map((id) => PROVIDER_PRESETS[id].keyEnvVar ?? ''),
      ...dataKeyEnvVars(choices)
    ])
  ].filter(isCredentialEnvVarName)
  return {
    encryptionAvailable: isEncryptionAvailable(),
    profileRead: profileDir ? existsSync(join(profileDir, 'config.yaml')) : false,
    agentProvider: agent.provider,
    choice: serializeDataProviders(choices) as DataProvidersState['choice'],
    presets: DATA_PRESET_IDS.map((id) => {
      const preset = PROVIDER_PRESETS[id]
      return {
        id,
        keyEnvVar: preset.keyEnvVar ?? '',
        embedding: preset.models?.embedding ?? '',
        extraction: preset.models?.agent ?? '',
        memoryLlm: preset.models?.aux ?? '',
        memoryEmbedding: MEMORY_EMBEDDERS[id].model
      }
    }),
    keys: keyNames.map((envVar) => ({
      envVar,
      hasKey: stored.has(envVar),
      envOverrides: profileDir ? keyEnvVarStatus(profileDir, envVar) : false
    })),
    rag: rag.ok ? { ok: true } : { ok: false, reason: rag.reason },
    memory: memory.ok ? { ok: true } : { ok: false, reason: memory.reason },
    memoryPackages: await mem0PackagesInstalled()
  }
})

/** Задача T20.10: см. `core-packages-pure.ts`. На Windows venv кладёт пакеты в
 * `Lib/site-packages`, в остальных системах — в `lib/python3.N/site-packages`. */
async function mem0PackagesInstalled(): Promise<boolean | null> {
  try {
    const { VENV_DIR } = await loadHermesEnvModule()
    let site = join(VENV_DIR, 'Lib', 'site-packages')
    if (!existsSync(site)) {
      const python = readdirSync(join(VENV_DIR, 'lib')).find((name) => name.startsWith('python'))
      if (!python) return null
      site = join(VENV_DIR, 'lib', python, 'site-packages')
    }
    return distributionsInstalled(readdirSync(site), MEM0_DISTRIBUTIONS)
  } catch {
    return null
  }
}

/** Задача 3G.52: один запрос к провайдеру его ключом. Ключ берётся из нашего
 *  хранилища (или окружения запуска) и уходит только в заголовок; в тексте отказа
 *  его нет — только адрес-неудача и код ответа. */
async function providerRequest(
  baseUrl: string,
  keyEnvVar: string,
  path: string,
  body?: unknown
): Promise<{ ok: true; answer: unknown } | { ok: false; error: string }> {
  if (!/^https?:\/\//i.test(baseUrl)) {
    return { ok: false, error: mainT('provider.notHttp', baseUrl) }
  }
  // Task T80: a custom address without a key variable is a local server (Ollama,
  // LM Studio) — asked without an Authorization header.
  const key = keyEnvVar ? (buildProviderKeyEnv()[keyEnvVar] ?? process.env[keyEnvVar]) : ''
  if (keyEnvVar && !key) return { ok: false, error: mainT('provider.keyNotSet', keyEnvVar) }
  try {
    const response = await fetch(baseUrl.replace(/\/+$/, '') + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        ...(key ? { Authorization: `Bearer ${key}` } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' })
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000)
    })
    if (!response.ok) return { ok: false, error: mainT('provider.answered', response.status) }
    return { ok: true, answer: await response.json() }
  } catch (error: unknown) {
    const reason = error instanceof Error ? error.name : mainT('provider.networkError')
    return { ok: false, error: mainT('provider.noAnswer', reason) }
  }
}

/** Модель, которой построен индекс открытого проекта, и модель из его настроек
 *  (задача 3G.7) — то же чтение, что у индикатора индекса. */
function openIndexEmbedding(): { builtWith: string | null; projectModel: string | null } {
  if (!currentProject) return { builtWith: null, projectModel: null }
  const aec = join(currentProject.vaultPath, '.aecpilot')
  const readJson = (path: string): Record<string, unknown> => {
    try {
      const parsed: unknown = JSON.parse(readFileSync(path, 'utf-8'))
      return typeof parsed === 'object' && parsed !== null
        ? (parsed as Record<string, unknown>)
        : {}
    } catch {
      return {}
    }
  }
  const settings = readJson(join(aec, 'project.json')).settings as
    { embedding_model?: unknown } | undefined
  const asText = (value: unknown): string | null => (typeof value === 'string' ? value : null)
  return {
    builtWith: asText(readJson(join(aec, 'lightrag', 'aec-index.json')).embedding_model),
    projectModel: asText(settings?.embedding_model)
  }
}

ipcMain.handle('data-providers:models', async (_event, payload: unknown) => {
  const { choice, section } = (payload ?? {}) as { choice?: unknown; section?: unknown }
  let profileDir: string
  try {
    profileDir = (await loadServeModule()).HERMES_HOME_DIR
  } catch {
    return { ok: false, error: mainT('provider.profileNotFound') }
  }
  const { agent } = readDataProviderInputs(profileDir)
  const choices = parseDataProviders(JSON.stringify(choice ?? null))
  const resolved = dataSectionProvider(
    agent,
    choices,
    section === 'memory' ? 'memory' : section === 'extraction' ? 'extraction' : 'rag'
  )
  if (!resolved.ok) return { ok: false, error: resolved.reason }
  const answer = await providerRequest(resolved.baseUrl, resolved.keyEnvVar, '/models')
  if (!answer.ok) return answer
  const models = parseModelIds(answer.answer)
  return models.length > 0 ? { ok: true, models } : { ok: false, error: mainT('provider.noModels') }
})

ipcMain.handle('data-providers:save', async (_event, payload: unknown) => {
  const { choice, confirmed } = (payload ?? {}) as { choice?: unknown; confirmed?: unknown }
  const choices = parseDataProviders(JSON.stringify(choice ?? null))
  const keyNames = [
    choices.rag.keyEnvVar,
    choices.rag.extractionKeyEnvVar,
    choices.memory.keyEnvVar
  ]
  for (const name of keyNames) {
    if (name && !isCredentialEnvVarName(name)) {
      return { ok: false, error: mainT('provider.badKeyVarName', name) }
    }
  }
  let profileDir: string
  try {
    profileDir = (await loadServeModule()).HERMES_HOME_DIR
  } catch (error: unknown) {
    console.error('aecpilot: could not locate the hermes profile for data providers', error)
    return { ok: false, error: mainT('provider.profileNotFoundNotSaved') }
  }
  // Задача 3G.52: ширина вектора — только замеренная здесь же и только для той же
  // модели на том же адресе; смена эмбеддингов — вопрос до записи.
  const { agent, choices: saved } = readDataProviderInputs(profileDir)
  let next = keepMeasuredWidth(agent, saved, choices)
  if (confirmed !== true) {
    const warnings = embeddingChangeWarnings({
      agent,
      saved,
      next,
      index: openIndexEmbedding(),
      local: localTargetSync(profileDir)
    })
    if (warnings.length > 0) return { ok: false, warnings }
  }
  const probe = embeddingProbeTarget(agent, next)
  if (probe) {
    const answer = await providerRequest(probe.baseUrl, probe.keyEnvVar, '/embeddings', {
      model: probe.model,
      input: 'ширина вектора'
    })
    const width = answer.ok ? parseEmbeddingWidth(answer.answer) : null
    if (!width) {
      return {
        ok: false,
        error: mainT(
          'provider.dimsNotMeasured',
          probe.model,
          answer.ok ? mainT('provider.noVectorInAnswer') : answer.error
        )
      }
    }
    next = { ...next, memory: { ...next.memory, embeddingDims: width } }
  }
  try {
    writeFileSync(
      join(profileDir, 'aec-providers.json'),
      JSON.stringify(serializeDataProviders(next), null, 2) + '\n',
      'utf-8'
    )
  } catch (error: unknown) {
    console.error('aecpilot: could not write aec-providers.json', error)
    return { ok: false, error: mainT('provider.choiceNotWritten') }
  }
  // Открытый проект получает новое окружение сразу: `aec-rag` перерегистрируется
  // (ядро перечитывает MCP), профиль памяти переписывается. Без проекта — при
  // следующем открытии, тем же путём.
  if (currentProject) await registerAecSourcesForProject(currentProject.vaultPath)
  // Задача T83: выбрана локальная модель — процесс поднимается; выбор снят — гаснет.
  await syncLocalEmbeddings().catch((error: unknown) =>
    console.error('aecpilot: local embeddings sync FAIL', error)
  )
  return { ok: true }
})

// --- Локальная модель эмбеддингов: окно «Индекс и память» (задача T83) ----------

/** После новой модели меняется имя модели в окружении индекса — открытый проект
 *  получает его сразу. */
async function afterLocalModelChange(answer: { ok: boolean; error?: string }) {
  if (answer.ok && currentProject) await registerAecSourcesForProject(currentProject.vaultPath)
  return answer
}

/** Review T84: a new local model while «Локальная модель» is the saved choice changes
 *  the index's embedding model at once — asked BEFORE, as the save asks (3G.52). */
async function localModelWarnings(nextId: string, confirmed: unknown): Promise<string[]> {
  if (confirmed === true) return []
  const hermesHome = (await loadServeModule()).HERMES_HOME_DIR
  if (readDataProviderInputs(hermesHome).choices.rag.provider !== LOCAL_PROVIDER) return []
  const index = openIndexEmbedding()
  const from = (index.builtWith ?? '').trim()
  if (!from || from === nextId || (index.projectModel ?? '').trim()) return []
  return [mainT('provider.warnIndexModel', from, nextId)]
}

/** The file picked before a warning, reused when the person confirms. */
let pendingLocalModelFile: string | null = null

ipcMain.handle('dictation:status', () => dictation.status())
ipcMain.handle('dictation:setup', () => dictation.setup())
ipcMain.handle('dictation:remove', () => dictation.remove())
// UR49: микрофон — на одно нажатие. Само нажатие проверил preload (`userActivation`),
// здесь — что просит главный кадр НАШЕГО окна и что диктовка готова.
ipcMain.handle('dictation:request-microphone', async (event) => {
  if (event.senderFrame !== event.sender.mainFrame) return false
  if (!BrowserWindow.fromWebContents(event.sender)) return false
  if (!(await dictation.mayRecord())) return false
  grantMicrophone(event.sender)
  return true
})
ipcMain.handle('local-embeddings:status', () => localEmbeddings.status(true))
ipcMain.handle('local-embeddings:setup', async (_event, confirmed: unknown) => {
  const warnings = await localModelWarnings(RECOMMENDED_EMBEDDING.id, confirmed)
  if (warnings.length > 0) return { ok: false, warnings }
  return afterLocalModelChange(await localEmbeddings.setup())
})
ipcMain.handle('local-embeddings:search', async (_event, query: unknown) => {
  try {
    return { ok: true, hits: await localEmbeddings.search(String(query ?? '').slice(0, 200)) }
  } catch (error: unknown) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
})
ipcMain.handle('local-embeddings:files', async (_event, repo: unknown) => {
  try {
    return { ok: true, files: await localEmbeddings.files(String(repo ?? '').slice(0, 200)) }
  } catch (error: unknown) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
})
ipcMain.handle('local-embeddings:download', async (_event, payload: unknown) => {
  const { repo, paths, confirmed } = (payload ?? {}) as {
    repo?: unknown
    paths?: unknown
    confirmed?: unknown
  }
  const list = Array.isArray(paths) ? paths.map(String).slice(0, 16) : []
  const name = String(repo ?? '')
  if (list.length > 0) {
    const warnings = await localModelWarnings(downloadedModelId(name, list[0]), confirmed)
    if (warnings.length > 0) return { ok: false, warnings }
  }
  return afterLocalModelChange(await localEmbeddings.downloadOther(name, list))
})
ipcMain.handle('local-embeddings:pick-file', async (event, confirmed: unknown) => {
  if (confirmed === true && pendingLocalModelFile) {
    const file = pendingLocalModelFile
    pendingLocalModelFile = null
    return afterLocalModelChange(await localEmbeddings.useFile(file))
  }
  pendingLocalModelFile = null
  const owner = BrowserWindow.fromWebContents(event.sender)
  const options = {
    title: mainT('local.pickTitle'),
    properties: ['openFile' as const],
    filters: [{ name: 'GGUF', extensions: ['gguf'] }]
  }
  const picked = owner
    ? await dialog.showOpenDialog(owner, options)
    : await dialog.showOpenDialog(options)
  if (picked.canceled || picked.filePaths.length === 0) return { ok: false }
  const file = picked.filePaths[0]
  const warnings = await localModelWarnings(modelIdForFile(file), false)
  if (warnings.length > 0) {
    pendingLocalModelFile = file
    return { ok: false, warnings }
  }
  return afterLocalModelChange(await localEmbeddings.useFile(file))
})

// --- Экран памяти, слой 1 и автозапись (задача 5.4) ------------------------
//
// ПОЧЕМУ ФАЙЛАМИ, А НЕ ЧЕРЕЗ ЯДРО. Записку слоя 1 ядро хранит двумя обычными
// файлами в профиле и перечитывает при каждой сборке системного промпта
// (`agent/system_prompt.py`: `load_from_disk()`), то есть правка доезжает со
// следующего хода без перезапуска. Ни RPC, ни эндпойнта, который отдавал бы её
// ТЕКСТ, у них нет: `/api/memory` сообщает только провайдера и РАЗМЕРЫ файлов.
//
// ЧЕГО ЗДЕСЬ НЕТ И ПОЧЕМУ: списка фактов слоя 2. Его хранилище — встроенный
// qdrant, и он держит свою папку исключительно. Замерено
// `runtime/memory-store-access-probe.mjs`: при живом ядре второй читатель
// получает «Storage folder … is already accessed by another instance of Qdrant
// client». Обходов нет — HTTP-маршруты плагинов монтирует их ПАНЕЛЬ, которую
// шлюз не поднимает, а RPC «позови инструмент по имени» у шлюза отсутствует.
// Решение (qdrant сервером против новой поверхности) — владельца, см. TASKS 5.4.
ipcMain.handle('memory:read-notes', async () => {
  try {
    const { HERMES_HOME_DIR } = await loadServeModule()
    const dir = join(HERMES_HOME_DIR, 'memories')
    const read = (file: string): string => {
      try {
        return readFileSync(join(dir, file), 'utf-8')
      } catch {
        return '' // записки ещё нет — это обычное состояние чистого профиля
      }
    }

    return {
      ok: true as const,
      memory: read(NOTE_FILES.memory),
      user: read(NOTE_FILES.user),
      limits: NOTE_LIMITS,
      autowrite: parseAutowrite(
        (() => {
          try {
            return readFileSync(join(HERMES_HOME_DIR, AUTOWRITE_FILE), 'utf-8')
          } catch {
            return null
          }
        })()
      ).autowrite
    }
  } catch (error: unknown) {
    console.error('aecpilot: could not read the memory notes', error)
    return { ok: false as const, error: mainT('memory.readNoteFailed') }
  }
})

ipcMain.handle('memory:write-note', async (_event, payload: unknown) => {
  const value = payload as { target?: unknown; content?: unknown } | null
  const decision = decideNoteWrite(value?.target, value?.content)
  if (!decision.ok) return { ok: false as const, error: decision.error }

  try {
    const { HERMES_HOME_DIR } = await loadServeModule()
    const dir = join(HERMES_HOME_DIR, 'memories')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, decision.file), decision.content, 'utf-8')
    return { ok: true as const }
  } catch (error: unknown) {
    console.error('aecpilot: could not write the memory note', error)
    return { ok: false as const, error: mainT('memory.saveNoteFailed') }
  }
})

// ПЕРЕКЛЮЧАТЕЛЬ ТРОГАЕТ ДВА МЕСТА, потому что автозапись у памяти двойная:
// слой 2 пополняется концом хода (выключателя у ядра нет — его исполняет наш
// плагин, читая `aec-memory.json`), слой 1 — их фоновым разбором, у которого
// выключатель есть обычным ключом конфига. Человек просил «не записывай сам», а
// не «не записывай сам в одно из двух мест».
ipcMain.handle('memory:set-autowrite', async (_event, enabled: unknown) => {
  if (typeof enabled !== 'boolean') throw new Error('invalid autowrite flag')

  try {
    const { HERMES_HOME_DIR } = await loadServeModule()
    writeFileSync(
      join(HERMES_HOME_DIR, AUTOWRITE_FILE),
      serializeAutowrite({ autowrite: enabled }),
      'utf-8'
    )

    const configPath = join(HERMES_HOME_DIR, 'config.yaml')
    let original = ''
    try {
      original = readFileSync(configPath, 'utf-8')
    } catch {
      // конфига ещё нет — секция допишется в новый файл
    }
    writeFileSync(configPath, mergeBackgroundReview(original, enabled), 'utf-8')

    return { ok: true as const, autowrite: enabled }
  } catch (error: unknown) {
    console.error('aecpilot: could not change the memory autowrite flag', error)
    return { ok: false as const, error: mainT('memory.autowriteFailed') }
  }
})

ipcMain.handle('approvals:get-mode', async () => {
  try {
    const { HERMES_HOME_DIR } = await loadServeModule()
    const text = readFileSync(join(HERMES_HOME_DIR, 'config.yaml'), 'utf-8')
    return { mode: parseApprovalsMode(text) }
  } catch (error: unknown) {
    console.error('aecpilot: could not read config.yaml to get the approvals mode', error)
    return { mode: 'manual' }
  }
})

// Task 0.17: writes the profile's config.yaml directly (no gateway RPC — the
// gateway's `config.set {key:'yolo'}` only toggles off<->manual, not
// 'smart'). hermes re-reads config.yaml per command (cached on
// mtime_ns+size), so this applies live — no serve restart needed or wanted.
ipcMain.handle('approvals:set-mode', async (_event, mode: string) => {
  if (!isApprovalMode(mode)) throw new Error('invalid approvals mode')
  try {
    const { HERMES_HOME_DIR } = await loadServeModule()
    const configPath = join(HERMES_HOME_DIR, 'config.yaml')
    const original = readFileSync(configPath, 'utf-8')
    const merged = mergeApprovalsModeIntoConfigYaml(original, mode)
    if (merged.unexpectedStructure) {
      return {
        ok: false,
        error: 'config.yaml has an unexpected approvals block — leaving it untouched'
      }
    }
    if (merged.changed) writeFileSync(configPath, merged.text, 'utf-8')
    return { ok: true, mode }
  } catch (error: unknown) {
    console.error('aecpilot: could not set the approvals mode in config.yaml', error)
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'could not set the approvals mode'
    }
  }
})

// Task 1.3: opens a native "choose folder" dialog (createDirectory: true —
// the OS picker lets the user create a new empty folder in place) for the
// create-project flow. Returns null on cancel.
// Task 4D-15: the two bridge members the donor's composer drop engine calls.
// Why they are scoped the way they are — attachments.ts's header.
const ATTACHMENTS_DIR = join(app.getPath('userData'), 'attachments')

ipcMain.handle('attachments:save-image', async (_event, payload: unknown) => {
  const { bytes, extension } = (payload ?? {}) as { bytes?: unknown; extension?: unknown }
  if (!(bytes instanceof Uint8Array)) return { ok: false, error: 'bytes must be a Uint8Array' }
  try {
    return { ok: true, path: await saveAttachment(ATTACHMENTS_DIR, bytes, extension) }
  } catch (error: unknown) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
})

ipcMain.handle('attachments:read-data-url', async (_event, payload: unknown) => {
  const { path: filePath } = (payload ?? {}) as { path?: unknown }
  if (typeof filePath !== 'string' || filePath.length === 0) {
    return { ok: false, error: 'path must be a non-empty string' }
  }
  try {
    return {
      ok: true,
      dataUrl: await readAttachmentDataUrl(ATTACHMENTS_DIR, filePath, wasPickedByUser)
    }
  } catch (error: unknown) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
})

// Задача 3.27. Картинка из буфера обмена ОС. Пишется туда же, куда падают
// перетащенные, — иначе `attachments:read-data-url` откажется её читать для
// предпросмотра, и вставленная картинка окажется вложением без картинки.
// Пустой буфер — это ответ `path: ''`, а не ошибка: их композер показывает на
// него «в буфере нет картинки».
ipcMain.handle('attachments:save-clipboard', async () => {
  // Electron 44 (T52): no readImage() any more — the PNG comes through clipboard.read().
  const png = await readClipboardImagePng(clipboard)
  if (!png) return { ok: true, path: '' }
  try {
    return { ok: true, path: await saveAttachment(ATTACHMENTS_DIR, png, 'png') }
  } catch (error: unknown) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
})

// Ядро 0.21.3 (задача 3.B5в). Очень большая вставка текста — их композер
// превращает её в `.txt`-вложение (`use-composer-actions.ts`,
// `attachPastedText`). Их главный процесс пишет файл в свой каталог
// `composer-pastes`; у нас он падает туда же, куда картинки из буфера, —
// по той же причине: это единственный каталог, который окну потом дадут
// прочитать. Предел размера — тот же, что у любого вложения.
ipcMain.handle('attachments:save-paste', async (_event, payload: unknown) => {
  const { text } = (payload ?? {}) as { text?: unknown }
  if (typeof text !== 'string' || text.length === 0) {
    return { ok: false, error: 'text must be a non-empty string' }
  }
  try {
    return {
      ok: true,
      path: await saveAttachment(ATTACHMENTS_DIR, Buffer.from(text, 'utf8'), 'txt')
    }
  } catch (error: unknown) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
})

// Задача 3E.26 (SPEC UR22, замечание D-75, пункт Б). Их кнопка «открыть
// предпросмотр в браузере». Стоит здесь, а не рядом с остальными обработчиками
// предпросмотра, из-за ATTACHMENTS_DIR: ветка с выгрузкой содержимого кладёт
// файл именно туда, и вторая копия этого пути была бы хуже соседства.
//
// ЧТО ЗДЕСЬ ОСЛАБЛЕНО — сказано словами в `preview-external-pure.ts` и в SPEC
// UR22: по нажатию человека HTML, произведённый агентом, исполняется в НАСТОЯЩЕМ
// браузере, вне наших границ. Осталось же правило «только показанное человеку»:
// какой файл открыть, окно не выбирает.
ipcMain.handle('preview:open-external', async (_event, value: unknown) => {
  const scope = {
    attachmentsDir: ATTACHMENTS_DIR,
    projectRoot: projectFenceRoots(currentProject?.vaultPath)
  }
  let decision = decideOpenPreviewExternal(value, scope, wasPickedByUser)

  if (!decision.ok) return { ok: false, error: decision.error }

  // Файл на машине ядра здесь не существует: открыть его местным браузером
  // значило бы открыть чужой файл с тем же путём — или ничего.
  const local = 'reveal' in decision || decision.url.startsWith('file:')
  if (local && filesAreRemote()) {
    return { ok: false, error: mainT('preview.remoteCannotOpen') }
  }

  // Full review 2026-12-02 (H2): judge the file a link points to, not the link's own name —
  // `page.html` may be a symbolic link to a script.
  if ('absPath' in decision && decision.absPath) {
    let real: string
    try {
      real = fs.realpathSync.native(decision.absPath)
    } catch (error: unknown) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
    if (real !== decision.absPath) {
      decision = decideOpenPreviewExternal(real, scope, wasPickedByUser)
      if (!decision.ok) return { ok: false, error: decision.error }
    }
  }

  if ('reveal' in decision) {
    shell.showItemInFolder(decision.reveal)
    return { exported: false, ok: true }
  }

  try {
    await openExternalReporting(decision.url)

    // `exported` — окну, чтобы оно сказало человеку: содержимое вкладки ушло за
    // песочницу. Знает об этом главный процесс (он один видит, что путь лежит в
    // нашей папке выгрузки), а показать может только окно.
    return { exported: decision.staged, ok: true }
  } catch (error: unknown) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
})

// Задача 3.26 (находка D-42). Их тема красит НЕ только страницу: рамка окна,
// подложка до первой отрисовки и материал окна на macOS живут в главном
// процессе, и их `syncNativeTheme` держит их в согласии с выбранным режимом.
//
// `send`, а не `invoke`, потому что их контракт объявляет этот член
// возвращающим `void`, а их же вызов стоит ТЕЛОМ эффекта:
// `useEffect(() => syncNativeTheme(...), [...])`. Промис оттуда становится
// «функцией уборки» эффекта, и на ВТОРОМ срабатывании React зовёт его как
// функцию — приложение падало в их аварийный экран ровно на возврате темы ОС
// из тёмной в светлую. Отсюда правило: член, объявленный `=> void`, обязан
// возвращать `void`.
ipcMain.on('theme:set-native', (_event, mode: unknown) => {
  if (mode === 'system' || mode === 'light' || mode === 'dark') nativeTheme.themeSource = mode
})

// Задача 3.14. Разовые подсказки (звук конца хода, чтение ответа вслух)
// принадлежат ОДНОМУ окну: главный процесс — единственный, кто может решить
// гонку между ними. Разбор — `ambient-claim-pure.ts`.
const ambientClaims: ClaimState = new Map()

ipcMain.handle('ambient:claim', (_event, key: unknown) => claimCue(ambientClaims, key, Date.now()))

// Задача 3.12 (SPEC UR20). К какому ядру подключено приложение. Токен живёт
// только здесь: окну отдаётся признак «задан» и четыре последних знака.
/** Задача T53.2 (обзор): первый `ensure` не уложился в срок — шлюз, возможно, ещё
 *  поднимается. Несколько повторов с паузой, затем подключение; остановка шлюза (выход,
 *  перезапуск) обрывает повторы — `ensureLocalGatewayAgain` тогда отказывает. */
const GATEWAY_RETRY_ATTEMPTS = 3
const GATEWAY_RETRY_DELAY_MS = 15_000

async function connectWhenGatewayReady(): Promise<void> {
  for (let attempt = 1; attempt <= GATEWAY_RETRY_ATTEMPTS; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, GATEWAY_RETRY_DELAY_MS))
    // В очереди перезапусков (обзор T53.2): перезапуск ядра, начатый сохранением ключа, сам
    // подключает окно; повтор рядом с ним завёл бы второй живой клиент шлюза.
    const run = restartQueue.then(async (): Promise<boolean> => {
      if (!localGatewayActive() || (gateway && gatewayState !== 'closed')) return true
      await ensureLocalGatewayAgain()
      await connectGateway({ dial: gatewayDial })
      console.log(`aecpilot: core gateway connected on retry ${attempt}`)
      return true
    })
    restartQueue = run.catch(() => undefined)
    try {
      if (await run) return
    } catch (error: unknown) {
      console.error(`aecpilot: core gateway retry ${attempt} FAIL`, error)
    }
  }
}

/** Задача T53.4 (решение 0017): единый шлюз на сервере. Окну сервера он не нужен — сокет
 *  клиентов идёт в `serve`, а `serve` пересылает шлюзу комнаты, — поэтому только `ensure`,
 *  без билетов. Ошибка не роняет старт: без шлюза `serve` держит комнаты сам, а шлюз
 *  догоняет в фоне — расписания сервера идут только в нём (T53.3).
 *  Выход, начатый во время `ensure`, обрывает старт: `serve` после него стал бы сиротой
 *  (обзор T53.4). */
async function startServerGateway(mod: GatewayModule): Promise<void> {
  try {
    await startLocalGateway(mod, () => buildAgentEnv())
    console.log('aecpilot: server core gateway ready')
  } catch (error: unknown) {
    if (!quitting) {
      console.error('aecpilot: server core gateway start FAIL', error)
      void retryServerGateway()
    }
  }
  if (quitting) throw new Error(QUITTING)
}

const QUITTING = 'App is quitting'
const SERVER_GATEWAY_RETRIES = 3
const SERVER_GATEWAY_RETRY_MS = 30_000

/** Шлюз сервера не поднялся с первого раза (холодный первый старт дольше срока `ensure`):
 *  ещё три `ensure` того же шлюза с паузой. Без него на сервере не идут рутины. */
async function retryServerGateway(): Promise<void> {
  for (let attempt = 1; attempt <= SERVER_GATEWAY_RETRIES; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, SERVER_GATEWAY_RETRY_MS))
    if (quitting || !localGatewayActive() || localGatewayEndpoint()) return
    try {
      await ensureLocalGatewayAgain()
      console.log(`aecpilot: server core gateway ready on retry ${attempt}`)
      return
    } catch (error: unknown) {
      console.error(`aecpilot: server core gateway retry ${attempt} FAIL`, error)
    }
  }
  console.error(
    'aecpilot: server core gateway is not running — routines and group rooms of this server ' +
      'wait for the next restart'
  )
}

/** `serve` сервера — только если выход не начался; начался, пока `serve` поднимался, —
 *  остановить его сразу: `before-quit` уже прошёл и его не увидит. */
async function startServeUnlessQuitting(
  start: ServeModule['startServe'],
  stop: ServeModule['stopServe']
): Promise<ServeHandle> {
  if (quitting) throw new Error(QUITTING)
  const handle = await start({ extraEnv: buildAgentEnv(), token: serveToken() })
  if (quitting) {
    await stop(handle).catch(() => undefined)
    throw new Error(QUITTING)
  }
  return handle
}

/** `source` сеанса, который заводит главный процесс (быстрый ввод и наши команды). Канонический
 *  контракт шлюза принимает только свои значения (`gui`, `cli`, …) — как у их окна, `gui`. */
function sessionSource(): string {
  return windowWire() === 'canonical' ? 'gui' : 'aecpilot-desktop'
}

/** Задача T53.2 (решение 0017): на каком протоколе окно говорит с ядром. Решается заранее,
 *  по тому, ГДЕ ядро, — окно узнаёт это до того, как шлюз поднялся. */
function windowWire(): CoreWire {
  return coreWire({
    role: currentRole(),
    mode: connectionMode(),
    // The e2e mock stands in for this installation's core and speaks its wire; one smoke
    // check asks for the legacy wire to keep it covered (`AEC_GATEWAY_WIRE=legacy`).
    forceLegacy: Boolean(process.env.AEC_GATEWAY_URL) && process.env.AEC_GATEWAY_WIRE === 'legacy'
  })
}

ipcMain.handle('connection:get', () => ({ ...connectionView(), coreWire: windowWire() }))

// Задача 3.12. Имена из `~/.ssh/config` — те, что человек уже настроил сам.
// Приватные ключи при этом не открываются: `IdentityFile` для нас путь, а не
// содержимое (см. шапку `ssh-pure.ts`).
ipcMain.handle('connection:ssh-hosts', () => sshConfigHosts())
ipcMain.handle('connection:ssh-resolve', (_event, alias: unknown) => sshResolveHost(alias))

// Задача 3E.5 (UR31, риск R13). Адрес предпросмотра, который откроется ЗДЕСЬ.
// При удалённом ядре `localhost` в ответе агента означает петлю ТОЙ машины;
// разбор и проброс — в `ssh.ts`. Ответ всегда адрес: при локальном ядре или
// неподъёмном пробросе возвращается исходный, и человек видит обычную ошибку
// загрузки с адресом, который действительно не открылся.
ipcMain.handle('preview:reach', (_event, url: unknown) =>
  reachablePreviewUrl(typeof url === 'string' ? url : '')
)

// Задача 3.B4 (SPEC UR4, аннотации на предпросмотре). Снимок гостя
// `<webview>` для их режима «обвести и спросить». Гость обязан ПРИНАДЛЕЖАТЬ
// окну, которое просит: по номеру `webContents` можно назвать любой
// документ процесса, а снимать окно разрешено только своих гостей.
// Геометрия выреза — в `preview-capture-pure.ts`; здесь гость и отказы.
ipcMain.handle('preview:capture', async (event, payload: unknown) => {
  const value = payload as { rect?: unknown; viewport?: unknown; webContentsId?: unknown } | null
  const guest =
    typeof value?.webContentsId === 'number' ? webContents.fromId(value.webContentsId) : undefined
  if (!guest || guest.isDestroyed() || guest.hostWebContents?.id !== event.sender.id) {
    return { ok: false, error: mainT('preview.guestNotFound') }
  }

  try {
    const image = await guest.capturePage()
    return { ok: true, dataUrl: cropCapture(image, value?.rect, value?.viewport) }
  } catch (error: unknown) {
    return {
      ok: false,
      error: mainT('preview.captureFailed', error instanceof Error ? error.message : String(error))
    }
  }
})

// Task T52 (donor 0.23.0): a short lease on the preview guest and a script in
// its loaded document — their `read_preview` / `drive_preview` and annotations
// go only through this. Checks and lifecycle: `preview-guest-activity.ts`.
ipcMain.handle('preview-guest-activity:begin', (event, webContentsId: unknown) => {
  if (!Number.isSafeInteger(webContentsId)) throw new Error('Invalid preview guest')
  return beginPreviewGuestActivity(
    event.sender,
    webContents.fromId(webContentsId as number) ?? undefined,
    () => holdOwnerAwake(event.sender)
  )
})

ipcMain.handle('preview-guest-activity:end', (event, token: unknown) => {
  if (Number.isSafeInteger(token)) endPreviewGuestActivity(event.sender, token as number)
})

ipcMain.handle('preview-guest-activity:script', (event, token: unknown, code: unknown) => {
  if (!Number.isSafeInteger(token) || typeof code !== 'string') {
    throw new Error('Invalid preview script request')
  }
  return executePreviewGuestScript(event.sender, token as number, code)
})

// Задача 3E.8 (UR30, отменённый HX12). Окно ОС под нашим — ТОЛЬКО метаданные.
// Контракт приватности и причина, по которой на macOS разрешение не
// запрашивается, — в шапке `os-windows.ts`.
ipcMain.handle('os-window:below', () =>
  readWindowBelow(BrowserWindow.getAllWindows().map((win) => win.webContents.getOSProcessId()))
)

ipcMain.handle('connection:save', (_event, input: unknown) => saveConnection(input))

// «Проверить» — до сохранения и без него. Иначе человек узнавал бы об
// опечатке в адресе только после того, как ею заменил рабочее подключение.
ipcMain.handle('connection:test', async (_event, input: unknown) => {
  const request = readConnectionInput(input)

  if (request.mode === 'local') return { ok: true, reachable: true }

  if (request.mode === 'ssh') {
    // Проверяется то, что человек СЕЙЧАС видит в форме, поверх сохранённого:
    // поля, которых в запросе не было, он не менял.
    const target = sshTargetOf({ ...sshSettings(), ...request.ssh })
    if (!target) return { ok: false, error: mainT('connection.noMachine') }
    return probeSsh(target)
  }
  if (request.remoteUrl === '') return { ok: false, error: mainT('connection.badAddress') }

  // Токен берётся из запроса, а если его там нет — сохранённый: человек может
  // проверять новый адрес со старым токеном, не набирая его заново.
  const token = request.remoteToken !== '' ? request.remoteToken : connectionToken()
  if (token === '') return { ok: false, error: mainT('connection.noToken') }

  try {
    const status = await hermesRest<{ version?: string }>(
      { host: '', port: 0, token, baseUrl: request.remoteUrl },
      '/api/status',
      { timeoutMs: 10000 }
    )
    return {
      ok: true,
      reachable: true,
      version: status?.version ?? null,
      baseUrl: request.remoteUrl
    }
  } catch (error: unknown) {
    return {
      ok: false,
      reachable: false,
      error: error instanceof Error ? error.message : String(error)
    }
  }
})

// Задача T111: их форма удалённого сервера до ввода токена спрашивает, каким входом он
// пользуется (`probeConnectionConfig`). Проба идёт отсюда — окно в сеть не ходит (SPEC C9).
ipcMain.handle('connection:probe', (_event, remoteUrl: unknown) =>
  probeRemoteServer(typeof remoteUrl === 'string' ? remoteUrl : '', fetch, {
    badAddress: mainT('connection.badAddress'),
    unreachable: (why) => mainT('connection.unreachable', why)
  })
)

// Задача T111: их запись в буфер обмена (`writeClipboard`). Главный процесс пишет в буфер
// и тогда, когда документ потерял фокус (меню в портале), где `navigator.clipboard`
// отказывает; «Копировать путь» их дерева зовёт только этот член.
ipcMain.handle('clipboard:write-text', (_event, text: unknown) => {
  if (typeof text !== 'string') return false
  clipboard.writeText(text)
  return true
})

// «Применить» — это сохранить и переподключиться. Отдельный глагол их экрана:
// сохранённая, но не применённая настройка не должна молча менять то, с чем
// человек сейчас работает.
ipcMain.handle('connection:apply', async (_event, input: unknown) => {
  const outcome = saveConnection(input)
  if (!outcome.ok) return outcome

  // Настройка сохранена — но «применить» значит ПОДКЛЮЧИТЬСЯ, и неудача здесь
  // обязана вернуться отказом. Молчание превратило бы недоступный сервер в
  // бодрое «перезапускаю…», после которого не работает ничего.
  const connected = await reconnectForConnection()
  if (connected.ok) return outcome

  return { ...outcome, ok: false, error: connected.error, sshError: connected.sshError }
})

// Задача 3.24. Плавающая лента поверх чужих окон. Решения о границах и
// прозрачности — в `hud.ts` и `hud-pure.ts`.
ipcMain.handle('hud:open', (_event, request: unknown) =>
  openHud(
    (request ?? {}) as { sessionId?: unknown; profile?: unknown },
    process.env.ELECTRON_RENDERER_URL ?? rendererFileUrl()
  )
)
ipcMain.handle('hud:close', () => closeHud())
ipcMain.handle('hud:vibrancy', (_event, on: unknown) => setHudVibrancy(on))
ipcMain.on('hud:ignore-mouse', (_event, ignore: unknown) => setHudIgnoreMouse(ignore))
ipcMain.on('hud:begin-move', () => beginHudMove())
ipcMain.on('hud:end-move', () => endHudMove())
ipcMain.on('hud:move-by', (_event, delta: unknown) => moveHudBy(delta))
ipcMain.on('hud:set-bounds', (_event, bounds: unknown) => setHudBounds(bounds))
ipcMain.on('hud:set-session', (_event, value: unknown) => setHudSession(value))
ipcMain.handle('hud:get-state', () => hudState())

// Задача 3.14. Ещё одно окно приложения — полноценное, против того же ядра.
ipcMain.handle('window:open', () => {
  createWindow()
  return { ok: true }
})

// Задача 3M.3 (решение владельца 2026-10-14). «На весь экран» у графа — полный
// экран Windows. Включает его ОКНО по просьбе страницы, а не сама страница:
// разрешение `fullscreen` для страницы (политика 3.7a) остаётся закрытым. Выход
// любым путём — кнопкой, Esc или средствами ОС — окно сообщает странице, чтобы
// та сняла свой слой.
const fullScreenWatched = new WeakSet<BrowserWindow>()
ipcMain.handle('window:set-fullscreen', (event, on: unknown) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  if (!win) return false
  if (!fullScreenWatched.has(win)) {
    fullScreenWatched.add(win)
    win.on('leave-full-screen', () => {
      if (!win.isDestroyed()) win.webContents.send('window:fullscreen-left')
    })
  }
  win.setFullScreen(on === true)
  return true
})

// Окно одной сессии: открыть или, если оно уже есть, показать.
ipcMain.handle('window:open-session', (_event, payload: unknown) => {
  const { sessionId, watch } = (payload ?? {}) as { sessionId?: unknown; watch?: unknown }
  const planned = planSessionWindow(sessionId, { watch })
  if (!planned.ok) return { ok: false, error: planned.error }

  const key = `${String(sessionId)}${watch === true ? ':watch' : ''}`
  const existing = sessionWindows.get(key)
  if (existing && !existing.isDestroyed()) {
    if (existing.isMinimized()) existing.restore()
    existing.focus()
    return { ok: true }
  }

  const win = createWindow(planned.plan)
  sessionWindows.set(key, win)
  win.on('closed', () => sessionWindows.delete(key))
  return { ok: true }
})

// Задача 3E.5 (UR31). Вкладка браузера в своём окне: тот же рендерер с флагом
// `win=browser`, а не отдельная оболочка. Закрытие окна — сигнал их стороне
// вернуть вкладку в панель; без него вкладка осталась бы «где-то вынесенной»
// и исчезла бы из интерфейса совсем.
ipcMain.handle('window:open-browser', (_event, tabId: unknown) => {
  const planned = planBrowserWindow(tabId)
  if (!planned.ok) return { ok: false, error: planned.error }

  const key = String(tabId).trim()
  const existing = browserWindows.get(key)
  if (existing && !existing.isDestroyed()) {
    if (existing.isMinimized()) existing.restore()
    existing.focus()
    return { ok: true }
  }

  const win = createWindow(planned.plan)
  browserWindows.set(key, win)
  win.on('closed', () => {
    browserWindows.delete(key)
    for (const other of BrowserWindow.getAllWindows()) {
      if (!other.isDestroyed()) other.webContents.send('browser-popout:closed', key)
    }
  })
  return { ok: true }
})

// Задача 3.8а (SPEC UR29). Инструкции, которые проект несёт для агента.
ipcMain.handle('project-skills:get', () => projectSkillsView(currentProject?.vaultPath))
ipcMain.handle('project-skills:trust', (_event, trusted: unknown) =>
  setProjectSkillsTrust(currentProject?.vaultPath, trusted === true)
)

// Задача 3.29. Журнал приложения. Три глагола их контракта: открыть папку,
// отдать хвост (их экран восстановления после неудачного старта показывает
// последние строки) и записать падение рендерера — единственную запись,
// приходящую снаружи главного процесса.
ipcMain.handle('log:reveal', async () => {
  const directory = logDirectory()
  if (directory === '') return { ok: false, path: '', error: mainT('index.logNotCreated') }
  const failure = await shell.openPath(directory)
  return failure === ''
    ? { ok: true, path: directory }
    : { ok: false, path: directory, error: failure }
})

ipcMain.handle('log:recent', () => recentLogs())

ipcMain.on('log:renderer-error', (_event, report: unknown) => logRendererError(report))

// Задача 3.28. Показ уведомления ОС. КОГДА показывать, решает их хранилище
// (виды, молчание при видимом окне, защита от повторов) — здесь только показ и
// маршрут щелчка. `false` значит «не показали», а не «сломалось».
ipcMain.handle('notify:show', (_event, payload: unknown) => showNativeNotification(payload))

// Задача 3.28. На батарее их страховочные опросы растягиваются вчетверо.
ipcMain.handle('power:on-battery', () => isOnBattery())

// Задача 3.27. Три глагола «наружу»: спросить место, сохранить картинку из
// ленты, сохранить файл агента. Решения — в `save-out-pure.ts`, работа с
// диалогом и диском — в `save-out.ts`; здесь только `currentProject`, которого
// ни тот, ни другой модуль не знает.
ipcMain.handle('dialog:select-save-path', async (event, request: unknown) =>
  selectSavePath(BrowserWindow.fromWebContents(event.sender) ?? undefined, request as never)
)

ipcMain.handle('save:image', async (event, payload: unknown) => {
  const { source } = (payload ?? {}) as { source?: unknown }
  return saveImageOut(
    BrowserWindow.fromWebContents(event.sender) ?? undefined,
    projectFenceRoots(currentProject?.vaultPath),
    source
  )
})

ipcMain.handle('save:file', async (event, payload: unknown) => {
  const request = (payload ?? {}) as { path?: unknown; suggestedName?: unknown }
  return saveFileOut(
    BrowserWindow.fromWebContents(event.sender) ?? undefined,
    projectFenceRoots(currentProject?.vaultPath),
    request
  )
})

// Task T88 debt: their delete/rename hooks for a profile clear its preview cookie jar. A
// remote profile's deletion never reaches here (their store calls it for local ones only).
ipcMain.handle('preview:clear-profile-jar', async (_event, profile: unknown) => {
  if (!isValidProfileName(profile)) return { ok: false }
  const cleared = await clearPreviewJarForProfile(
    profile,
    previewPartitionForProfile,
    (partition) => session.fromPartition(partition)
  )
  return { ok: cleared }
})

// Task T90 (UR57): the agent backup leaves the core's home only through this dialog. Only an
// archive a backup of this run wrote is taken, once; whatever was not saved is deleted at quit.
const backupsThisRun = new Set<string>()

ipcMain.handle('save:backup', async (event, archive: unknown) => {
  if (typeof archive !== 'string' || !backupsThisRun.delete(archive)) {
    return { saved: false, error: mainT('saveOut.backupRefused') }
  }
  return saveBackupOut(
    BrowserWindow.fromWebContents(event.sender) ?? undefined,
    (await loadServeModule()).HERMES_HOME_DIR,
    archive
  )
})

// Task T52 (donor 0.23.0): their journal of uncertain sends, one file per renderer
// origin in userData (`prepared-submissions.ts`). Key and entry are opaque strings.
function preparedStore(event: Electron.IpcMainInvokeEvent): ReturnType<typeof preparedJournal> {
  const url = event.senderFrame?.url
  if (!url) throw new Error('Invalid prepared submission sender')
  return preparedJournal(app.getPath('userData'), new URL(url).origin)
}

ipcMain.handle('prepared-submissions:read', (event) => JSON.stringify(preparedStore(event).read()))

ipcMain.handle('prepared-submissions:update', (event, key: unknown, entry: unknown) => {
  if (typeof key !== 'string' || (entry !== null && typeof entry !== 'string')) {
    throw new Error('Invalid prepared submission')
  }
  preparedStore(event).update(key, entry === null ? null : JSON.parse(entry))
})

ipcMain.handle(
  'prepared-submissions:compare-and-set',
  (event, key: unknown, expected: unknown, entry: unknown) => {
    if (
      typeof key !== 'string' ||
      [expected, entry].some((value) => value !== null && typeof value !== 'string')
    ) {
      throw new Error('Invalid prepared submission comparison')
    }
    const parse = (value: unknown): unknown => (value === null ? null : JSON.parse(value as string))
    const { applied, current } = preparedStore(event).compareAndSet(
      key,
      parse(expected),
      parse(entry)
    )
    return { applied, current: current === null ? null : JSON.stringify(current) }
  }
)

// Task T52 (donor 0.23.0): keeps streamed output moving in a hidden window.
registerStreamWorkClock(ipcMain, (sender) => BrowserWindow.fromWebContents(sender))

// Task T52 (donor 0.23.0): `/save` hands over rendered text; the person picks
// where it goes (the project folder first), main writes it.
ipcMain.handle('save:text', async (event, request: unknown) => {
  const owner = BrowserWindow.fromWebContents(event.sender) ?? undefined
  return saveTextFileAs((request ?? {}) as Record<string, unknown>, {
    defaultDir: () => currentProject?.vaultPath ?? app.getPath('documents'),
    defaultTitle: mainT('saveOut.saveTextTitle'),
    showSaveDialog: (options) =>
      owner ? dialog.showSaveDialog(owner, options) : dialog.showSaveDialog(options)
  })
})

// Task 3.17. Their composer adds files and folders to the context through
// `window.hermesDesktop.selectPaths`; the dialog runs HERE for the same reason
// `attach:pick` does — the renderer must never be handed a path it did not get
// from a human through a trusted dialog. What the request may ask for is
// translated by `planSelectPaths`, which is tested: a swapped
// `openFile`/`openDirectory` is a button doing the wrong thing quietly.
ipcMain.handle('dialog:select-paths', async (event, request: unknown) => {
  const win = BrowserWindow.fromWebContents(event.sender) ?? undefined
  const plan = planSelectPaths(request as SelectPathsRequest | undefined)
  const options = {
    ...(plan.title === undefined ? {} : { title: plan.title }),
    ...(plan.defaultPath === undefined ? {} : { defaultPath: plan.defaultPath }),
    ...(plan.filters === undefined ? {} : { filters: plan.filters }),
    properties: plan.properties as OpenDialogOptions['properties']
  }
  const result = win
    ? await dialog.showOpenDialog(win, options)
    : await dialog.showOpenDialog(options)
  if (result.canceled) return []

  // Задача 3.13b: главный процесс запоминает, что показал человеку. При
  // удалённом ядре вложение уедет байтами, и прочитать их можно будет только
  // потому, что этот файл выбрал человек, — а не потому, что окно назвало путь.
  for (const picked of result.filePaths) rememberPickedPath(picked)

  return result.filePaths
})

ipcMain.handle('project:pick-directory', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender) ?? undefined
  const result = win
    ? await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] })
    : await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] })
  if (result.canceled || result.filePaths.length === 0) return null
  // Task 4D-11: main remembers what it just showed a human, so `project:create`
  // below can tell a chosen folder from one the renderer made up.
  rememberPickedPath(result.filePaths[0])
  return result.filePaths[0]
})

ipcMain.handle('project:create', async (_event, payload: unknown) => {
  if (typeof payload !== 'object' || payload === null) {
    return { ok: false, error: 'invalid payload' }
  }
  const { dirPath, name, confirmed } = payload as Record<string, unknown>
  if (typeof dirPath !== 'string' || dirPath.length === 0) {
    return { ok: false, error: 'dirPath must be a non-empty string' }
  }
  // Задача T33: ядро на сервере — проект создаёт сервер в выбранной на нём папке
  // (папку выбирают их удалённым диалогом, на диске сервера), имя ставит клиент.
  if (filesAreRemote()) {
    return openRemoteProject(dirPath, typeof name === 'string' ? name : undefined)
  }
  if (!isAbsolute(dirPath)) {
    return { ok: false, error: 'путь к папке должен быть абсолютным' }
  }
  // Task 4D-11. The renderer may only name a folder a human picked in a native
  // dialog this process opened. Anything else — including a perfectly valid
  // absolute path — is refused, because "the window asked" is not evidence that
  // anyone chose it. See picked-paths.ts for why the guard is shaped this way.
  if (!wasPickedByUser(dirPath)) {
    return { ok: false, error: 'папку проекта нужно выбрать в диалоге выбора папки' }
  }
  if (typeof name !== 'string') {
    return { ok: false, error: 'name must be a string' }
  }

  // Task 1.5.4 (Obsidian-style init): a non-empty dirPath with its own
  // AGENTS.md/.aecpilot comes back as `needsConfirm` — surfaced as-is,
  // without touching currentProject/recents/scan scheduler, same shape as
  // sources:add's two-step confirm below.
  const result = createProject(dirPath, name, agentsTemplatePath(), {
    confirmed: confirmed === true
  })
  if ('needsConfirm' in result) return result
  if (!result.ok) return result

  currentProject = result.project
  watchProjectFolder(result.project.vaultPath)
  closeWorkbenchWindows()
  void openWorkbench(result.project.vaultPath)
  // Задача 3.8а (UR29): в конфиге ядра стоят каталоги скилов РОВНО текущего
  // проекта — и только если он доверен и не менялся. Отсюда и «скилы одного
  // проекта не видны в другом», и «отзыв доверия отключает их немедленно».
  applyProjectSkills(result.project.vaultPath)
  startScanSchedulerForProject(result.project.vaultPath)
  // Task 1.20: register aec-sources against THIS project's project.json
  // (mechanic 1.12) and abandon any session tied to whatever was open
  // before, before the recents/broadcast steps below — so by the time a
  // renderer can react to `project:opened`, both are already in place for
  // the very next chat message.
  await registerAecSourcesForProject(result.project.vaultPath)
  resetActiveSessionForProjectSwitch()
  try {
    recordRecent({ ...result.project, openedAt: new Date().toISOString() })
  } catch (error: unknown) {
    // Best-effort — a broken recents file must never block opening the
    // freshly-created project.
    console.error('aecpilot: could not record recent project', error)
  }
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send('project:opened', result.project)
  }
  return result
})

// Task 1.4: opens an existing vault (`.aecpilot/project.json` already
// present — see project-manager.ts's openProject for the read/validate
// logic). Re-opening the already-open project (same vaultPath) is a no-op
// success, without re-recording the recent entry or re-broadcasting
// project:opened — the UI already reflects it.
ipcMain.handle('project:open', async (_event, payload: unknown) => {
  if (typeof payload !== 'object' || payload === null) {
    return { ok: false, error: 'invalid payload' }
  }
  const { vaultPath } = payload as Record<string, unknown>
  if (typeof vaultPath !== 'string' || vaultPath.length === 0) {
    return { ok: false, error: 'vaultPath must be a non-empty string' }
  }
  // Задача T33: ядро на сервере — и проект открывается там.
  if (filesAreRemote()) return openRemoteProject(vaultPath)
  if (!isAbsolute(vaultPath)) {
    return { ok: false, error: 'путь к папке должен быть абсолютным' }
  }

  if (currentProject && currentProject.vaultPath === vaultPath) {
    return { ok: true, project: currentProject }
  }

  // Находка D-47, послабленный вариант охранника: открыть можно то, что человек
  // выбрал в диалоге, ИЛИ то, что уже лежит в списке недавних. Строгая проверка
  // сломала бы открытие из недавних — там диалога не было; а доверять списку
  // можно потому, что ведёт его сам главный процесс: `recordRecent` зовётся
  // здесь, уже после успешного открытия, и окну до него не дотянуться.
  if (
    !wasPickedOrIsKnown(
      vaultPath,
      loadRecents().map((entry) => entry.vaultPath)
    )
  ) {
    return { ok: false, error: 'папку проекта нужно выбрать в диалоге выбора папки' }
  }

  // Task 1.5.4: a vaultPath with no .aecpilot/project.json yet comes back as
  // `needsInit` (not an error) — surfaced as-is, without touching
  // currentProject/recents/scan scheduler; the UI should offer to initialize
  // a project there via project:create instead.
  const result = openProject(vaultPath)
  if ('needsInit' in result) return result
  if (!result.ok) return result

  await activateOpenedProject(result.project)
  return result
})

// Task T74 (UR56): the open project's folder is watched, and every window
// hears which files changed (`vault:changed`) — the vault tree and an open
// document refresh on their own. One watcher at a time: a project switch
// replaces it. Details in `vault-watch.ts`.
let vaultWatch: VaultWatch | null = null

function watchProjectFolder(vaultPath: string | null): void {
  vaultWatch?.close()
  vaultWatch = null
  if (!vaultPath) return
  vaultWatch = startVaultWatch(vaultPath, (paths) => {
    for (const win of BrowserWindow.getAllWindows()) win.webContents.send('vault:changed', paths)
    // Task T98: a task file changed outside the program reaches the task service.
    workbenchFilesChanged(paths)
    // Task T104: a canvas changed — by this program or outside it — reaches its windows.
    canvasFilesChanged(paths)
  })
}

// --8<-- [start:activate_project]
/** Everything `project:open` does once the project has been read — shared with
 * the restore at start-up (task 3G.20, D-89), so both open a project the same way. */
async function activateOpenedProject(project: OpenProject): Promise<void> {
  currentProject = project
  watchProjectFolder(filesAreRemote() ? null : project.vaultPath)
  // Task T98 (decision 0025): the project's tasks — not in the «server + laptop» mode.
  closeWorkbenchWindows()
  void openWorkbench(filesAreRemote() ? null : project.vaultPath)
  // Задача 3.8а (UR29): в конфиге ядра стоят каталоги скилов РОВНО текущего
  // проекта — и только если он доверен и не менялся. Отсюда и «скилы одного
  // проекта не видны в другом», и «отзыв доверия отключает их немедленно».
  applyProjectSkills(project.vaultPath)
  startScanSchedulerForProject(project.vaultPath)
  // Task 1.20 — see the matching comment in project:create above.
  await registerAecSourcesForProject(project.vaultPath)
  resetActiveSessionForProjectSwitch()
  try {
    recordRecent({ ...project, openedAt: new Date().toISOString() })
  } catch (error: unknown) {
    // Best-effort — a broken recents file must never block opening the
    // project.
    console.error('aecpilot: could not record recent project', error)
  }
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send('project:opened', project)
  }
}
// --8<-- [end:activate_project]

ipcMain.handle('project:get-current', () => currentProject ?? null)

// Task 1.14: "сканировать сейчас" — fires an immediate scan (a no-op if one
// is already in flight; watch scan:state/scan:report for the outcome, not
// this call's resolution). `scan:get-state` mirrors gateway:get-state's
// hydrate-on-mount pattern for the renderer's minimal "идёт сканирование"
// indicator.
ipcMain.handle('scan:trigger', () => {
  // Задача 3.13b. Сканер строит индекс по МЕСТНЫМ путям для ядра, которое
  // сейчас работает не здесь: индекс, который никто не спросит, из документов,
  // которых агент не видит. Решение 3.13a — серверная поставка (фаза 6), а до
  // неё честный отказ вместо бессмысленной работы.
  // Задача T34: сканирует сервер по своему расписанию, в том числе при закрытом клиенте.
  if (filesAreRemote()) return { ok: false, error: mainT('remoteProject.scanOnServer') }
  if (!currentProject) return { ok: false, error: mainT('common.noProject') }
  void scanScheduler.triggerNow()
  return { ok: true }
})

ipcMain.handle('scan:get-state', async () => {
  // Задача T34: на клиенте — состояние сканера СЕРВЕРА: идёт ли скан, его последний
  // отчёт и чья машина сканирует.
  if (filesAreRemote()) {
    const state = currentProject ? await readServerState(currentProject.vaultPath) : null
    return {
      scanning: state?.scanning ?? false,
      lastReport: (state?.lastScan?.envelope as ScanReportEnvelope | undefined) ?? null,
      server: state
        ? {
            host: state.host,
            lastScanAt: state.lastScan?.at ?? null,
            ok: state.lastScan?.ok ?? null
          }
        : null
    }
  }
  return { scanning, lastReport: lastScanReport, server: null }
})

ipcMain.handle('project:list-recents', () => loadRecents())

// Task 1.7: lists the current project's connected sources. Empty array if no
// project is open or the config can't be read/validated.
ipcMain.handle('sources:list', () => {
  // Источники — это папки ЭТОЙ машины, которые читают наши расширения. Их
  // запускает само ядро, значит при удалённом ядре они живут там же, и здешний
  // список к его работе отношения не имеет (решение 3.13a: серверная поставка,
  // фаза 6). Пустой список — не «источников нет», а «спрашивать надо не здесь»;
  // словами это говорит окно.
  // T35.1: при сервере список — его `project.json`, прочитанный файловым API ядра.
  if (filesAreRemote()) return remoteSources()
  return currentProject ? listProjectSources(currentProject.vaultPath) : []
})

// Bugfix (owner manual run, block 6): a source added here only rewrites
// project.json — config.yaml's aec-sources `--project` arg stays the same
// path, so `registerAecSourcesForProject`'s "config unchanged" skip would
// never fire a reload for it, and the already-running aec-sources subprocess
// (which parsed project.json once, at its own startup) would keep serving
// its stale source list until the user switched projects and back. `reloadMcp`
// is called unconditionally here — best-effort, does not roll back the
// already-written project.json on failure — and deliberately does NOT reset
// the active chat session (see reloadMcp's doc comment): the project and cwd
// are unchanged, only the tool-backing data is, so the current session picks
// it up on its next tool call without losing history.
ipcMain.handle('sources:add', async (_event, payload: unknown) => {
  if (!currentProject) return { ok: false, errors: [mainT('common.noProjectLc')] }
  if (typeof payload !== 'object' || payload === null) {
    return { ok: false, errors: ['invalid payload'] }
  }
  const { rootPath, confirmed } = payload as Record<string, unknown>
  if (typeof rootPath !== 'string' || rootPath.length === 0) {
    return { ok: false, errors: ['rootPath must be a non-empty string'] }
  }
  // T35.1: папка — на диске сервера (её выбрали их удалённым диалогом); проверяет и
  // подключает её сам сервер. Охранник D-47 «выбрано в диалоге этого процесса» здесь
  // ничего не доказывает: тот же токен и так читает любой файл сервера API ядра.
  if (filesAreRemote()) {
    const answer = await sendServerRequest({
      id: randomUUID(),
      op: 'add-source',
      rootPath,
      confirmed: confirmed === true
    })
    if (answer.needsConfirm && answer.needsConfirm.length > 0) {
      return { needsConfirm: answer.needsConfirm }
    }
    return answer.ok
      ? { ok: true, sources: await remoteSources() }
      : { ok: false, errors: answer.errors }
  }
  if (!isAbsolute(rootPath)) {
    return { ok: false, errors: ['путь к источнику должен быть абсолютным'] }
  }
  // Находка D-47. Тот же охранник, что у `project:create` (задача 4D-11), и по
  // той же причине: окно называет путь, но не выбирает его. Здесь ставка выше,
  // чем при создании проекта, — источник не просто подключается, он целиком
  // уходит в индекс, в embeddings и в запросы к модели. Присланное окном
  // `confirmed` согласием человека не является ровно по той же причине, по
  // какой им не является путь; оно управляет вторым шагом, а не доступом.
  // Настоящий экран уже ходит через `project:pick-directory`, так что рабочий
  // путь этим не задет (SourcesPanel.handleAdd).
  if (!wasPickedByUser(rootPath)) {
    return { ok: false, errors: ['папку источника нужно выбрать в диалоге выбора папки'] }
  }
  const result = await addSourceToProject(currentProject.vaultPath, rootPath, {
    confirmed: confirmed === true
  })
  if (!('needsConfirm' in result) && result.ok) await reloadMcp()
  return result
})

// Task 1.8 fix-iteration 1: cheap per-source availability check (no
// directory read) — the sidebar calls this once per connected source on
// load, so every source's "RO"/"недоступен" badge shows up without a manual
// expand, and without the cost of a full recursive tree build per source.
ipcMain.handle('sources:status', async (_event, payload: unknown) => {
  if (!currentProject) return { ok: false, error: mainT('common.noProject') }
  if (typeof payload !== 'object' || payload === null) {
    return { ok: false, error: 'invalid payload' }
  }
  const { sourceId } = payload as Record<string, unknown>
  if (typeof sourceId !== 'string' || sourceId.length === 0) {
    return { ok: false, error: 'sourceId must be a non-empty string' }
  }
  return getSourceStatusResult(currentProject.vaultPath, sourceId)
})

// Task 1.16: disconnects a source (BDD "Отключение источника") —
// project.json is the source of truth and is updated first; a best-effort
// `aec-rag detach` run then marks that source's index.db rows `detached`
// (never deleted). A detach failure (missing binary, timeout, …) is logged
// but does NOT roll back the project.json removal — it will catch up on a
// retry/next scan regardless.
// Bugfix (owner manual run, block 6): same reasoning as sources:add above —
// removing a source only rewrites project.json, so `reloadMcp` is called
// unconditionally (best-effort, no session reset) once that write succeeds.
ipcMain.handle('sources:remove', async (_event, payload: unknown) => {
  if (!currentProject) return { ok: false, error: mainT('common.noProjectLc') }
  if (typeof payload !== 'object' || payload === null) {
    return { ok: false, error: 'invalid payload' }
  }
  const { sourceId } = payload as Record<string, unknown>
  if (typeof sourceId !== 'string' || sourceId.length === 0) {
    return { ok: false, error: 'sourceId must be a non-empty string' }
  }

  const result = removeSourceFromProject(currentProject.vaultPath, sourceId)
  if (!result.ok) return result

  await reloadMcp()

  try {
    await runDetach(currentProject.vaultPath, sourceId)
  } catch (error: unknown) {
    console.error('aecpilot: aec-rag detach FAIL (best-effort)', error)
  }

  return result
})

// Task 1.8: builds a connected source's directory tree for the sidebar's
// "Источники" activity — read-only, no-op when no project is open (a stale
// renderer call after the project was closed mid-flight must never throw).
ipcMain.handle('sources:tree', async (_event, payload: unknown) => {
  if (!currentProject) return { ok: false, error: mainT('common.noProject') }
  if (typeof payload !== 'object' || payload === null) {
    return { ok: false, error: 'invalid payload' }
  }
  const { sourceId } = payload as Record<string, unknown>
  if (typeof sourceId !== 'string' || sourceId.length === 0) {
    return { ok: false, error: 'sourceId must be a non-empty string' }
  }
  return getSourceTreeResult(currentProject.vaultPath, sourceId)
})

// Task 1.5.5 (docs/history/specs/workspace-sources.md § UI-операции): "Показать в
// проводнике" for a connected source's entry, at any nesting level
// (`rel: ''` targets the source's own root) — read-only, mirrors
// `vault:show-in-explorer` but resolved against the source's root instead of
// the vault.
ipcMain.handle('sources:show-in-explorer', async (_event, payload: unknown) => {
  if (!currentProject) return { ok: false, error: mainT('common.noProject') }
  if (typeof payload !== 'object' || payload === null) {
    return { ok: false, error: 'invalid payload' }
  }
  const { sourceId, rel } = payload as Record<string, unknown>
  if (typeof sourceId !== 'string' || sourceId.length === 0) {
    return { ok: false, error: 'sourceId must be a non-empty string' }
  }
  if (typeof rel !== 'string') return { ok: false, error: 'rel must be a string' }
  const source = listProjectSources(currentProject.vaultPath).find((s) => s.id === sourceId)
  if (!source) return { ok: false, error: mainT('common.sourceNotFound') }
  let absPath: string
  try {
    absPath = await resolveSourceEntryRel(source.root_path, rel)
  } catch (error: unknown) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
  // 3J.6: корень источника открывается САМ, а не выделенным в родительской
  // папке. Full review 2026-12-02 (M4): `project.json` the agent can write too, so the
  // root is opened only when it really is a folder — `openPath` on a file RUNS it.
  let isFolder = false
  try {
    isFolder = (await fs.promises.stat(absPath)).isDirectory()
  } catch {
    isFolder = false
  }
  if (rel === '' && isFolder) {
    const failure = await shell.openPath(absPath)
    return failure ? { ok: false, error: failure } : { ok: true }
  }
  shell.showItemInFolder(absPath)
  return { ok: true }
})

// 3J.6 (SPEC UR44): название источника в приложении — только в project.json.
ipcMain.handle('sources:rename', async (_event, payload: unknown) => {
  if (!currentProject) return { ok: false, error: mainT('common.noProjectLc') }
  const { sourceId, label } = (payload ?? {}) as Record<string, unknown>
  if (typeof sourceId !== 'string' || sourceId.length === 0) {
    return { ok: false, error: 'sourceId must be a non-empty string' }
  }
  if (typeof label !== 'string' || label.length > 200) {
    return { ok: false, error: 'label must be a string up to 200 characters' }
  }
  return renameSource(currentProject.vaultPath, sourceId, label)
})

// Task 1.5.5: resolves a connected source's entry to its absolute path,
// backing "Копировать путь" — the renderer copies the returned path itself
// (via the clipboard), it never builds the path on its own.
ipcMain.handle('sources:get-entry-path', async (_event, payload: unknown) => {
  if (!currentProject) return { ok: false, error: mainT('common.noProject') }
  if (typeof payload !== 'object' || payload === null) {
    return { ok: false, error: 'invalid payload' }
  }
  const { sourceId, rel } = payload as Record<string, unknown>
  if (typeof sourceId !== 'string' || sourceId.length === 0) {
    return { ok: false, error: 'sourceId must be a non-empty string' }
  }
  if (typeof rel !== 'string') return { ok: false, error: 'rel must be a string' }
  const source = listProjectSources(currentProject.vaultPath).find((s) => s.id === sourceId)
  if (!source) return { ok: false, error: mainT('common.sourceNotFound') }
  try {
    return { ok: true, path: await resolveSourceEntryRel(source.root_path, rel) }
  } catch (error: unknown) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
})

// Task 2.15: the index indicator and the ingest it starts.
//
// One run at a time, process-wide. Two concurrent ingests would race on the
// same `index.db` rows and on the same vector store, and the second one would
// mostly wait for SQLite anyway — «уже идёт» is a better answer than a queue
// nobody asked for.
let ingestState: IngestState = {
  error: null,
  failure: null,
  files: [],
  interrupted: null,
  lastReport: null,
  progress: null,
  running: false,
  stopping: false
}
// Task 3H.16: «Остановить» aborts this; the run stops at the next file or page.
let ingestAbort: AbortController | null = null

function publishIngestState(next: Partial<IngestState>): void {
  const wasRunning = ingestState.running
  ingestState = { ...ingestState, ...next }
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send('index:ingest-state', ingestState)
  }
  // T35.1: у сервера окна нет — ход индексации видит клиент через состояние сервера.
  if (
    currentRole() === 'server' &&
    (wasRunning !== ingestState.running ||
      Date.now() - serverStateWrittenAt >= SERVER_INGEST_WRITE_MS)
  ) {
    writeServerState()
  }
}

ipcMain.handle('index:status', async () => {
  if (!currentProject) return { ok: false, error: mainT('common.noProject') }
  try {
    const { runIndexStatus } = await import('./ingest-runner')
    return { ok: true, status: await runIndexStatus(currentProject.vaultPath) }
  } catch (error: unknown) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
})

// Task 3J.10: the Index page's tree — every file of the project with its state.
ipcMain.handle('index:inventory', async () => {
  if (!currentProject) return { ok: false, error: mainT('common.noProject') }
  try {
    const { runIndexInventory } = await import('./ingest-runner')
    return { ok: true, inventory: await runIndexInventory(currentProject.vaultPath) }
  } catch (error: unknown) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
})

// Task T98: the project's tasks — reading and changes from the windows.
registerWorkbenchIpc()
// Task T103 (UR58): a task given to «AECPilot» starts a new chat of the project. It is a
// chat of its own — the person's current one is not switched — created, attached and
// submitted the way quick entry does it; its turn's end comes back from the event stream.
setAgentAssignee(
  () => (gateway && currentProject && !filesAreRemote() ? agentSessionRunner : null),
  (task) => {
    const vaultPath = currentProject?.vaultPath
    if (!vaultPath) return []
    const sources = listProjectSources(vaultPath)
    return task.attachments.map((item) =>
      item.source === 'project'
        ? item.path
        : (attachmentPath(item, vaultPath, sources) ?? `${item.source}: ${item.path}`)
    )
  }
)
const agentSessionRunner: AgentSessionRunner = {
  async start(text, onEnd) {
    const client = gateway
    const project = currentProject
    if (!client || !project) throw new Error(mainT('common.noGatewayLc'))
    const created = await client.request('session.create', {
      source: sessionSource(),
      cwd: project.vaultPath,
      ...(sessionProfile ? { profile: sessionProfile } : {})
    })
    if (created.stored_session_id) tagSessionProject(created.stored_session_id, project.vaultPath)
    const live = created.session_id
    let done = false
    const stop = client.onEvent((event: GatewayEvent) => {
      if (done || event.session_id !== live) return
      if (event.type === 'message.complete') {
        done = true
        stop()
        const payload = (event as { payload?: { text?: unknown; status?: unknown } }).payload
        const status = payload?.status
        onEnd({
          status: status === 'error' || status === 'interrupted' ? status : 'complete',
          text: typeof payload?.text === 'string' ? payload.text : ''
        })
      } else if (event.type === 'error') {
        done = true
        stop()
        const payload = (event as { payload?: { message?: unknown } }).payload
        onEnd({
          status: 'error',
          text: typeof payload?.message === 'string' ? payload.message : ''
        })
      }
    })
    try {
      noteAgentTurn('prompt.submit', { session_id: live, text })
      const request = currentAgentRequest()
      await ensureSecretFilter('prompt.submit', { session_id: live })
      const canonical = windowWire() === 'canonical'
      if (canonical) {
        await client.request('session.resume', {
          session_id: live,
          defer_history: true,
          omit_messages: true,
          ...(sessionProfile ? { profile: sessionProfile } : {})
        })
      }
      await client.request('prompt.submit', {
        session_id: live,
        text,
        ...(canonical ? { submission_id: randomUUID() } : {})
      })
      return { sessionId: live, request }
    } catch (error) {
      done = true
      stop()
      throw error
    }
  }
}
// Task T100: the board, Gantt and canvas windows of the open project.
registerWorkbenchWindowIpc(
  () => (currentProject && !filesAreRemote() ? currentProject.vaultPath : null),
  createWindow
)
// Task T104: the project's canvases, read and saved by the main process only.
registerCanvasIpc({
  vaultPath: () => (currentProject && !filesAreRemote() ? currentProject.vaultPath : null),
  sources: (vaultPath) => listProjectSources(vaultPath)
})
// Task T106: the hidden window that draws for the agent's canvas tools.
registerCanvasHelper(createWindow)
exposeAgentToolsForE2e((text) =>
  noteAgentTurn('prompt.submit', { session_id: `e2e-${randomUUID()}`, text })
)
// Task T106 (UR62): «Отправить выделенное агенту» — the picked objects, as the agent's
// `canvas_read` lists them, go into the project's current chat with the person's words.
ipcMain.handle(
  'canvas:send-selection',
  async (_event, name: unknown, ids: unknown, ask: unknown) => {
    const vaultPath = currentProject && !filesAreRemote() ? currentProject.vaultPath : null
    if (!vaultPath) return { ok: false, error: mainT('workbench.window.unavailable') }
    if (typeof name !== 'string' || !isCanvasName(name)) {
      return { ok: false, error: mainT('canvas.badName') }
    }
    const picked = new Set(Array.isArray(ids) ? ids.map(String) : [])
    try {
      const elements = (await readCanvasElements(vaultPath, name)) ?? []
      const objects = describeElements(elements, picked)
      if (objects.length === 0) return { ok: false, error: mainT('canvas.send.nothing') }
      const question = typeof ask === 'string' ? ask.trim() : ''
      await submitToProjectChat(
        mainT('canvas.send.prompt', name, question, JSON.stringify(objects, null, 1)),
        false
      )
      const main = BrowserWindow.getAllWindows().find(
        (win) =>
          !win.isDestroyed() &&
          !/quick-entry|server-keys|workbench\.html/.test(win.webContents.getURL())
      )
      main?.show()
      main?.focus()
      return { ok: true, value: undefined }
    } catch (error: unknown) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  }
)
// Task T101: a file attached to a task is picked in the system dialog and kept as a
// path inside the project or one of its sources; the file itself is never touched.
ipcMain.handle('tasks:attach', async (event, id: unknown) => {
  const vaultPath = currentProject && !filesAreRemote() ? currentProject.vaultPath : null
  if (!vaultPath) return { ok: false, error: mainT('workbench.window.unavailable') }
  const parent = BrowserWindow.fromWebContents(event.sender) ?? undefined
  const picked = parent
    ? await dialog.showOpenDialog(parent, {
        defaultPath: vaultPath,
        properties: ['openFile', 'multiSelections']
      })
    : await dialog.showOpenDialog({
        defaultPath: vaultPath,
        properties: ['openFile', 'multiSelections']
      })
  if (picked.canceled || picked.filePaths.length === 0) return { ok: true, value: null }
  return attachToTask(String(id), picked.filePaths, vaultPath, listProjectSources(vaultPath))
})
// Task T101 (UR59): files dragged onto a card. The paths come from the window
// (`webUtils.getPathForFile`); each must be an existing file, and one from outside the
// project is copied into it, never moved.
ipcMain.handle('tasks:attach-files', async (_event, id: unknown, files: unknown) => {
  const vaultPath = currentProject && !filesAreRemote() ? currentProject.vaultPath : null
  if (!vaultPath) return { ok: false, error: mainT('workbench.window.unavailable') }
  // Never a network path or the program's own data (stage 5 security review).
  const forbidden = [app.getPath('userData'), (await loadServeModule()).HERMES_HOME_DIR]
  const paths = Array.isArray(files)
    ? files.filter(
        (one): one is string =>
          typeof one === 'string' &&
          isAbsolute(one) &&
          droppedFileAllowed(one, forbidden, realPathOrSelf)
      )
    : []
  if (paths.length === 0) return { ok: true, value: null }
  return attachToTask(String(id), paths.slice(0, 50), vaultPath, listProjectSources(vaultPath))
})
// Task T101 (UR59): attachments whose source or file is gone, for the card to mark.
ipcMain.handle('tasks:attachments-missing', async (_event, id: unknown) => {
  const vaultPath = currentProject && !filesAreRemote() ? currentProject.vaultPath : null
  const svc = vaultPath ? await workbenchReady() : null
  const task = svc?.get(String(id))
  if (!vaultPath || !task) return { ok: true, value: [] }
  return {
    ok: true,
    value: missingAttachments(task, vaultPath, listProjectSources(vaultPath))
  }
})
// Task T101 (AC17 п. 2): an attachment opens in the program the OS gives its type; the
// file is only opened, never written.
ipcMain.handle('tasks:open-attachment', async (_event, source: unknown, rel: unknown) => {
  const vaultPath = currentProject && !filesAreRemote() ? currentProject.vaultPath : null
  if (!vaultPath) return { ok: false, error: mainT('workbench.window.unavailable') }
  const file = attachmentPath(
    { source: String(source), path: String(rel) },
    vaultPath,
    listProjectSources(vaultPath)
  )
  if (!file || !existsSync(file)) return { ok: false, error: mainT('common.fileNotFound') }
  // Only a document opens in its program; anything else — a program, a script, a macro
  // document, a disk image — is shown in its folder (review T107, stage 5 security review).
  if (!opensAsDocument(file)) {
    shell.showItemInFolder(file)
    return { ok: true, value: undefined }
  }
  const failure = await shell.openPath(file)
  return failure === '' ? { ok: true, value: undefined } : { ok: false, error: failure }
})

// Task T97 (UR66): the Index page's «Дубли» tab. Only reads the index.
ipcMain.handle('index:duplicates', async () => {
  if (!currentProject) return { ok: false, error: mainT('common.noProject') }
  try {
    const { runDuplicates } = await import('./ingest-runner')
    return { ok: true, report: await runDuplicates(currentProject.vaultPath) }
  } catch (error: unknown) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
})

ipcMain.handle('quotes:check', async (_event, answer: unknown) => {
  // Несостоявшаяся проверка возвращается значением, а не исключением: рендерер
  // обязан отличать «выдержка не найдена» от «проверить не удалось», и второе
  // не должно выглядеть как первое.
  if (typeof answer !== 'string' || !answer.trim()) {
    return { available: false, reason: mainT('index.emptyAnswer'), quotes: [] }
  }
  if (!currentProject) return { available: false, reason: mainT('common.noProjectLc'), quotes: [] }
  try {
    const { runQuoteCheck } = await import('./quote-check')
    const { HERMES_HOME_DIR } = await loadServeModule()
    return await runQuoteCheck(currentProject.vaultPath, answer, HERMES_HOME_DIR)
  } catch (error: unknown) {
    return {
      available: false,
      reason: error instanceof Error ? error.message : String(error),
      quotes: []
    }
  }
})

ipcMain.handle('index:ingest-state', () => ingestState)

// Задача 3G.7: модель, которой индекс построен, против той, что считала бы сейчас.
// Сравнение читает два файла проекта и конфиг профиля — без процесса aec-rag и без
// сети, поэтому его можно спрашивать при каждом открытии индикатора.
ipcMain.handle('index:embedding-switch', () => {
  if (!currentProject) return null
  return pendingEmbeddingSwitch({
    ...openIndexEmbedding(),
    providerModel: ragEnvFromProfile(knownHermesHome).AEC_RAG_EMBEDDING_MODEL ?? null
  })
})

ipcMain.handle('index:ingest', async (_event, payload: unknown) => {
  if (!currentProject) return { started: false, error: mainT('common.noProject') }
  if (ingestState.running) return { started: false, error: mainT('common.indexingAlreadyRunning') }

  const full =
    typeof payload === 'object' && payload !== null && (payload as { full?: unknown }).full === true
  // T35.1: при сервере индексирует сервер — своим `aec-rag`, по своим дискам; здесь
  // только его ход в индикаторе. Выборочно и с перестройкой — на самом сервере.
  if (filesAreRemote()) {
    const partial =
      typeof payload === 'object' &&
      payload !== null &&
      ((payload as { rebuild?: unknown }).rebuild === true ||
        ((payload as { target?: unknown }).target ?? null) !== null)
    if (partial) return { started: false, error: mainT('remoteProject.wholeIndexOnly') }
    const answer = await sendServerRequest({ id: randomUUID(), op: 'ingest', full })
    if (!answer.ok) return { started: false, error: answer.errors.join('\n') }
    mirrorServerIngest()
    return { started: true }
  }
  // Задача 3G.7: перестройка стирает построенный индекс — только по явному флагу,
  // который ставит кнопка с вопросом о цене.
  const rebuild =
    typeof payload === 'object' &&
    payload !== null &&
    (payload as { rebuild?: unknown }).rebuild === true
  // Task 3H.18: «Проиндексировать» on a folder or a file of the tree. The path
  // is built here, the same way the graph's is — the window does not build paths.
  const target =
    typeof payload === 'object' && payload !== null
      ? (payload as { target?: unknown }).target
      : undefined
  let paths: string[] | undefined
  if (target !== undefined && target !== null) {
    const sourceIds = listProjectSources(currentProject.vaultPath).map((source) => source.id)
    const decision = decideGraphMark(target, sourceIds)
    if (!decision.ok) return { started: false, error: decision.error }
    paths = [decision.path]
  }
  return beginIngest(currentProject.vaultPath, { full, paths, rebuild })
})

/** Starts a tier-1 run; progress goes out through `index:ingest-state`. Shared
 *  by «Проиндексировать» and the project files' «Включить в индекс» (3K.4). */
async function beginIngest(
  // Captured at start: the run belongs to the project it began against, and a
  // project switch mid-run must not make its report land on somebody else's
  // indicator (the same rule the scan runner already follows).
  vaultPath: string,
  { full, paths, rebuild }: { full: boolean; paths?: string[]; rebuild: boolean }
): Promise<{ error?: string; started: boolean }> {
  const { IngestStoppedError, runIngest } = await import('./ingest-runner')
  // Задача T83, техдолг 2026-11-18: локальная модель могла упасть или остаться у
  // закрытого второго окна — индексация сначала поднимает её, а не падает на каждом
  // фрагменте. Ошибка запуска видна в окне «Индекс и память».
  await syncLocalEmbeddings().catch((error: unknown) =>
    console.error('aecpilot: local embeddings sync before ingest FAIL', error)
  )
  const abort = new AbortController()
  ingestAbort = abort

  publishIngestState({
    error: null,
    failure: null,
    files: [],
    interrupted: null,
    progress: null,
    running: true,
    stopping: false
  })

  // --8<-- [start:ingest_after_scan]
  // D-114. Индексация берёт только просканированные файлы, а подключение папки
  // скана не запускает — до следующего по расписанию (5 минут) «Проиндексировать»
  // в мастере отрабатывал вхолостую. Поэтому сначала свежий скан. Файлы на
  // машине ядра здесь не сканируются вовсе (3.13b) — там и скан не нужен.
  const scanned = filesAreRemote() ? Promise.resolve() : scanScheduler.scanFresh()

  void scanned
    .then(() =>
      runIngest(
        vaultPath,
        (progress) => {
          if (currentProject?.vaultPath !== vaultPath) return
          publishIngestState({ files: applyIngestEvent(ingestState.files, progress), progress })
        },
        { extraEnv: buildExtraEnv(), full, paths, rebuild, signal: abort.signal }
      )
    )
    // --8<-- [end:ingest_after_scan]
    .then(({ report }) => {
      if (currentProject?.vaultPath !== vaultPath) {
        publishIngestState({ progress: null, running: false, stopping: false })
        return
      }
      publishIngestState({ lastReport: report, progress: null, running: false, stopping: false })
    })
    .catch((error: unknown) => {
      // Stopped on request and ended before its report: what it finished is
      // stored, and that is not an error to show.
      const stopped = error instanceof IngestStoppedError
      publishIngestState({
        error: stopped ? null : error instanceof Error ? error.message : String(error),
        failure: stopped ? null : failureOf(error),
        interrupted: stopped ? error.interrupted : null,
        progress: null,
        running: false,
        stopping: false
      })
    })
    .finally(() => {
      if (ingestAbort === abort) ingestAbort = null
    })

  return { started: true }
}

// Task 3K.4 (SPEC UR45): the project's own files — a wiki page, a draft in
// `workspace/` — enter the index only where a person marked them, never on
// their own. The window names a vault entry; the path is checked here.
function projectFileRequest(
  payload: unknown
): { ok: true; path: string; rel: string } | { error: string; ok: false } {
  if (!currentProject) return { error: mainT('common.noProject'), ok: false }
  if (typeof payload !== 'object' || payload === null) {
    return { error: 'invalid payload', ok: false }
  }
  const decision = decideGraphMark({ ...payload, sourceId: PROJECT_SOURCE_ID }, [])
  if (!decision.ok) return decision
  const rel = decision.path.slice(PROJECT_SOURCE_ID.length + 1)
  if (rel === '') return { error: mainT('index.pickProjectFileOrFolder'), ok: false }
  return { ok: true, path: decision.path, rel }
}

ipcMain.handle('index:project-list', () =>
  currentProject ? listProjectIndex(currentProject.vaultPath) : []
)

// «Включить в индекс» marks and indexes at once (owner, 2026-10-09): the same
// run «Проиндексировать» starts on a file of a source.
ipcMain.handle('index:project-include', async (_event, payload: unknown) => {
  const request = projectFileRequest(payload)
  if (!request.ok) return request
  if (ingestState.running) return { error: mainT('common.indexingAlreadyRunning'), ok: false }
  if (graphState.running) return { error: mainT('index.graphBuildingEnableAfter'), ok: false }
  const vaultPath = currentProject!.vaultPath
  try {
    const { runProjectInclude } = await import('./ingest-runner')
    const report = await runProjectInclude(vaultPath, request.rel)
    const run = await beginIngest(vaultPath, { full: false, paths: [request.path], rebuild: false })
    return { files: report.files, ok: true, started: run.started }
  } catch (error: unknown) {
    return { error: error instanceof Error ? error.message : String(error), ok: false }
  }
})

// «Убрать из индекса»: out of search and the graph, the mark goes; the file
// itself is not touched. Not during a run — both write the same index.
ipcMain.handle('index:project-exclude', async (_event, payload: unknown) => {
  const request = projectFileRequest(payload)
  if (!request.ok) return request
  if (ingestState.running) return { error: mainT('index.indexingRemoveAfter'), ok: false }
  if (graphState.running) return { error: mainT('index.graphBuildingRemoveAfter'), ok: false }
  try {
    const { runProjectExclude } = await import('./ingest-runner')
    const report = await runProjectExclude(currentProject!.vaultPath, request.rel, buildExtraEnv())
    return { files: report.files, ok: true }
  } catch (error: unknown) {
    return { error: error instanceof Error ? error.message : String(error), ok: false }
  }
})

// Задача 3L.5 (SPEC UR46): действия по документу для ЛЮБОГО файла — источника
// или проекта. Файл проекта идёт прежним путём отметки (3K), файл источника —
// списком `index_exclude` (3L.3). Решает чистый `index-actions-pure.ts`.
ipcMain.handle('index:excluded-list', () =>
  currentProject ? listIndexExclude(currentProject.vaultPath) : []
)

function indexTarget(payload: unknown): IndexTarget {
  if (!currentProject) return { error: mainT('common.noProject'), ok: false }
  return decideIndexTarget(
    payload,
    listProjectSources(currentProject.vaultPath).map((source) => source.id),
    { graph: graphState.running, ingest: ingestState.running }
  )
}

// «Убрать из индекса»: фрагменты, векторы, граф и строки описи уходят, файл на
// диске остаётся, и скан его больше не берёт.
ipcMain.handle('index:exclude', async (_event, payload: unknown) => {
  const target = indexTarget(payload)
  if (!target.ok) return target
  const vaultPath = currentProject!.vaultPath
  try {
    const { runIndexExclude, runProjectExclude } = await import('./ingest-runner')
    if (target.project) await runProjectExclude(vaultPath, target.rel, buildExtraEnv())
    else await runIndexExclude(vaultPath, target.place, buildExtraEnv())
    return { ok: true }
  } catch (error: unknown) {
    return { error: error instanceof Error ? error.message : String(error), ok: false }
  }
})

// «Индексировать» — прогон на этот файл или папку. Убранный файл источника
// сначала возвращается в список скана; файл проекта сначала отмечается.
ipcMain.handle('index:include', async (_event, payload: unknown) => {
  const target = indexTarget(payload)
  if (!target.ok) return target
  const vaultPath = currentProject!.vaultPath
  try {
    const { runIndexInclude, runProjectInclude } = await import('./ingest-runner')
    if (target.project) {
      await runProjectInclude(vaultPath, target.rel)
    } else {
      const plan = includePlan(target.place, listIndexExclude(vaultPath))
      if (!plan.ok) return plan
      if (plan.include) await runIndexInclude(vaultPath, target.place)
    }
    const run = await beginIngest(vaultPath, { full: false, paths: [target.place], rebuild: false })
    return { ok: true, started: run.started }
  } catch (error: unknown) {
    return { error: error instanceof Error ? error.message : String(error), ok: false }
  }
})

ipcMain.handle('index:cancel', () => {
  if (!ingestState.running || !ingestAbort) return { stopping: false }
  publishIngestState({ stopping: true })
  ingestAbort.abort()
  return { stopping: true }
})

// Задача 5.15: отметка папки или файла в граф из проводника.
//
// ПОРЯДОК ЗДЕСЬ И ЕСТЬ ТРЕБОВАНИЕ UR24. Сначала `graph:preview` — вопрос,
// который ничего не пишет и не индексирует; человек видит число документов и
// оценку фрагментов; и только его согласие заводит `graph:add`. Отказ — это
// просто отсутствие второго вызова, а не откат первого: откат пришлось бы
// писать и можно было бы забыть.
//
// Уровень 2 платный, поэтому состояние у него своё, а не общее с индексацией:
// «идёт индексация» и «строится граф» — разные новости, и вторая про деньги.
//
// Удалённый режим отдельной дверью не закрывается: дерево источников в нём не
// рисуется вовсе (SourcesPanel показывает вместо него объяснение), так что
// меню, из которого это зовут, там недостижимо.
let graphState: GraphAddState = {
  error: null,
  failure: null,
  lastReport: null,
  path: null,
  progress: null,
  running: false
}

// Задача 3M.5: остановка идущего прогона графа.
let graphAbort: AbortController | null = null

function publishGraphState(next: Partial<GraphAddState>): void {
  graphState = { ...graphState, ...next }
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send('graph:add-state', graphState)
  }
}

/** Путь области графа собирает главный процесс, а не окно: он уезжает в
 *  project.json как выбор человека, и рендерер путей не строит. */
function markRequest(payload: unknown): ReturnType<typeof decideGraphMark> {
  if (!currentProject) return { error: mainT('common.noProject'), ok: false }
  const sourceIds = listProjectSources(currentProject.vaultPath).map((source) => source.id)
  return decideGraphMark(payload, sourceIds)
}

ipcMain.handle('graph:preview', async (_event, payload: unknown) => {
  const request = markRequest(payload)
  if (!request.ok) return { error: request.error, ok: false }

  try {
    const { runGraphPreview } = await import('./graph-runner')
    const vaultPath = currentProject!.vaultPath
    return { ok: true, preview: await runGraphPreview(vaultPath, request.path, request.kind) }
  } catch (error: unknown) {
    return { error: error instanceof Error ? error.message : String(error), ok: false }
  }
})

// Задача 3L.7 «Перестроить граф»: те же отметки, всё под ними извлекается
// заново (типы сущностей в промпте сменились). Порядок тот же, что у отметки:
// сначала цена, прогон — только по согласию.
ipcMain.handle('graph:rebuild-preview', async () => {
  if (!currentProject) return { error: mainT('common.noProject'), ok: false }
  try {
    const { runGraphPreview } = await import('./graph-runner')
    return { ok: true, preview: await runGraphPreview(currentProject.vaultPath, null, 'folder') }
  } catch (error: unknown) {
    return { error: error instanceof Error ? error.message : String(error), ok: false }
  }
})

ipcMain.handle('graph:add-state', () => graphState)

// Задача 3M.5 (решение владельца 2026-10-14): «Остановить построение» — сразу.
ipcMain.handle('graph:stop', () => {
  if (!graphState.running || !graphAbort) return { stopping: false }
  publishGraphState({ stopping: true })
  graphAbort.abort()
  return { stopping: true }
})

// Задача 3J.14: граф для вкладки «Граф». Путь документа собирает main, как и у
// отметки, — окно путей не строит. `{ view: 'documents' }` — карта документов (3L.9).
ipcMain.handle('graph:export', async (_event, payload: unknown) => {
  if (!currentProject) return { error: mainT('common.noProject'), ok: false }
  if ((payload as { view?: unknown } | null)?.view === 'documents') {
    try {
      const { runDocumentMapExport } = await import('./graph-runner')
      return { map: await runDocumentMapExport(currentProject.vaultPath), ok: true }
    } catch (error: unknown) {
      return { error: error instanceof Error ? error.message : String(error), ok: false }
    }
  }
  let document: null | string = null
  if (payload !== null && payload !== undefined) {
    const request = markRequest({ ...(payload as object), kind: 'file' })
    if (!request.ok) return { error: request.error, ok: false }
    document = request.path
  }
  try {
    const { runGraphExport } = await import('./graph-runner')
    return { graph: await runGraphExport(currentProject.vaultPath, document), ok: true }
  } catch (error: unknown) {
    return { error: error instanceof Error ? error.message : String(error), ok: false }
  }
})

ipcMain.handle('graph:add', async (_event, payload: unknown) => {
  const request = markRequest(payload)
  if (!request.ok) return { error: request.error, started: false }
  return startGraphRun(request.path, request.kind)
})

ipcMain.handle('graph:rebuild', async () => {
  if (!currentProject) return { error: mainT('common.noProject'), started: false }
  return startGraphRun(null, 'folder')
})

/** `path` null — перестройка всей отмеченной области (3L.7). */
async function startGraphRun(
  path: null | string,
  kind: GraphScopeKind
): Promise<{ error?: string; started: boolean }> {
  if (graphState.running) return { error: mainT('index.graphAlreadyBuilding'), started: false }
  // Один процесс на индекс: ingest и граф пишут одни и те же таблицы и один и
  // тот же векторный стор (находка D-49 — та же причина, только там граница
  // стоит внутри сервера, а здесь между нашими процессами).
  if (ingestState.running) {
    return { error: mainT('index.graphAfterIndexing'), started: false }
  }

  const vaultPath = currentProject!.vaultPath
  const { runGraphAdd } = await import('./graph-runner')

  publishGraphState({
    error: null,
    failure: null,
    path,
    progress: null,
    running: true,
    stopped: null,
    stopping: false
  })
  const abort = new AbortController()
  graphAbort = abort

  void runGraphAdd(
    vaultPath,
    path,
    kind,
    (progress) => {
      if (currentProject?.vaultPath !== vaultPath) return
      publishGraphState({ progress })
    },
    buildExtraEnv(),
    undefined,
    abort.signal
  )
    .then((report) => {
      if (currentProject?.vaultPath !== vaultPath) {
        publishGraphState({ path: null, progress: null, running: false })
        return
      }
      publishGraphState({ lastReport: report, path: null, progress: null, running: false })
    })
    .catch((error: unknown) => {
      const failure = failureOf(error)
      if (failure.code === 'stopped') {
        const last = graphState.progress
        // Итог прежнего прогона здесь — чужой: окна показали бы его как этот.
        publishGraphState({
          lastReport: null,
          path: null,
          progress: null,
          running: false,
          stopped: {
            done: last?.done ?? 0,
            interrupted: last?.stage === 'extracting' ? last.rel_path : null,
            total: last?.total ?? 0
          },
          stopping: false
        })
        return
      }
      publishGraphState({
        error: error instanceof Error ? error.message : String(error),
        failure,
        path: null,
        progress: null,
        running: false,
        stopping: false
      })
    })
    .finally(() => {
      if (graphAbort === abort) graphAbort = null
    })

  return { started: true }
}

// --- Список фактов памяти проекта (задачи 5.16, 3H.20, 3H.21) -------------
//
// С ЖИВЫМ ЯДРОМ — ЕГО КОМАНДОЙ, БЕЗ ОСТАНОВКИ. Встроенный qdrant держит папку
// хранилища исключительно, но наш плагин живёт в процессе ядра и держит один
// клиент Mem0 на папку: команда `/aec-memory-facts` читает и удаляет через него
// (замер `runtime/memory-list-probe.py`, docs/history/specs/agent-memory.md). Тот же путь, что
// `/goal` и `/learn`. Ядро на другой машине — та же команда, исполняется там, где
// его хранилище. Без ядра папку держать некому, и тот же код читает отдельный
// короткий процесс.
//
// До 3H.21 список стоял за остановкой агента (погасить → прочитать → поднять), и
// владелец не нашёл в окне того, что агент запомнил (D-190).

const MEMORY_FACTS_COMMAND = 'aec-memory-facts'

async function memoryFactsCall(args: string[]): Promise<MemoryFactsAnswer> {
  if (gateway) {
    const result = await gateway.request('command.dispatch', {
      name: MEMORY_FACTS_COMMAND,
      arg: args.join(' '),
      session_id: await ensureSession()
    })
    return readFactsAnswer(typeof result.output === 'string' ? result.output : '')
  }
  if (remoteTarget() !== undefined || connectionMode() === 'ssh' || process.env.AEC_GATEWAY_URL) {
    return {
      busy: false,
      error: mainT('memory.remoteCoreOffline'),
      ok: false
    }
  }

  const { HERMES_HOME_DIR } = await loadServeModule()
  const { HERMES_SRC_DIR, PYTHON_ARGS, PYTHON_BIN } = await loadHermesEnvModule()
  const { runMemoryFacts } = await import('./memory-facts-runner')
  return runMemoryFacts({
    args,
    extraEnv: buildExtraEnv(),
    hermesHome: HERMES_HOME_DIR,
    hermesSrc: HERMES_SRC_DIR,
    python: PYTHON_BIN,
    pythonArgs: PYTHON_ARGS
  })
}

ipcMain.handle('memory:facts-read', async () => {
  try {
    return await memoryFactsCall(['list'])
  } catch (error: unknown) {
    console.error('aecpilot: could not read the project memory facts', error)
    return {
      busy: false as const,
      error: mainT('memory.readProjectFailed'),
      ok: false as const
    }
  }
})

ipcMain.handle('memory:facts-delete', async (_event, id: unknown) => {
  // Идентификатор уходит в команду строкой через пробел — пробел или пустота в
  // нём означали бы удаление не того факта, а не «не нашлось».
  if (typeof id !== 'string' || !/^[\w-]+$/.test(id)) {
    return { error: mainT('memory.factNotNamed'), ok: false as const }
  }

  try {
    // Ответ на удаление разбирается тем же кодом, что список: важно ровно
    // `ok`/`error`, а список фактов в нём просто пуст.
    const answer = await memoryFactsCall(['delete', id])
    return answer.ok ? { ok: true as const } : { error: answer.error, ok: false as const }
  } catch (error: unknown) {
    console.error('aecpilot: could not delete a project memory fact', error)
    return { error: mainT('memory.deleteFactFailed'), ok: false as const }
  }
})

// A document is opened for reading by size, not by trust: a citation names a
// file the agent chose, and the viewer has to load it whole into the renderer.
// 200 MiB is the indexer's own ceiling (aec_rag.indexer.DEFAULT_MAX_SIZE) — a
// file above it was never indexed, so no citation can legitimately point at one.
const MAX_VIEWER_BYTES = 200 * 1024 * 1024

/** Куда на диске смотрит запрос просмотрщика. Вынесено в общее место на задаче
 *  4.3: путь приходит из текста, написанного агентом, и проверка «не вышли ли
 *  мы за корень» не должна существовать в двух экземплярах — разъехавшись, они
 *  разъедутся именно в ту сторону, в какую нельзя.
 *
 *  Находка D-44: резолверы здесь именно СОДЕРЖИМОГО. Просмотрщик дальше зовёт
 *  `readFile`, а тот идёт ПО симлинку — поэтому проверять цепочку родителей,
 *  как это делают операции над самой сущностью (переименовать, удалить), тут
 *  мало: симлинк-лист внутри проекта увёл бы чтение на любой файл машины. */
async function resolveViewerPath(
  vaultPath: string,
  rel: string,
  sourceId: unknown
): Promise<{ absPath: string; ok: true } | { error: string; ok: false }> {
  try {
    if (typeof sourceId === 'string' && sourceId.length > 0) {
      const source = listProjectSources(vaultPath).find((s) => s.id === sourceId)
      if (!source) return { ok: false, error: mainT('source.notConnected', sourceId) }
      return { absPath: await resolveSourceContentRel(source.root_path, rel), ok: true }
    }
    return { absPath: resolveVaultContentRel(vaultPath, rel), ok: true }
  } catch (error: unknown) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

// Task 2.14: reads a document for the viewer. `sourceId` names a connected
// source; without it the path is read from the vault. Resolution stays here —
// `rel` arrives from agent-authored citation text, which is exactly the input
// class the anti-traversal helpers exist for.
/** The path on the server of a document the viewer asks for (tasks 3.13b, T33): from the
 *  project or one of its sources on the server's machine. The core's own absolute path goes
 *  as before (3.13b); `..` from the agent's text does not. Used by both viewer reads. */
async function remoteViewerTarget(
  rel: string,
  sourceId: unknown
): Promise<{ ok: true; path: string } | { ok: false; error: string }> {
  if (!currentProject || isAbsolute(rel)) return { ok: true, path: rel }
  let sourceRoot: string | null = null
  if (typeof sourceId === 'string' && sourceId.length > 0) {
    const json = await remoteReadText(
      joinRemote(currentProject.vaultPath, '.aecpilot', 'project.json')
    )
    sourceRoot = json ? sourceRootFromProjectJson(json, currentProject.vaultPath, sourceId) : null
    if (!sourceRoot) return { ok: false, error: mainT('source.notConnected', sourceId) }
  }
  const remotePath = remoteDocumentPath(currentProject.vaultPath, rel, sourceRoot)
  return remotePath
    ? { ok: true, path: remotePath }
    : { ok: false, error: mainT('common.fileNotFound') }
}

ipcMain.handle('viewer:read-document', async (_event, payload: unknown) => {
  if (typeof payload !== 'object' || payload === null) {
    return { ok: false, error: 'invalid payload' }
  }
  const { rel, sourceId } = payload as Record<string, unknown>
  if (typeof rel !== 'string' || rel.length === 0) {
    return { ok: false, error: 'rel must be a non-empty string' }
  }

  // Задача 3.13b: ядро на другой машине — документ читается ТАМ. Цитата,
  // которая не открывается, ломает главный сценарий продукта, а открытая
  // «не та» — хуже: путь в цитате пришёл от ядра и относится к его машине.
  if (filesAreRemote()) {
    const target = await remoteViewerTarget(rel, sourceId)
    return target.ok ? readRemoteDocument(restTarget(), target.path) : target
  }

  if (!currentProject) return { ok: false, error: mainT('common.noProject') }

  const resolved = await resolveViewerPath(currentProject.vaultPath, rel, sourceId)
  if (!resolved.ok) return resolved
  const absPath = resolved.absPath

  try {
    const stat = await fs.promises.stat(absPath)
    if (stat.isDirectory()) return { ok: false, error: mainT('common.folderNotDocument') }
    if (stat.size > MAX_VIEWER_BYTES) {
      return { ok: false, error: mainT('common.fileTooLargeToView') }
    }
    const bytes = await fs.promises.readFile(absPath)
    return {
      ok: true,
      bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      name: basename(absPath),
      path: absPath,
      size: stat.size
    }
  } catch (error: unknown) {
    const code = (error as { code?: string }).code
    if (code === 'ENOENT') return { ok: false, error: mainT('common.fileNotFound') }
    if (code === 'EACCES' || code === 'EPERM')
      return { ok: false, error: mainT('common.fileNoAccess') }
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
})

// Задача 4.3: XLSX разбирается здесь, а не в окне — exceljs это Node.
ipcMain.handle('viewer:read-sheets', async (_event, payload: unknown) => {
  if (typeof payload !== 'object' || payload === null) {
    return { ok: false, error: 'invalid payload' }
  }
  const { rel, sourceId } = payload as Record<string, unknown>
  if (typeof rel !== 'string' || rel.length === 0) {
    return { ok: false, error: 'rel must be a non-empty string' }
  }

  // Книга приходит по сети целиком и разбирается здесь же, из байтов: файла на
  // этой машине нет, а класть его во временный только ради разбора значит
  // оставлять копию чужого документа у себя.
  if (filesAreRemote()) {
    // The same containment as `viewer:read-document` (stage 5 security review).
    const target = await remoteViewerTarget(rel, sourceId)
    if (!target.ok) return target
    const remote = await readRemoteDocument(restTarget(), target.path)
    if (!remote.ok || !remote.bytes) return { ok: false, error: remote.error }
    const { readSheetsFromBuffer } = await import('./sheet-read')
    return readSheetsFromBuffer(Buffer.from(remote.bytes))
  }

  if (!currentProject) return { ok: false, error: mainT('common.noProject') }

  const resolved = await resolveViewerPath(currentProject.vaultPath, rel, sourceId)
  if (!resolved.ok) return resolved

  try {
    const stat = await fs.promises.stat(resolved.absPath)
    if (stat.isDirectory()) return { ok: false, error: mainT('common.folderNotDocument') }
    if (stat.size > MAX_VIEWER_BYTES) {
      return { ok: false, error: mainT('common.fileTooLargeToView') }
    }
    // Загружается по первой книге: пакет тяжёлый, а сессия без единого XLSX
    // платить за него не должна.
    const { readSheets } = await import('./sheet-read')
    return await readSheets(resolved.absPath)
  } catch (error: unknown) {
    const code = (error as { code?: string }).code
    if (code === 'ENOENT') return { ok: false, error: mainT('common.fileNotFound') }
    if (code === 'EACCES' || code === 'EPERM')
      return { ok: false, error: mainT('common.fileNoAccess') }
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
})

// Task 1.6: the vault explorer tree + file/folder create/rename/delete.
// Every handler is a no-op/`ok:false` when no project is open — the sidebar
// shows an empty-state instead of calling these, but a stale renderer call
// (e.g. after the project was closed mid-flight) must never throw.
ipcMain.handle('vault:tree', () => {
  // Задача 3.13b: при ядре на другой машине это дерево описывало бы НАШ диск.
  // Объяснение показывает окно (VaultExplorer); здесь важно, что чужих файлов
  // оно не получит даже от рендерера, который не в курсе.
  if (filesAreRemote()) return []
  if (!currentProject) return []
  try {
    return buildVaultTree(currentProject.vaultPath)
  } catch (error: unknown) {
    console.error('aecpilot: could not build vault tree', error)
    return []
  }
})

ipcMain.handle('vault:create-file', (_event, payload: unknown) => {
  // Задача 3.13b: писать на диск ЭТОЙ машины, пока агент работает на другой,
  // значит править не те файлы. Отказ с причиной, а не тихая запись мимо.
  if (filesAreRemote()) return { ok: false, error: filesLiveOnCoreMachine() }
  if (!currentProject) return { ok: false, error: mainT('common.noProject') }
  if (typeof payload !== 'object' || payload === null) {
    return { ok: false, error: 'invalid payload' }
  }
  const { parentRel, name } = payload as Record<string, unknown>
  if (typeof name !== 'string') return { ok: false, error: 'name must be a string' }
  if (parentRel !== undefined && typeof parentRel !== 'string') {
    return { ok: false, error: 'invalid parentRel' }
  }
  try {
    createFileEntry(currentProject.vaultPath, parentRel as string | undefined, name)
    return { ok: true }
  } catch (error: unknown) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
})

ipcMain.handle('vault:create-dir', (_event, payload: unknown) => {
  // Задача 3.13b: писать на диск ЭТОЙ машины, пока агент работает на другой,
  // значит править не те файлы. Отказ с причиной, а не тихая запись мимо.
  if (filesAreRemote()) return { ok: false, error: filesLiveOnCoreMachine() }
  if (!currentProject) return { ok: false, error: mainT('common.noProject') }
  if (typeof payload !== 'object' || payload === null) {
    return { ok: false, error: 'invalid payload' }
  }
  const { parentRel, name } = payload as Record<string, unknown>
  if (typeof name !== 'string') return { ok: false, error: 'name must be a string' }
  if (parentRel !== undefined && typeof parentRel !== 'string') {
    return { ok: false, error: 'invalid parentRel' }
  }
  try {
    createDirEntry(currentProject.vaultPath, parentRel as string | undefined, name)
    return { ok: true }
  } catch (error: unknown) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
})

// Задача 4.5: сохранение из MD-редактора.
ipcMain.handle('vault:write-file', (_event, payload: unknown) => {
  // Задача 3.13b: писать на диск ЭТОЙ машины, пока агент работает на другой,
  // значит править не те файлы. Отказ с причиной, а не тихая запись мимо.
  if (filesAreRemote()) return { ok: false, error: filesLiveOnCoreMachine() }
  if (!currentProject) return { ok: false, error: mainT('common.noProject') }
  if (typeof payload !== 'object' || payload === null) {
    return { ok: false, error: 'invalid payload' }
  }
  const { rel, text, vault } = payload as Record<string, unknown>
  if (typeof rel !== 'string' || rel.length === 0) {
    return { ok: false, error: 'rel must be a non-empty string' }
  }
  if (typeof text !== 'string') return { ok: false, error: 'text must be a string' }
  // Full review 2026-12-02 (M13): the text of one project never goes into a file of another
  // that was opened while its tab still had an unsaved edit.
  if (
    typeof vault === 'string' &&
    resolve(vault).toLowerCase() !== resolve(currentProject.vaultPath).toLowerCase()
  ) {
    return { ok: false, error: mainT('vault.projectChanged') }
  }

  try {
    writeVaultFile(currentProject.vaultPath, rel, text)
    return { ok: true }
  } catch (error: unknown) {
    const code = (error as { code?: string }).code
    if (code === 'ENOENT') return { ok: false, error: mainT('common.fileNotFound') }
    if (code === 'EACCES' || code === 'EPERM')
      return { ok: false, error: mainT('common.fileNoAccess') }
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
})

ipcMain.handle('vault:rename', (_event, payload: unknown) => {
  // Задача 3.13b: писать на диск ЭТОЙ машины, пока агент работает на другой,
  // значит править не те файлы. Отказ с причиной, а не тихая запись мимо.
  if (filesAreRemote()) return { ok: false, error: filesLiveOnCoreMachine() }
  if (!currentProject) return { ok: false, error: mainT('common.noProject') }
  if (typeof payload !== 'object' || payload === null) {
    return { ok: false, error: 'invalid payload' }
  }
  const { rel, newName } = payload as Record<string, unknown>
  if (typeof rel !== 'string' || typeof newName !== 'string') {
    return { ok: false, error: 'invalid payload' }
  }
  try {
    renameEntry(currentProject.vaultPath, rel, newName)
    return { ok: true }
  } catch (error: unknown) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
})

// Deletion is never permanent — the item goes to the OS recycle bin
// (shell.trashItem), and the renderer is expected to confirm with the user
// first. `resolveVaultEntryRel` rejects an escaping/empty/`.aecpilot` `rel`
// before shell.trashItem ever sees a path.
ipcMain.handle('vault:delete', async (_event, payload: unknown) => {
  // Задача 3.13b: писать на диск ЭТОЙ машины, пока агент работает на другой,
  // значит править не те файлы. Отказ с причиной, а не тихая запись мимо.
  if (filesAreRemote()) return { ok: false, error: filesLiveOnCoreMachine() }
  if (!currentProject) return { ok: false, error: mainT('common.noProject') }
  if (typeof payload !== 'object' || payload === null) {
    return { ok: false, error: 'invalid payload' }
  }
  const { rel } = payload as Record<string, unknown>
  if (typeof rel !== 'string') return { ok: false, error: 'rel must be a string' }
  let absPath: string
  try {
    absPath = resolveVaultEntryRel(currentProject.vaultPath, rel)
  } catch (error: unknown) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
  try {
    await shell.trashItem(absPath)
    return { ok: true }
  } catch (error: unknown) {
    return {
      ok: false,
      error: mainT('trash.failed', error instanceof Error ? error.message : String(error))
    }
  }
})

// "Показать в проводнике" (docs/history/specs/workspace-sources.md § API contracts, UI
// operations) — read-only, opens the OS file manager with the item
// highlighted.
ipcMain.handle('vault:show-in-explorer', (_event, payload: unknown) => {
  // Проводник открылся бы ЗДЕСЬ, а файл лежит там. Пустая папка вместо ответа —
  // это не «показали», это молчаливая неправда.
  if (filesAreRemote()) return { ok: false, error: filesLiveOnCoreMachine() }
  if (!currentProject) return { ok: false, error: mainT('common.noProject') }
  if (typeof payload !== 'object' || payload === null) {
    return { ok: false, error: 'invalid payload' }
  }
  const { rel } = payload as Record<string, unknown>
  if (typeof rel !== 'string') return { ok: false, error: 'rel must be a string' }
  let absPath: string
  try {
    absPath = resolveVaultEntryRel(currentProject.vaultPath, rel)
  } catch (error: unknown) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
  shell.showItemInFolder(absPath)
  return { ok: true }
})

// Task 1.5.7: resolves a vault entry to its absolute path, backing the
// context menu's "Копировать путь" for a vault node — mirrors
// `sources:get-entry-path`'s contract exactly (the renderer never builds the
// path itself).
ipcMain.handle('vault:get-entry-path', (_event, payload: unknown) => {
  // Путь этой машины для файла на той — та же неправда, только в виде строки.
  if (filesAreRemote()) return { ok: false, error: filesLiveOnCoreMachine() }
  if (!currentProject) return { ok: false, error: mainT('common.noProject') }
  if (typeof payload !== 'object' || payload === null) {
    return { ok: false, error: 'invalid payload' }
  }
  const { rel } = payload as Record<string, unknown>
  if (typeof rel !== 'string') return { ok: false, error: 'rel must be a string' }
  try {
    return { ok: true, path: resolveVaultEntryRel(currentProject.vaultPath, rel) }
  } catch (error: unknown) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
})

/** Task 3.7a. Electron grants every permission a page asks for while no handler
 * is installed, so until this ran the window could have taken geolocation, MIDI,
 * screen capture or window management without anyone deciding. The rules live in
 * `media-permission-pure.ts`; both callbacks are needed because most web APIs
 * check first and only then request. */
function installPermissionPolicy(): void {
  applyPermissionPolicy(session.defaultSession)
}

// Задача 3.13b: схема для звука и видео с машины ядра. Регистрируется ДО
// готовности приложения — позже `<video>` уже не примет её как источник потока.
registerMediaScheme()

// Задача T32: сервер на машине один. Второй запуск (ярлык поверх задачи при входе в
// систему) выходит сразу — второй шлюз упёрся бы в занятый порт.
//
// Full review 2026-12-02 (H3): the same lock in every role. The first window appears only
// after the core is up (up to 75 s), and a second launch in that time stopped the first
// one's gateway on the shared profile and took over its task-service port. The lock is per
// `userData`, so the AC11 server and client installed into two folders do not collide.
if (!app.requestSingleInstanceLock()) app.exit(0)

app
  .whenReady()
  .then(async () => {
    // Проигрывателю нужен источник с перемоткой, а не файл в памяти; токен при
    // этом остаётся здесь (SPEC C9). Разбор — `media-proxy.ts`.
    installMediaProtocol(session.defaultSession, restTarget)

    // Задача 3.29. Первым делом: всё, что записано раньше, в журнал не попадёт,
    // а самое интересное происходит как раз на старте.
    console.log(`aecpilot: app log at ${installAppLog(app.getPath('logs'))}`)

    // Задача 3.12: к какому ядру подключаться, решается ДО того, как что-то
    // запускается: в удалённом режиме свой процесс не поднимается вовсе.
    configureConnection({
      userDataDir: app.getPath('userData'),
      secure: safeStorage,
      envOverride: Boolean(process.env.AEC_GATEWAY_URL)
    })

    // Задача 3.8а: где лежит их конфиг и где мы храним доверие. Модуль шлюза
    // грузится тут же, откуда его берут все остальные — он знает их домашний
    // каталог, а мы этот путь не выдумываем.
    const coreHomeDir = (await loadServeModule()).HERMES_HOME_DIR
    configureProjectSkills({ homeDir: coreHomeDir, userDataDir: app.getPath('userData') })
    // D-173: конфиг должен быть до восстановления проекта ниже — его навыки и
    // MCP-серверы пишутся в этот файл, и правила старта ядра тоже.
    ensureConfigFile(coreHomeDir)

    installPermissionPolicy()

    // Задача 3G.20 (D-89): последний проект открывается сам, ДО подъёма ядра и
    // первого окна — регистрация его MCP-серверов ложится в конфиг раньше, чем
    // ядро его прочтёт, а гейт окна сразу получает проект. Открыть нельзя —
    // остаётся экран выбора, молча (`restore-project.ts`).
    try {
      const outcome = await restoreLastProject(loadRecents(), activateOpenedProject)
      console.log(`aecpilot: last project ${outcome}`)
    } catch (error: unknown) {
      console.error('aecpilot: could not restore the last project', error)
    }

    // Задача T83: выбрана локальная модель эмбеддингов — процесс поднимается сразу, не
    // дожидаясь ядра (ему нужен только движок). Не ждём: окно открывается без него.
    if (process.env.AEC_SMOKE !== '1') {
      void syncLocalEmbeddings().catch((error: unknown) =>
        console.error('aecpilot: local embeddings start FAIL', error)
      )
    }

    // Stage 5 security review: an unsaved backup (keys in clear text) that a crash left in
    // the profile goes at the next start; the core elsewhere keeps its own files.
    if (process.env.AEC_SMOKE !== '1' && remoteTarget() === undefined) {
      void loadServeModule()
        .then(({ HERMES_HOME_DIR }) => discardLeftoverBackups(HERMES_HOME_DIR, Date.now()))
        .then((removed) => {
          if (removed.length > 0)
            console.log(`aecpilot: removed ${removed.length} leftover backup(s)`)
        })
        .catch((error: unknown) => console.error('aecpilot: leftover backups FAIL', error))
    }

    // AEC_SMOKE: fast UI-only smoke test — skip the hermes backend entirely.
    if (process.env.AEC_SMOKE !== '1') {
      // AEC_GATEWAY_URL (task 0.16, Playwright e2e): point the gateway
      // client at a pre-started server (a mock gateway in tests) instead of
      // spawning `hermes serve`. serveHandle/stopServeFn stay undefined in
      // this mode — existing shutdown guards already tolerate that.
      const remote = remoteTarget()

      if (process.env.AEC_GATEWAY_URL) {
        console.warn('aecpilot: AEC_GATEWAY_URL override active — skipping hermes serve')
        // The mock answers the wire this installation's core would: canonical dials it like
        // the gateway — subprotocol and a fresh one-use ticket per attempt.
        const mockUrl = process.env.AEC_GATEWAY_URL
        await connectGateway(
          windowWire() === 'canonical' ? { dial: mockGatewayDial(mockUrl, randomUUID) } : mockUrl
        )
      } else if (connectionMode() === 'ssh') {
        // Задача 3.12: ядро поднимается на той машине. Отказ здесь не должен
        // мешать окну открыться — человек увидит его и сможет починить
        // настройку; окно, не открывшееся из-за недоступного сервера, чинить
        // нечем.
        console.log('aecpilot: connecting over ssh')
        const outcome = await connectViaSsh()
        if (!outcome.ok) console.warn('aecpilot: ssh connect FAIL', outcome.error)
      } else if (remote) {
        // Задача 3.12: ядро на другой машине — свой процесс не нужен.
        console.log('aecpilot: connecting to a remote gateway')
        await connectGateway(wsUrlFor(remote.baseUrl, remote.token))
      } else if (currentRole() === 'client') {
        // Задача T31: в установке «только приложение» ядра на диске нет — поднимать
        // нечего. Окно открывается и ведёт к настройке подключения к серверу.
        console.warn('aecpilot: client installation without a server connection — no local core')
      } else {
        try {
          const {
            startServe,
            waitHealthy,
            stopServe,
            ensureGateway,
            stopGateway,
            ticketRuntime,
            HERMES_HOME_DIR
          } = await loadServeModule()
          stopServeFn = stopServe

          // Task 0.15: apply any saved model/endpoint override to the profile's
          // config.yaml (plaintext — not a secret) and pass a decrypted API key
          // (if one is stored) into the child process env only — never written
          // to disk. This must happen before startServe spawns hermes.
          applyModelConfigOverride(HERMES_HOME_DIR, loadLlmSettings())
          applyVoice(HERMES_HOME_DIR)
          applyRunBudget(HERMES_HOME_DIR)
          applyLoopBudget(HERMES_HOME_DIR)
          applyCoreOptOuts(HERMES_HOME_DIR)
          applyWebBackend(HERMES_HOME_DIR)
          applyBrowserBackend(HERMES_HOME_DIR)
          applyApprovalsMode(HERMES_HOME_DIR)
          applyKanbanToolset(HERMES_HOME_DIR)
          applyVideoToolset(HERMES_HOME_DIR)
          applyDisabledToolsets(HERMES_HOME_DIR)
          // Task T99 (decision 0025): the agent's task tools. The server must listen
          // before the gateway starts — its port and token reach the core only in the
          // gateway's environment.
          await prepareWorkbenchAgentServer(HERMES_HOME_DIR, stopGateway)

          // Задача 5.3 (спека `agent-memory.md`, сценарий «Фильтр секретов»):
          // плагин-отказ на записи в память ставится ДО подъёма ядра. Замерено
          // по их же коду: `discover_plugins()` держит флаг `_discovered` и
          // повторно сканирует папку только с `force=True`, которого на пути
          // шлюза нет, — значит поставленный после старта фильтр молчал бы до
          // следующего запуска приложения. Здесь же, рядом с остальными
          // записями в профиль, он попадает в ту же самую подготовку.
          //
          // Отдельным try — и это НЕ «на всякий случай»: сорваться установка
          // может ровно одним способом, отсутствием исходника плагина рядом
          // (тот же вопрос упакованного приложения, что у loadServeModule), и
          // приложение, не открывшееся из-за этого, не защитит никого. Отказ
          // громко пишется в лог; тихой замены фильтра на его отсутствие тут
          // нет только благодаря этой строке.
          await armProfiles()

          if (currentRole() === 'full') {
            // Задача T53.2 (решение 0017): окно на едином шлюзе ядра, как у Hermes. Шлюз
            // сам ведёт расписания, поэтому наш планировщик (решение 0011) не нужен.
            try {
              await startLocalGateway({ ensureGateway, stopGateway, ticketRuntime }, () =>
                buildAgentEnv()
              )
              await connectGateway({ dial: gatewayDial })
            } catch (error: unknown) {
              // Первый запуск после установки бывает дольше срока `ensure` (60 с): шлюз
              // ещё поднимается. Окно открывается, а подключение догоняет в фоне.
              console.error('aecpilot: core gateway first start FAIL', error)
              void connectWhenGatewayReady()
            }
          } else {
            // Задача T53.4 (решение 0017): на сервере работает единый шлюз ядра — он ведёт
            // комнаты и расписания, — а рядом `serve` с постоянным токеном для клиентов.
            // `serve` сам пересылает шлюзу вызовы комнат (замер T50, шаг B). Не поднялся
            // шлюз — `serve` всё равно стартует: окно клиентов важнее, комнаты он подхватит.
            await startServerGateway({ ensureGateway, stopGateway, ticketRuntime })
            serveHandle = await startServeUnlessQuitting(startServe, stopServe)

            // startServe only spawns the process — the gateway WS endpoint isn't
            // accepting connections yet. Wait until it's healthy before connecting:
            // GatewayClient does not retry a failed *initial* connect (auto-reconnect
            // only engages after the first successful 'ready'), so connecting too
            // early leaves the app permanently disconnected.
            //
            // Four minutes rather than the 30 s this used to allow. The budget is
            // for the FIRST launch after an install, and 30 s turned out to be
            // thin: measured on this machine, a warm start is 2.1 s, a start with
            // the core's bytecode cache wiped is 8.5 s — and the one run that
            // actually blew the limit was the first launch after writing the
            // core's 217 MB to disk, which no measurement here reproduces (a
            // virus scanner reading a freshly written tree is the standing
            // suspect). Waiting costs nothing when the gateway is quick; giving
            // up early costs the user a window that never connects, with only a
            // console line to say why. Surfacing the wait in the UI belongs to
            // the migrated shell (task 1.8.15), not to a screen we are replacing.
            await waitHealthy(serveHandle, 240000)

            // SECURITY: serveHandle.wsUrl embeds the gateway auth token
            // (?token=…). It stays in the main process only — never send it over
            // IPC and never log this url or any error that could carry it. The
            // `gateway connect FAIL` log inside connectGateway is safe only
            // because GatewayClient errors do not include the url; keep that
            // invariant if you touch it.
            await connectGateway(serveHandle.wsUrl)
          }
        } catch (error: unknown) {
          // Backend failing to start must not take the window down — the chat
          // just won't be able to connect yet (see task 0.8).
          console.error('aecpilot: hermes serve start FAIL', error)
        }
      }
    }

    // Задача 3E.11: та же причина, что у «не засыпать» ниже — выключатель,
    // который надо щёлкать каждый запуск, это не настройка, а напоминание о
    // себе. Читается ДО первого окна, чтобы настройка была в силе с первого
    // нажатия, а не со второго.
    if (restoreDevtoolsBlocked()) console.log('aecpilot: F12 blocked')

    // Задача 3E.10: до первого окна — Chromium читает список языков сессии,
    // когда окно уже есть, и настройка после него не догоняет первый ввод.
    const spellcheck = configureSpellChecker()
    console.log(
      spellcheck.length > 0
        ? `aecpilot: spellcheck ${spellcheck.join(', ')}`
        : 'aecpilot: spellcheck left to the system'
    )

    // Задача 3E.5 (риск R22): надзор за встроенной страницей ставится ДО
    // первого окна. `web-contents-created` не отдаёт уже созданных, и гость,
    // родившийся раньше подписки, ушёл бы куда угодно без вопроса.
    installPreviewGuestGuard(previewGuestFileAllowed)
    // Задача T42.3: окно сообщает, какие его вкладки браузера ушли из виду.
    installPreviewGuestHidden()
    // Задача T42: проверка новой версии по нашему файлу версии — только уведомление.
    installUpdateCheck()
    installThirdPartyNotices()

    // Задача T27: язык интерфейса, сохранённый прошлым запуском, — ДО трея и
    // первых диалогов; рендерер подтвердит или поправит его своим сообщением.
    loadUiLanguage()

    // Задачи T31/T32: сервер живёт без окна — только значок в трее. Ядро и его
    // планировщик уже подняты выше; окна, быстрого ввода и ленты здесь нет.
    if (currentRole() === 'server') {
      serverTray = await createServerTray({
        getIcon: executableIcon,
        getToken: () => serveToken() ?? '',
        rotateToken: rotateServerTokenAndRestart,
        openKeys: openServerKeys,
        dictation,
        quit: () => app.quit()
      })
      // T59: на сервере специалиста заводит и клиент — запросом к ядру, мимо этого процесса;
      // его профилю граница голоса нужна без перезапуска сервера.
      setInterval(() => {
        void loadServeModule()
          .then(({ HERMES_HOME_DIR }) => applyVoice(HERMES_HOME_DIR))
          .catch(() => {})
      }, 30_000).unref()
      // Задача T35.2: ярлык AECPilot, запущенный поверх работающего сервера, открывает
      // его окно ключей — второй сервер всё равно не поднимется (замок выше), а значок
      // в трее Windows часто спрятан за стрелкой.
      app.on('second-instance', openServerKeys)
      serverTray.setState(serveHandle ? 'running' : 'failed')
      console.log(`aecpilot: server mode, gateway ${serveHandle ? 'up' : 'DOWN'}`)
      // Задачи T33/T34: проект сервера — рабочая папка его ядра.
      const followStep = (): void => void followServerProject().then(() => handleServerRequest())
      setInterval(followStep, SERVER_PROJECT_POLL_MS)
      followStep()
      return
    }

    // Задача 3G.23 (D-146): до первого окна — окно регистрируется в трее при
    // создании, и настройка с диска должна быть уже прочитана.
    minimizeToTray = createMinimizeToTray({
      preferencesPath: join(app.getPath('userData'), 'minimize-to-tray.json'),
      getIcon: executableIcon,
      restoreMainWindow: raiseMainWindow,
      log: (message) => console.warn(message)
    })
    void minimizeToTray.start()

    // H3: a second launch raises this window. Registered only now — before the first
    // window, raising would create it while the core is still starting.
    app.on('second-instance', () => raiseMainWindow())

    createWindow()
    console.log('aecpilot: window created')

    // Task 3.15. Registered after the window exists, because the shortcut's
    // whole job is to summon a capture box that submits into this app's
    // session. A chord another app already owns is reported, not retried —
    // silently losing a global hotkey is how a feature becomes a bug report.
    const quick = registerQuickEntry(
      { enabled: true },
      process.env.ELECTRON_RENDERER_URL ? { rendererUrl: process.env.ELECTRON_RENDERER_URL } : {}
    )
    console.log(
      quick.enabled
        ? `aecpilot: quick entry on ${quick.shortcut}`
        : `aecpilot: quick entry off (${quick.reason})`
    )

    // Task 3.18: an overnight run must survive a restart of the app, so the
    // blocker comes back from main's own copy of the preference.
    if (restoreKeepAwake()) console.log('aecpilot: keep-awake restored')

    // Задача 3.24: обе стороны должны знать, открыта ли лента, — иначе
    // переключатель в заголовке главного окна расходится с правдой, когда её
    // закрыли из неё самой.
    onHudChanged((state) => broadcastToWindows('hud:changed', state))

    // Task 3.28: the OS side of working in the background.
    installNotifications(raiseMainWindow)
    installPowerWatch({
      onBatteryChanged: (value) => broadcastToWindows('power:battery-changed', value),
      onResume: () => {
        broadcastToWindows('power:resume', undefined)
        void revalidateGatewayAfterResume()
        // Задача T42.1: только главное окно — у быстрого ввода и ленты нет места
        // для их уведомления (как у донора: `mainWindow`).
        noteResume(() => {
          if (!trayPrimary || trayPrimary.isDestroyed()) return false
          trayPrimary.webContents.send('keep-awake:offer')
          return true
        })
      },
      onSuspend: (idleSeconds) => noteSuspend(idleSeconds)
    })

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })
  .catch((error: unknown) => {
    console.error('aecpilot: startup FAIL', error)
    process.exitCode = 1
    app.quit()
  })

app.on('window-all-closed', () => {
  // Задача T35.2: сервер живёт в трее, и его окно ключей — не последнее окно
  // приложения, а форма. Закрыть её не значит остановить сервер.
  if (currentRole() === 'server') return
  if (process.platform !== 'darwin') app.quit()
})

let quitting = false

// Task 3.15: hand the chord back to the OS. Electron does this on exit anyway,
// but not on a quit that hangs on the backend shutdown below — and a shortcut
// still held by a closing app is a shortcut nobody else can take.
app.on('will-quit', () => {
  // Задача T83: локальная модель эмбеддингов не переживает приложение.
  localEmbeddings.stop()
  // Задача T90: несохранённая резервная копия (ключи открытым текстом) не остаётся в профиле.
  if (knownHermesHome) discardBackups(knownHermesHome, backupsThisRun)
  unregisterQuickEntry()
  releaseKeepAwake()
  // Задача 3.12: та же причина, но на чужой машине — ядро, оставшееся там
  // работать после закрытия окна, не остановит уже никто.
  void stopSshTunnel()
  stopHud()
  // Задача 3D.4: опрос роестра — такой же таймер, как планировщик выше, и
  // пережить закрытие он не должен.
  stopRosterSnapshotPolling()
  // Task T99: the agent's task server listens only while the program runs.
  void stopWorkbenchAgentServer()
})

/** Задача 3E.11. Диалог отдельно от правила: правило проверяется тестом
 * (`quit-guard-pure.ts`), модальное окно — нет. «Остаться» стоит по умолчанию и
 * на Escape: случайный Enter не должен убивать час работы агента. */
function confirmQuitDespiteWork(prompt: QuitPrompt): boolean {
  return (
    dialog.showMessageBoxSync({
      type: 'warning',
      buttons: [mainT('quit.buttonQuit'), mainT('quit.buttonStay')],
      defaultId: 1,
      cancelId: 1,
      message: prompt.message,
      detail: prompt.detail
    }) === 0
  )
}

app.on('before-quit', (event) => {
  // Задача 3E.11 (UR35). Спрашиваем ЗДЕСЬ и ДО остановки ядра: ниже по этому же
  // обработчику она уже начинается, и вопрос после неё был бы вопросом о
  // работе, которую мы только что убили.
  //
  // Только когда ядро НАШЕ (`serveHandle`): при удалённом ядре ход идёт на
  // чужой машине, наш выход его не прерывает, и терять нечего.
  if (!quitting && (serveHandle || localGatewayEndpoint())) {
    const prompt = quitPromptFor(mergeActiveWork(activeWorkByWindow.values()))
    if (prompt && !confirmQuitDespiteWork(prompt)) {
      event.preventDefault()
      // На Windows и Linux выход приходит ПОСЛЕ закрытия последнего окна
      // (`window-all-closed` выше), поэтому «остаться» без этой строки оставило
      // бы работающее приложение без единого окна. Окно открывается заново, а
      // не «не закрывается»: к моменту вопроса прежнее уже уничтожено.
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
      return
    }
  }

  // Задача 3G.23: выход принят — закрытие окна больше не прячет его в трей.
  minimizeToTray?.beginQuit()

  // Задача T53.2 (решение 0017): единый шлюз живёт вместе с окном — при выходе его
  // аккуратно останавливает `gateway stop` (ядро дожидается хода и закрывает базы), а не kill.
  // Задача T53.4: на сервере работают оба — шлюз и `serve` рядом с ним.
  if (quitting) return
  const handle = serveHandle
  const stopServeNow = stopServeFn
  const withGateway = localGatewayActive()
  // Ничего не запущено — выход идёт сам, но флаг ставится всё равно: перезапуск сервера
  // между остановкой и новым стартом (обзор T53.4) должен увидеть выход и не поднять ядро.
  quitting = true
  // M9: a restart in flight has the gateway stopped or half started; wait for it to settle
  // (it sees `quitting` and starts nothing), then stop whatever it left running.
  if (restartsPending > 0) {
    event.preventDefault()
    gateway?.close()
    void restartQueue
      .then(async () => {
        const leftServe = serveHandle
        serveHandle = undefined
        if (leftServe && stopServeFn) await stopServeFn(leftServe).catch(() => {})
        return stopLocalGateway()
      })
      .then((stopped) => {
        if (stopped) workbenchAgentStore.clear()
      })
      .catch((error: unknown) => console.error('aecpilot: gateway stop FAIL', error))
      .finally(() => app.quit())
    return
  }
  if (!withGateway && !(handle && stopServeNow)) return
  event.preventDefault()
  gateway?.close()
  serveHandle = undefined
  void Promise.all([
    withGateway
      ? stopLocalGateway()
          .then((stopped) => {
            // Task T99: no gateway knows the task server's token any more.
            if (stopped) workbenchAgentStore.clear()
          })
          .catch((error: unknown) => console.error('aecpilot: gateway stop FAIL', error))
      : undefined,
    handle && stopServeNow ? stopServeNow(handle).catch(() => {}) : undefined
  ]).finally(() => app.quit())
})
