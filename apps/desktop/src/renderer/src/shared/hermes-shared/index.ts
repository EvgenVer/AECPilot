// Stand-in for the donor's `@hermes/shared` workspace package (aliased in
// electron.vite.config.ts, tsconfig.json and vitest.config.ts). It exists so
// vendored files keep their own import lines.
//
// Since v1.0.3 (task T123) it is their own `apps/shared/src/index.ts`, member for
// member and in their order, with every module path pointing into the donor zone
// (`donor/hermes-shared/*`) — EXCEPT their socket client, `json-rpc-gateway.ts`,
// which is deliberately NOT vendored: it opens a WebSocket from the renderer,
// which SPEC C9 forbids. Its members are answered at the end of this file:
//   - the client class and its option / state / request types → our IPC bridge
//     (`../gateway-bridge`), which plays its part over IPC;
//   - its pure constants and predicates → copied verbatim below (kind 3).
// `JsonRpcGatewayError` is theirs (`json-rpc-channel`); our bridge throws the
// same class, re-exported from there.
//
// Regenerate this head from their index when the pin moves; tsc names any member
// a newly vendored file needs.

export { hasAnsi, sanitizeAnsiForRender, stripAnsi } from '../../donor/hermes-shared/ansi'
export {
  backendScopeKey,
  backendScopePrefix,
  LOCAL_CONNECTION_ID,
  registryBackendScopeKey
} from '../../donor/hermes-shared/backend-scope'
export {
  BILLING_REFUSAL_POLICY,
  type BillingRecovery,
  type BillingRefusalPolicy,
  refusalPolicy
} from '../../donor/hermes-shared/billing-policy'
export type {
  BillingAutoReload,
  BillingCardInfo,
  BillingChargeResponse,
  BillingChargeStatusResponse,
  BillingErrorPayload,
  BillingMonthlyCap,
  BillingMutationResponse,
  BillingPaymentMethod,
  BillingRefusalCode,
  BillingStateResponse,
  ChargeFailureReason,
  KnownBillingRefusalCode,
  KnownChargeFailureReason,
  SubscriptionPreviewResponse,
  SubscriptionStateResponse,
  SubscriptionTierOption,
  SubscriptionUpgradeResponse,
  UsageBarData,
  UsageModelData
} from '../../donor/hermes-shared/billing-types'
export {
  groupCatalogPlugins,
  PLUGIN_CATEGORIES,
  PLUGIN_CATEGORY_ORDER,
  sortCatalogPlugins
} from '../../donor/hermes-shared/catalog-browse'
export {
  type FeaturedCandidate,
  featuredPicks,
  isOfficialSkillSource,
  OFFICIAL_SKILL_SOURCES,
  pickFeatured
} from '../../donor/hermes-shared/catalog-featured'
export {
  pluginCatalogInstallUrl,
  skillCatalogInstallIdentifier,
  skillCatalogInstallUrl
} from '../../donor/hermes-shared/catalog-install'
export {
  driveChargeSettlement,
  SETTLEMENT_MAX_RETRY_AFTER_MS,
  SETTLEMENT_POLL_CAP_MS,
  SETTLEMENT_POLL_INTERVAL_MS,
  type SettlementDeps,
  type SettlementOutcome
} from '../../donor/hermes-shared/charge-settlement'
export {
  type CloudSignInIpcFacts,
  cloudSignInIpcFacts,
  cloudSignInIpcSentinel,
  unwrapCloudSignInIpc
} from '../../donor/hermes-shared/cloud-signin-ipc'
export {
  contrastRatio,
  darken,
  ensureContrast,
  lighten,
  mix,
  parseColor,
  readableOn,
  relativeLuminance,
  type Rgb,
  toHex
} from '../../donor/hermes-shared/color'
export {
  createCronTriggerController,
  type CronTriggerController,
  type CronTriggerRunResult
} from '../../donor/hermes-shared/cron-trigger-controller'
export {
  clampDataUrlReadMaxMb,
  DATA_URL_READ_DEFAULT_MAX_MB,
  DATA_URL_READ_MAX_MAX_MB,
  DATA_URL_READ_MIN_MAX_MB
} from '../../donor/hermes-shared/data-url-read-max'
export {
  INSTALL_ORIGIN,
  PACKAGE_MARKER,
  PLUGIN_CATALOG_NAME_RE
} from '../../donor/hermes-shared/desktop-plugin-files'
export { type ExternalUrlTarget, externalUrlTarget } from '../../donor/hermes-shared/external-url'
export { fileUrlToNativePath, pathToFileUrl } from '../../donor/hermes-shared/file-url'
export { compactNumber } from '../../donor/hermes-shared/format'
export {
  type FuzzyMatch,
  fuzzyRank,
  fuzzyScore,
  fuzzyScoreMulti,
  type RankedItem
} from '../../donor/hermes-shared/fuzzy'
export * from '../../donor/hermes-shared/gateway-events'
export {
  type GatewayFailureKind,
  gatewayFailureKind,
  GatewayTransportError,
  requestTimedOutText
} from '../../donor/hermes-shared/gateway-failure'
export {
  decideLivenessForceClose,
  LIVENESS_PROBE_FAILURE_STREAK,
  LIVENESS_PROBE_TIMEOUT_MS,
  LIVENESS_REPROBE_DELAY_MS,
  type LivenessForceCloseDecision,
  type LivenessForceCloseInput,
  type LivenessForceCloseReason,
  probeGatewayLiveness
} from '../../donor/hermes-shared/gateway-liveness-policy'
export { HERMES_CLOUD_MANAGED, isHermesCloudUrl } from '../../donor/hermes-shared/hermes-cloud'
export {
  applyDocumentLocale,
  type EndonymLocale,
  isRecord,
  LOCALE_ENDONYMS,
  mergeTranslations,
  RTL_LOCALES,
  type TranslationOverride
} from '../../donor/hermes-shared/i18n'
export {
  DEFAULT_HEARTBEAT_DEADLINE_MS,
  DEFAULT_HEARTBEAT_INTERVAL_MS,
  type GatewayRequestId,
  isUndeliveredCorrectionRefusal,
  JSON_RPC_INTERNAL_ERROR,
  JSON_RPC_METHOD_NOT_FOUND,
  jsonRpcErrorFromFrame,
  type JsonRpcErrorPayload,
  jsonRpcErrorReason,
  type JsonRpcFrame,
  JsonRpcRequestChannel,
  type JsonRpcRequestChannelOptions,
  type JsonRpcTransport,
  type ServerRequestParams,
  wireFrameText
} from '../../donor/hermes-shared/json-rpc-channel'
export { modelSearchText } from '../../donor/hermes-shared/model-search-text'
export {
  formatUsageMultiplier,
  gaugeScope,
  gaugeTitle,
  isPlanFree,
  PAYMENT_PAUSE_REASON,
  planBlocks,
  planLimit,
  providerUsageBasis,
  sectionAt,
  splitRecommended,
  type UsageBasis,
  usageBasis,
  type UsageChip,
  usageChip,
  type UsageTone,
  usageTone
} from '../../donor/hermes-shared/plan-usage'
export { pluginSocketPathFor, pluginWsPath } from '../../donor/hermes-shared/plugin-ws-path'
export { PORTAL_SHELL_RELEASE_ENABLED } from '../../donor/hermes-shared/portal-shell-flag'
export {
  applyProviderAuthEvent,
  clearProviderAuthConnection,
  dismissProviderAuthBanner,
  EMPTY_PROVIDER_AUTH_HEALTH_STATE,
  hydrateProviderAuthState,
  isProviderAuthPayload,
  providerAuthBannerKey,
  providerAuthEntryKey,
  type ProviderAuthHealthEntry,
  type ProviderAuthHealthState,
  type ProviderAuthStatus,
  visibleStaleProviders
} from '../../donor/hermes-shared/provider-auth-health'
export {
  DEFAULT_REASONING_EFFORT,
  isReasoningEffort,
  REASONING_EFFORT_VALUES,
  REASONING_EFFORTS,
  type ReasoningEffort,
  type ReasoningEffortValue
} from '../../donor/hermes-shared/reasoning-effort'
export {
  isStableOpen,
  RECONNECT_STABLE_OPEN_MS,
  reconnectBackoffDelayMs,
  type ReconnectBackoffOptions
} from '../../donor/hermes-shared/reconnect-backoff'
export {
  isDefinitiveSessionMutationRejection,
  randomUuid
} from '../../donor/hermes-shared/session-http-mutations'
export { skillInvocationText } from '../../donor/hermes-shared/skill-scaffold'
export {
  type HermesSkin,
  SKIN_BRANDING_TOKENS,
  SKIN_COLOR_TOKENS,
  type SkinBranding,
  type SkinBrandingToken,
  type SkinColors,
  type SkinColorToken
} from '../../donor/hermes-shared/skin'
export {
  type AliasCommandDispatchResponse,
  type CommandDispatchResponse,
  type ExecCommandDispatchResponse,
  hyphenatedSlashName,
  looksLikeSlashCommand,
  lookupSlashName,
  parseCommandDispatch,
  type ParsedSlashCommand,
  parseSlashCommand,
  type PrefillCommandDispatchResponse,
  registeredSlashKey,
  type SendCommandDispatchResponse,
  type SkillCommandDispatchResponse,
  SLASH_COMMAND_RE
} from '../../donor/hermes-shared/slash'
export {
  THEME_PRESET_PALETTES,
  type ThemePresetColors,
  type ThemePresetName,
  type ThemePresetPalette
} from '../../donor/hermes-shared/theme-presets'
export {
  backgroundMaterialFor,
  clampIntensity,
  DEFAULT_GLASS_MATERIAL,
  DEFAULT_GLASS_SCOPE,
  GLASS_MATERIALS,
  GLASS_SCOPES,
  glassActive,
  type GlassMaterial,
  glassMaterialForPicker,
  glassMaterialsFor,
  type GlassScope,
  glassSupportedOn,
  glassSurfaceKeep,
  normalizeMaterial,
  normalizeMode,
  normalizeScope,
  normalizeState,
  TRANSLUCENCY_CURVE,
  TRANSLUCENCY_MAX,
  TRANSLUCENCY_MIN,
  TRANSLUCENCY_OPACITY_FLOOR,
  TRANSLUCENCY_STEP,
  type TranslucencyMode,
  type TranslucencyState,
  translucencySupportedOn,
  vibrancyFor,
  windowOpacityFor,
  WINDOWS_BACKGROUND_MATERIALS,
  WINDOWS_GLASS_MIN_BUILD,
  type WindowsBackgroundMaterial
} from '../../donor/hermes-shared/translucency'
export {
  type UpdateDebt,
  updateDebt,
  type UpdateDebtReceipt,
  type UpdateDebtStep
} from '../../donor/hermes-shared/update-debt'
export {
  mergeUsage,
  promptCacheLive,
  promptCacheNextChangeMs,
  promptCacheTimeLeft,
  usageFromTick,
  type UsageTickPayload
} from '../../donor/hermes-shared/usage-tick'
export * from '../../donor/hermes-shared/user-device'
export {
  BROWSER_NATIVE_DIAL,
  buildHermesWebSocketUrl,
  type GatewayAuthMode,
  GatewayReauthRequiredError,
  type GatewayWsConnection,
  type GatewayWsUrlResult,
  type HermesWebSocketUrlOptions,
  isGatewayReauthRequired,
  normalizeBasePath,
  resolveGatewayWsUrl,
  type ResolveGatewayWsUrlDeps,
  type WebSocketAuthParam
} from '../../donor/hermes-shared/websocket-url'

