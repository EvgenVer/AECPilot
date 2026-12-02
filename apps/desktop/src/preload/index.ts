import { contextBridge, ipcRenderer, webFrame, webUtils } from 'electron'
import type { AecpilotApi } from '../shared/ipc'

const api: AecpilotApi = {
  showWelcome: process.env.AEC_SHOW_WELCOME === '1',
  getGatewayState: () => ipcRenderer.invoke('gateway:get-state'),
  getGatewayReady: () => ipcRenderer.invoke('gateway:get-ready'),
  // --8<-- [start:gateway_api]
  gatewayRpc: (method, params, timeoutMs) =>
    ipcRenderer.invoke('gateway:rpc', { method, params, timeoutMs }),
  gatewayRest: (path, options) =>
    ipcRenderer.invoke('gateway:rest', {
      path,
      method: options?.method,
      body: options?.body,
      timeoutMs: options?.timeoutMs
    }),
  // --8<-- [end:gateway_api]
  openExternalLink: (url) => ipcRenderer.invoke('shell:open-external', { url }),
  checkForUpdate: () => ipcRenderer.invoke('update:check'),
  openThirdPartyNotices: () => ipcRenderer.invoke('licenses:open-notices'),
  getZoom: () => ipcRenderer.invoke('zoom:get'),
  setZoomPercent: (percent) => ipcRenderer.invoke('zoom:set-percent', percent),
  onZoomChanged: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: Parameters<typeof cb>[0]): void =>
      cb(payload)
    ipcRenderer.on('zoom:changed', listener)
    return () => ipcRenderer.removeListener('zoom:changed', listener)
  },
  // Синхронно и без IPC: множитель спрашивают в момент отправки нажатия агента
  // (задача 3E.24), а не при отрисовке настроек.
  zoomFactor: () => webFrame.getZoomFactor(),
  openPreviewInBrowser: (url) => ipcRenderer.invoke('preview:open-external', url),
  watchPreviewFile: (url) => ipcRenderer.invoke('preview:watch', url),
  stopPreviewWatch: (id) => ipcRenderer.invoke('preview:stop-watch', id),
  writePreviewText: (path, content) => ipcRenderer.invoke('preview:write-text', { content, path }),
  readPreviewText: (path) => ipcRenderer.invoke('preview:read-text', path),
  readPreviewDir: (path) => ipcRenderer.invoke('preview:read-dir', path),
  capturePreview: (payload) => ipcRenderer.invoke('preview:capture', payload),
  beginPreviewGuestActivity: (webContentsId) =>
    ipcRenderer.invoke('preview-guest-activity:begin', webContentsId),
  endPreviewGuestActivity: (token) => ipcRenderer.invoke('preview-guest-activity:end', token),
  executePreviewGuestScript: (token, code) =>
    ipcRenderer.invoke('preview-guest-activity:script', token, code),
  readMemoryNotes: () => ipcRenderer.invoke('memory:read-notes'),
  writeMemoryNote: (target, content) =>
    ipcRenderer.invoke('memory:write-note', { content, target }),
  setMemoryAutowrite: (enabled) => ipcRenderer.invoke('memory:set-autowrite', enabled),
  readMemoryFacts: () => ipcRenderer.invoke('memory:facts-read'),
  deleteMemoryFact: (id) => ipcRenderer.invoke('memory:facts-delete', id),
  previewWatchCount: () => ipcRenderer.invoke('preview:watch-count'),
  onPreviewFileChanged: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: Parameters<typeof cb>[0]): void =>
      cb(payload)
    ipcRenderer.on('preview:file-changed', listener)
    return () => ipcRenderer.removeListener('preview:file-changed', listener)
  },
  resolvePreviewTarget: (target, baseDir) =>
    ipcRenderer.invoke('preview:resolve-target', { baseDir, target }),
  setKeepAwake: (on) => ipcRenderer.invoke('power:keep-awake', on),
  getAgentLanguage: () => ipcRenderer.invoke('agent-language:get'),
  setAgentLanguage: (language) => ipcRenderer.invoke('agent-language:set', language),
  setUiLanguage: (language) => ipcRenderer.invoke('ui-language:set', language),
  getConnection: () => ipcRenderer.invoke('connection:get'),
  saveConnection: (input) => ipcRenderer.invoke('connection:save', input),
  applyConnection: (input) => ipcRenderer.invoke('connection:apply', input),
  testConnection: (input) => ipcRenderer.invoke('connection:test', input),
  probeConnection: (remoteUrl) => ipcRenderer.invoke('connection:probe', remoteUrl),
  writeClipboardText: (text) => ipcRenderer.invoke('clipboard:write-text', text),
  sshHosts: () => ipcRenderer.invoke('connection:ssh-hosts'),
  sshResolveHost: (alias) => ipcRenderer.invoke('connection:ssh-resolve', alias),
  openHud: (request) => ipcRenderer.invoke('hud:open', request),
  closeHud: () => ipcRenderer.invoke('hud:close'),
  getHudState: () => ipcRenderer.invoke('hud:get-state'),
  setHudIgnoreMouse: (ignore) => ipcRenderer.send('hud:ignore-mouse', ignore),
  beginHudMove: () => ipcRenderer.send('hud:begin-move'),
  endHudMove: () => ipcRenderer.send('hud:end-move'),
  moveHudBy: (delta) => ipcRenderer.send('hud:move-by', delta),
  setHudBounds: (bounds) => ipcRenderer.send('hud:set-bounds', bounds),
  setHudVibrancy: (on) => ipcRenderer.invoke('hud:vibrancy', on),
  setHudSession: (sessionId) => ipcRenderer.send('hud:set-session', sessionId),
  onHudChanged: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, state: Parameters<typeof cb>[0]): void =>
      cb(state)
    ipcRenderer.on('hud:changed', listener)
    return () => ipcRenderer.removeListener('hud:changed', listener)
  },
  openAppWindow: () => ipcRenderer.invoke('window:open'),
  setWindowFullScreen: (on) => ipcRenderer.invoke('window:set-fullscreen', on),
  onWindowFullScreenLeft: (cb) => {
    const listener = (): void => cb()
    ipcRenderer.on('window:fullscreen-left', listener)
    return () => ipcRenderer.removeListener('window:fullscreen-left', listener)
  },
  claimAmbientCue: (key) => ipcRenderer.invoke('ambient:claim', key),
  contextMenuEdit: (command) => ipcRenderer.invoke('context-menu:edit', command),
  contextMenuCopyImage: () => ipcRenderer.invoke('context-menu:copy-image'),
  contextMenuSpellcheck: (action) => ipcRenderer.invoke('context-menu-spellcheck:apply', action),
  contextMenuGuestAddWord: (payload) =>
    ipcRenderer.invoke('context-menu-spellcheck:guest-add-word', payload),
  onContextMenuSpellcheck: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, facts: Parameters<typeof cb>[0]): void =>
      cb(facts)
    ipcRenderer.on('context-menu-spellcheck:facts', listener)
    return () => ipcRenderer.removeListener('context-menu-spellcheck:facts', listener)
  },
  setActiveWork: (payload) => ipcRenderer.send('active-work:set', payload),
  setDisableF12: (blocked) => ipcRenderer.send('devtools:disable-f12', blocked),
  setF12ShortcutActive: (active) => ipcRenderer.send('f12-shortcut:active', active === true),
  onF12Shortcut: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, input: Parameters<typeof cb>[0]): void =>
      cb(input)
    ipcRenderer.on('f12-shortcut', listener)
    return () => ipcRenderer.removeListener('f12-shortcut', listener)
  },
  minimizeToTray: {
    get: () => ipcRenderer.invoke('minimize-to-tray:get'),
    set: (on) => ipcRenderer.invoke('minimize-to-tray:set', on),
    onChanged: (cb) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        status: Parameters<typeof cb>[0]
      ): void => cb(status)
      ipcRenderer.on('minimize-to-tray:changed', listener)
      return () => ipcRenderer.removeListener('minimize-to-tray:changed', listener)
    }
  },
  getVersion: () => ipcRenderer.invoke('version:get'),
  openSessionWindow: (sessionId, watch) =>
    ipcRenderer.invoke('window:open-session', { sessionId, watch }),
  openBrowserWindow: (tabId) => ipcRenderer.invoke('window:open-browser', tabId),
  reachPreviewUrl: (url) => ipcRenderer.invoke('preview:reach', url),
  readWindowBelow: () => ipcRenderer.invoke('os-window:below'),
  onPreviewNav: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, command: Parameters<typeof cb>[0]): void =>
      cb(command)
    ipcRenderer.on('preview-nav', listener)
    return () => ipcRenderer.removeListener('preview-nav', listener)
  },
  onBrowserPopoutClosed: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, tabId: string): void => cb(tabId)
    ipcRenderer.on('browser-popout:closed', listener)
    return () => ipcRenderer.removeListener('browser-popout:closed', listener)
  },
  getProjectSkills: () => ipcRenderer.invoke('project-skills:get'),
  setProjectSkillsTrust: (trusted) => ipcRenderer.invoke('project-skills:trust', trusted),
  setNativeTheme: (mode) => ipcRenderer.send('theme:set-native', mode),
  revealLogs: () => ipcRenderer.invoke('log:reveal'),
  getRecentLogs: () => ipcRenderer.invoke('log:recent'),
  reportRendererError: (report) => ipcRenderer.send('log:renderer-error', report),
  showNotification: (payload) => ipcRenderer.invoke('notify:show', payload),
  onNotificationFocusSession: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, sessionId: string): void => cb(sessionId)
    ipcRenderer.on('notification:focus-session', listener)
    return () => ipcRenderer.removeListener('notification:focus-session', listener)
  },
  onNotificationAction: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: Parameters<typeof cb>[0]): void =>
      cb(payload)
    ipcRenderer.on('notification:action', listener)
    return () => ipcRenderer.removeListener('notification:action', listener)
  },
  // Задача 3D.9. Щелчок по уведомлению БЕЗ сессии — плагинному. Слушатель уже
  // лежал в зоне (`app/contrib/hooks/use-desktop-integrations.ts`) и работал;
  // не подключён был только этот канал, поэтому до переноса роестра путь был
  // мёртв без последствий, а после переноса стал бы молчаливым отказом.
  onNotificationActivate: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: Parameters<typeof cb>[0]): void =>
      cb(payload)
    ipcRenderer.on('notification-activate', listener)
    return () => ipcRenderer.removeListener('notification-activate', listener)
  },
  getOnBattery: () => ipcRenderer.invoke('power:on-battery'),
  onBatteryChanged: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, onBattery: boolean): void => cb(onBattery)
    ipcRenderer.on('power:battery-changed', listener)
    return () => ipcRenderer.removeListener('power:battery-changed', listener)
  },
  setPreviewGuestHidden: (webContentsId, hidden) =>
    ipcRenderer.send('preview-guest:hidden', { webContentsId, hidden: Boolean(hidden) }),
  // Task T74 (UR56): which vault files changed on disk — the tree and open
  // documents refresh themselves.
  onVaultChanged: (cb) => {
    const listener = (_event: unknown, paths: string[]): void => cb(paths)
    ipcRenderer.on('vault:changed', listener)
    return () => ipcRenderer.removeListener('vault:changed', listener)
  },
  // Task T98: the project's tasks through the main process's task service.
  tasksSnapshot: () => ipcRenderer.invoke('tasks:snapshot'),
  tasksCreate: (input) => ipcRenderer.invoke('tasks:create', input),
  tasksUpdate: (id, patch) => ipcRenderer.invoke('tasks:update', id, patch),
  tasksRemove: (id) => ipcRenderer.invoke('tasks:remove', id),
  tasksComment: (id, author, text) => ipcRenderer.invoke('tasks:comment', id, author, text),
  tasksSetPeople: (people) => ipcRenderer.invoke('tasks:set-people', people),
  tasksSetBoard: (board) => ipcRenderer.invoke('tasks:set-board', board),
  tasksPlan: (request) => ipcRenderer.invoke('tasks:plan', request),
  tasksPlanApply: (id) => ipcRenderer.invoke('tasks:plan-apply', id),
  tasksPlanDiscard: (id) => ipcRenderer.invoke('tasks:plan-discard', id),
  tasksMove: (id, start, due) => ipcRenderer.invoke('tasks:move', id, start, due),
  canvasList: () => ipcRenderer.invoke('canvas:list'),
  canvasCreate: (name) => ipcRenderer.invoke('canvas:create', name),
  canvasRead: (name) => ipcRenderer.invoke('canvas:read', name),
  canvasSave: (name, scene, files, base) =>
    ipcRenderer.invoke('canvas:save', name, scene, files, base),
  canvasStale: (scene) => ipcRenderer.invoke('canvas:stale', scene),
  canvasReadLinked: (source, rel) => ipcRenderer.invoke('canvas:read-linked', source, rel),
  canvasPickFile: (name) => ipcRenderer.invoke('canvas:pick-file', name),
  canvasLinksForTask: (taskId) => ipcRenderer.invoke('canvas:links-for-task', taskId),
  onCanvasHelperJob: (cb) => {
    const listener = (_event: unknown, token: string, job: unknown): void => cb(token, job)
    ipcRenderer.on('canvas-helper:job', listener)
    return () => ipcRenderer.removeListener('canvas-helper:job', listener)
  },
  canvasHelperReady: () => ipcRenderer.send('canvas-helper:ready'),
  canvasHelperDone: (token, result, error) =>
    ipcRenderer.send('canvas-helper:done', token, result, error),
  canvasSendSelection: (name, ids, ask) =>
    ipcRenderer.invoke('canvas:send-selection', name, ids, ask),
  tasksAgentRequests: () => ipcRenderer.invoke('tasks:agent-requests'),
  tasksAgentUndo: (request) => ipcRenderer.invoke('tasks:agent-undo', request),
  tasksCommentResolve: (id, author, at, resolved) =>
    ipcRenderer.invoke('tasks:comment-resolve', id, author, at, resolved),
  onCanvasFocus: (cb) => {
    const listener = (_event: unknown, focus: Parameters<typeof cb>[0]): void => cb(focus)
    ipcRenderer.on('canvas:focus', listener)
    return () => ipcRenderer.removeListener('canvas:focus', listener)
  },
  onCanvasChanged: (cb) => {
    const listener = (_event: unknown, change: Parameters<typeof cb>[0]): void => cb(change)
    ipcRenderer.on('canvas:changed', listener)
    return () => ipcRenderer.removeListener('canvas:changed', listener)
  },
  tasksAttach: (id) => ipcRenderer.invoke('tasks:attach', id),
  tasksOpenAttachment: (source, rel) => ipcRenderer.invoke('tasks:open-attachment', source, rel),
  tasksAttachFiles: (id, files) => ipcRenderer.invoke('tasks:attach-files', id, files),
  tasksAttachmentsMissing: (id) => ipcRenderer.invoke('tasks:attachments-missing', id),
  pathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file)
    } catch {
      return ''
    }
  },
  onTasksChanged: (cb) => {
    const listener = (_event: unknown, change: Parameters<typeof cb>[0]): void => cb(change)
    ipcRenderer.on('tasks:changed', listener)
    return () => ipcRenderer.removeListener('tasks:changed', listener)
  },
  // Task T100: the board, Gantt and canvas windows, and the main window's theme for them.
  workbenchOpenWindow: (request) => ipcRenderer.invoke('workbench:open-window', request),
  workbenchAvailable: () => ipcRenderer.invoke('workbench:available'),
  workbenchPublishTheme: (theme) => ipcRenderer.send('workbench:theme', theme),
  workbenchTheme: () => ipcRenderer.invoke('workbench:theme-get'),
  onWorkbenchTheme: (cb) => {
    const listener = (_event: unknown, theme: Parameters<typeof cb>[0]): void => cb(theme)
    ipcRenderer.on('workbench:theme', listener)
    return () => ipcRenderer.removeListener('workbench:theme', listener)
  },
  onExternalOpenFailed: (cb) => {
    const listener = (_event: unknown, payload: { url: string; message?: string }): void =>
      cb(payload)
    ipcRenderer.on('external-open:failed', listener)
    return () => ipcRenderer.removeListener('external-open:failed', listener)
  },
  onKeepAwakeOffer: (cb) => {
    const listener = (): void => cb()
    ipcRenderer.on('keep-awake:offer', listener)
    return () => ipcRenderer.removeListener('keep-awake:offer', listener)
  },
  onPowerResume: (cb) => {
    const listener = (): void => cb()
    ipcRenderer.on('power:resume', listener)
    return () => ipcRenderer.removeListener('power:resume', listener)
  },
  completeSlash: (text) => ipcRenderer.invoke('chat:complete-slash', text),
  completePath: (word) => ipcRenderer.invoke('chat:complete-path', word),
  selectPaths: (options) => ipcRenderer.invoke('dialog:select-paths', options),
  pickAttachments: () => ipcRenderer.invoke('attach:pick'),
  pasteAttachment: () => ipcRenderer.invoke('attach:paste'),
  detachAttachment: (path) => ipcRenderer.invoke('attach:detach', path),
  dispatchGoal: (action) => ipcRenderer.invoke('goal:dispatch', action),
  getModelOptions: (refresh) => ipcRenderer.invoke('model:options', refresh === true),
  setModelConfig: (key, value, confirmExpensive) =>
    ipcRenderer.invoke('model:set-config', { key, value, confirmExpensive }),
  listSessions: () => ipcRenderer.invoke('sessions:list'),
  newSession: () => ipcRenderer.invoke('sessions:new'),
  switchSession: (id) => ipcRenderer.invoke('sessions:switch', id),
  getLlmSettings: () => ipcRenderer.invoke('settings:get'),
  saveLlmSettings: (payload) => ipcRenderer.invoke('settings:save', payload),
  getApprovalsMode: () => ipcRenderer.invoke('approvals:get-mode'),
  setApprovalsMode: (mode) => ipcRenderer.invoke('approvals:set-mode', mode),
  saveAttachmentImage: (bytes, extension) =>
    ipcRenderer.invoke('attachments:save-image', { bytes, extension }),
  readAttachmentDataUrl: (path) => ipcRenderer.invoke('attachments:read-data-url', { path }),
  saveClipboardImage: () => ipcRenderer.invoke('attachments:save-clipboard'),
  savePastedText: (text) => ipcRenderer.invoke('attachments:save-paste', { text }),
  selectSavePath: (options) => ipcRenderer.invoke('dialog:select-save-path', options),
  saveImageOut: (source) => ipcRenderer.invoke('save:image', { source }),
  saveFileOut: (payload) => ipcRenderer.invoke('save:file', payload),
  saveBackupOut: (archive) => ipcRenderer.invoke('save:backup', archive),
  clearPreviewProfileJar: (profile) => ipcRenderer.invoke('preview:clear-profile-jar', profile),
  saveTextFileAs: (request) => ipcRenderer.invoke('save:text', request),
  preparedSubmissions: {
    read: () => ipcRenderer.invoke('prepared-submissions:read'),
    update: (key, entry) => ipcRenderer.invoke('prepared-submissions:update', key, entry),
    compareAndSet: (key, expected, entry) =>
      ipcRenderer.invoke('prepared-submissions:compare-and-set', key, expected, entry)
  },
  scheduleStreamWorkWake: (token, delayMs) =>
    ipcRenderer.send('stream-work:wake', { token, delayMs }),
  onStreamWorkWake: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, token: string): void => callback(token)
    ipcRenderer.on('stream-work:ready', listener)
    return () => ipcRenderer.removeListener('stream-work:ready', listener)
  },
  pickProjectDirectory: () => ipcRenderer.invoke('project:pick-directory'),
  createProject: (dirPath, name, confirmed) =>
    ipcRenderer.invoke('project:create', { dirPath, name, confirmed }),
  getCurrentProject: () => ipcRenderer.invoke('project:get-current'),
  listRecentProjects: () => ipcRenderer.invoke('project:list-recents'),
  openProject: (vaultPath) => ipcRenderer.invoke('project:open', { vaultPath }),
  listSources: () => ipcRenderer.invoke('sources:list'),
  addSource: (rootPath, confirmed) => ipcRenderer.invoke('sources:add', { rootPath, confirmed }),
  getSourceStatus: (sourceId) => ipcRenderer.invoke('sources:status', { sourceId }),
  removeSource: (sourceId) => ipcRenderer.invoke('sources:remove', { sourceId }),
  renameSource: (sourceId, label) => ipcRenderer.invoke('sources:rename', { sourceId, label }),
  getSourceTree: (sourceId) => ipcRenderer.invoke('sources:tree', { sourceId }),
  showSourceEntryInExplorer: (sourceId, rel) =>
    ipcRenderer.invoke('sources:show-in-explorer', { sourceId, rel }),
  getSourceEntryPath: (sourceId, rel) =>
    ipcRenderer.invoke('sources:get-entry-path', { sourceId, rel }),
  readDocument: (rel, sourceId) => ipcRenderer.invoke('viewer:read-document', { rel, sourceId }),
  readSheets: (rel, sourceId) => ipcRenderer.invoke('viewer:read-sheets', { rel, sourceId }),
  writeVaultFile: (rel, text, vault) =>
    ipcRenderer.invoke('vault:write-file', { rel, text, vault }),
  getIndexStatus: () => ipcRenderer.invoke('index:status'),
  getIndexInventory: () => ipcRenderer.invoke('index:inventory'),
  findDuplicates: () => ipcRenderer.invoke('index:duplicates'),
  exportGraph: (document) => ipcRenderer.invoke('graph:export', document ?? null),
  exportDocumentMap: () => ipcRenderer.invoke('graph:export', { view: 'documents' }),
  stopGraphRun: () => ipcRenderer.invoke('graph:stop'),
  checkQuotes: (answer) => ipcRenderer.invoke('quotes:check', answer),
  startIngest: (full, rebuild, target) =>
    ipcRenderer.invoke('index:ingest', { full, rebuild, target }),
  cancelIngest: () => ipcRenderer.invoke('index:cancel'),
  listProjectIndex: () => ipcRenderer.invoke('index:project-list'),
  includeInIndex: (target) => ipcRenderer.invoke('index:project-include', target),
  excludeFromIndex: (target) => ipcRenderer.invoke('index:project-exclude', target),
  listIndexExclude: () => ipcRenderer.invoke('index:excluded-list'),
  excludeDocument: (target) => ipcRenderer.invoke('index:exclude', target),
  indexDocument: (target) => ipcRenderer.invoke('index:include', target),
  getEmbeddingSwitch: () => ipcRenderer.invoke('index:embedding-switch'),
  getIngestState: () => ipcRenderer.invoke('index:ingest-state'),
  onIngestState: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, state: Parameters<typeof cb>[0]): void =>
      cb(state)
    ipcRenderer.on('index:ingest-state', listener)
    return () => ipcRenderer.removeListener('index:ingest-state', listener)
  },
  previewGraphAdd: (sourceId, rel, kind) =>
    ipcRenderer.invoke('graph:preview', { kind, rel, sourceId }),
  startGraphAdd: (sourceId, rel, kind) => ipcRenderer.invoke('graph:add', { kind, rel, sourceId }),
  previewGraphRebuild: () => ipcRenderer.invoke('graph:rebuild-preview'),
  startGraphRebuild: () => ipcRenderer.invoke('graph:rebuild'),
  getGraphAddState: () => ipcRenderer.invoke('graph:add-state'),
  getGraphAccess: () => ipcRenderer.invoke('graph:access'),
  getDataProviders: () => ipcRenderer.invoke('data-providers:get'),
  saveDataProviders: (choice, confirmed) =>
    ipcRenderer.invoke('data-providers:save', { choice, confirmed }),
  listDataModels: (choice, section) =>
    ipcRenderer.invoke('data-providers:models', { choice, section }),
  getLocalEmbeddings: () => ipcRenderer.invoke('local-embeddings:status'),
  setupLocalEmbeddings: (confirmed) => ipcRenderer.invoke('local-embeddings:setup', confirmed),
  searchLocalModels: (query) => ipcRenderer.invoke('local-embeddings:search', query),
  listLocalModelFiles: (repo) => ipcRenderer.invoke('local-embeddings:files', repo),
  downloadLocalModel: (repo, paths, confirmed) =>
    ipcRenderer.invoke('local-embeddings:download', { repo, paths, confirmed }),
  pickLocalModelFile: (confirmed) => ipcRenderer.invoke('local-embeddings:pick-file', confirmed),
  onLocalEmbeddings: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, state: Parameters<typeof cb>[0]): void =>
      cb(state)
    ipcRenderer.on('local-embeddings:changed', listener)
    return () => ipcRenderer.removeListener('local-embeddings:changed', listener)
  },
  getDictation: () => ipcRenderer.invoke('dictation:status'),
  setupDictation: () => ipcRenderer.invoke('dictation:setup'),
  removeDictation: () => ipcRenderer.invoke('dictation:remove'),
  onDictation: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, state: Parameters<typeof cb>[0]): void =>
      cb(state)
    ipcRenderer.on('dictation:changed', listener)
    return () => ipcRenderer.removeListener('dictation:changed', listener)
  },
  // UR49: the press is checked HERE, in the isolated world — the page's script cannot fake
  // `userActivation`, and the window's code never gets to say «a person asked».
  requestMicrophone: () =>
    navigator.userActivation.isActive
      ? ipcRenderer.invoke('dictation:request-microphone')
      : Promise.resolve(false),
  onGraphAddState: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, state: Parameters<typeof cb>[0]): void =>
      cb(state)
    ipcRenderer.on('graph:add-state', listener)
    return () => ipcRenderer.removeListener('graph:add-state', listener)
  },
  getVaultTree: () => ipcRenderer.invoke('vault:tree'),
  createVaultFile: (parentRel, name) =>
    ipcRenderer.invoke('vault:create-file', { parentRel, name }),
  createVaultDir: (parentRel, name) => ipcRenderer.invoke('vault:create-dir', { parentRel, name }),
  renameVaultEntry: (rel, newName) => ipcRenderer.invoke('vault:rename', { rel, newName }),
  deleteVaultEntry: (rel) => ipcRenderer.invoke('vault:delete', { rel }),
  showVaultEntryInExplorer: (rel) => ipcRenderer.invoke('vault:show-in-explorer', { rel }),
  getVaultEntryPath: (rel) => ipcRenderer.invoke('vault:get-entry-path', { rel }),
  getAgentConfig: (key) => ipcRenderer.invoke('agent-config:get', key),
  setAgentConfig: (key, value) => ipcRenderer.invoke('agent-config:set', { key, value }),
  getConfigSummary: () => ipcRenderer.invoke('config:show'),
  listToolsets: () => ipcRenderer.invoke('tools:list'),
  configureToolsets: (action, names) => ipcRenderer.invoke('tools:configure', { action, names }),
  listPlugins: () => ipcRenderer.invoke('plugins:list'),
  togglePlugin: (payload) => ipcRenderer.invoke('plugins:toggle', payload),
  killProcess: (payload) => ipcRenderer.invoke('processes:kill', payload),
  checkRuntime: () => ipcRenderer.invoke('setup:runtime-check'),
  listSkills: () => ipcRenderer.invoke('skills:list'),
  reloadSkills: () => ipcRenderer.invoke('skills:reload'),
  toggleSkill: (payload) => ipcRenderer.invoke('skills:toggle', payload),
  getLearningNode: (id) => ipcRenderer.invoke('learning:detail', id),
  editLearningNode: (payload) => ipcRenderer.invoke('learning:edit', payload),
  deleteLearningNode: (payload) => ipcRenderer.invoke('learning:delete', payload),
  getLearningGraph: () => ipcRenderer.invoke('learning:graph'),
  getCuratorStatus: () => ipcRenderer.invoke('curator:status'),
  dispatchLearn: (topic) => ipcRenderer.invoke('learn:dispatch', topic),
  getProjectSettings: () => ipcRenderer.invoke('project:get-settings'),
  updateProjectSettings: (patch) => ipcRenderer.invoke('project:update-settings', patch),
  listMcpServers: () => ipcRenderer.invoke('mcp:list'),
  setMcpServerEnabled: (payload) => ipcRenderer.invoke('mcp:set-enabled', payload),
  addMcpServer: (payload) => ipcRenderer.invoke('mcp:add', payload),
  removeMcpServer: (payload) => ipcRenderer.invoke('mcp:remove', payload),
  testMcpServer: (name) => ipcRenderer.invoke('mcp:test', { name }),
  reloadMcpServers: (confirm) => ipcRenderer.invoke('mcp:reload', { confirm }),
  listActiveSessions: () => ipcRenderer.invoke('sessions:list-active'),
  getSessionMessages: (storedId) => ipcRenderer.invoke('sessions:messages', storedId),
  statArtifact: (value) => ipcRenderer.invoke('artifacts:stat', value),
  revealArtifact: (value) => ipcRenderer.invoke('artifacts:reveal', value),
  revealPath: (value) => ipcRenderer.invoke('shell:reveal-path', value),
  locateDocument: (target, baseDir) => ipcRenderer.invoke('document:locate', { target, baseDir }),
  previewArtifact: (value) => ipcRenderer.invoke('artifacts:preview', value),
  getContextBreakdown: () => ipcRenderer.invoke('session:context-breakdown'),
  getCommandCatalog: () => ipcRenderer.invoke('commands:catalog'),
  dispatchCommand: (name, arg) => ipcRenderer.invoke('commands:dispatch', { name, arg }),
  setYolo: (enabled) => ipcRenderer.invoke('yolo:set', enabled),
  listProfiles: () => ipcRenderer.invoke('profiles:list'),
  createProfile: (name) => ipcRenderer.invoke('profiles:create', { name }),
  deleteProfile: (payload) => ipcRenderer.invoke('profiles:delete', payload),
  useProfile: (name) => ipcRenderer.invoke('profiles:use', { name }),
  getProviderKeys: (envVars) => ipcRenderer.invoke('keys:list', envVars),
  saveProviderKey: (payload) => ipcRenderer.invoke('keys:save', payload),
  listCheckpoints: () => ipcRenderer.invoke('rollback:list'),
  diffCheckpoint: (hash) => ipcRenderer.invoke('rollback:diff', { hash }),
  restoreCheckpoint: (payload) => ipcRenderer.invoke('rollback:restore', payload),
  getScanState: () => ipcRenderer.invoke('scan:get-state'),
  triggerScan: () => ipcRenderer.invoke('scan:trigger'),
  onScanState: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, scanning: boolean): void => cb(scanning)
    ipcRenderer.on('scan:state', listener)
    return () => ipcRenderer.removeListener('scan:state', listener)
  },
  onScanReport: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, report: Parameters<typeof cb>[0]): void =>
      cb(report)
    ipcRenderer.on('scan:report', listener)
    return () => ipcRenderer.removeListener('scan:report', listener)
  },
  onProjectOpened: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: Parameters<typeof cb>[0]): void =>
      cb(payload)
    ipcRenderer.on('project:opened', listener)
    return () => ipcRenderer.removeListener('project:opened', listener)
  },
  onChatEvent: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: Parameters<typeof cb>[0]): void =>
      cb(payload)
    ipcRenderer.on('chat:event', listener)
    return () => ipcRenderer.removeListener('chat:event', listener)
  },
  onGatewayState: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: Parameters<typeof cb>[0]): void =>
      cb(payload)
    ipcRenderer.on('gateway:state', listener)
    return () => ipcRenderer.removeListener('gateway:state', listener)
  },
  onGatewayServerRequest: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: Parameters<typeof cb>[0]): void =>
      cb(payload)
    ipcRenderer.on('gateway:server-request', listener)
    return () => ipcRenderer.removeListener('gateway:server-request', listener)
  },
  respondGatewayServerRequest: (id, answer) =>
    ipcRenderer.invoke('gateway:server-respond', { id, answer })
}

// Task T106, review T107: the hidden canvas helper reads untrusted Mermaid, so it gets
// only its three calls — not the person's rights over tasks, files and chats. The main
// process keeps it from navigating to another page (`canvas-helper.ts`).
const helperOnly = new URLSearchParams(window.location.search).get('win') === 'helper'

contextBridge.exposeInMainWorld(
  'aecpilot',
  helperOnly
    ? {
        onCanvasHelperJob: api.onCanvasHelperJob,
        canvasHelperReady: api.canvasHelperReady,
        canvasHelperDone: api.canvasHelperDone
      }
    : api
)