// --- Their `json-rpc-gateway.ts`, answered without its socket -----------------

export {
  GatewayBridge as JsonRpcGatewayClient,
  type DonorServerRequest as ServerRequest,
  type DonorServerRequestHandler as ServerRequestHandler,
  type DonorConnectionState as ConnectionState,
  type GatewayClientOptions
} from '../gateway-bridge'
export { JsonRpcGatewayError } from '../../donor/hermes-shared/json-rpc-channel'

// Kind 3: pure members of their `json-rpc-gateway.ts`, copied verbatim
// (commit d8778557d325ba4ad5c7da02ec9717c7e7b72e66, v1.1.2).

/** Standalone `hermes serve` relay could not reach the gateway for this home/profile. */
export const WS_CLOSE_GATEWAY_UNAVAILABLE = 4513
/** Standalone `hermes serve` relay lost its loopback socket to the gateway without a close frame. */
export const WS_CLOSE_GATEWAY_LOST = 4514

export interface SocketCloseInfo {
  code: number
  reason: string
}

/** True for close codes emitted by `SessionRelay` when the upstream gateway is unavailable or lost. */
export function isRelayGatewayCloseCode(code: number | null | undefined): boolean {
  return code === WS_CLOSE_GATEWAY_UNAVAILABLE || code === WS_CLOSE_GATEWAY_LOST
}

// `approval.respond` rides the SAME deadline the backend grants the user to
// answer (#60654); the SDK re-exports it to plugins.
export const APPROVAL_RESPOND_TIMEOUT_MS = 300_000

/** True for a `ws://` / `wss://` URL string — the only thing `JsonRpcGatewayClient.connect()` will dial. */
export function isGatewayWebSocketUrl(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false
  }

  try {
    const protocol = new URL(value).protocol

    return protocol === 'ws:' || protocol === 'wss:'
  } catch {
    return false
  }
}
