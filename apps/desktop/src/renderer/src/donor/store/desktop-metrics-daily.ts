/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/store/desktop-metrics-daily.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { JsonRpcGatewayError, type SharedMetricsDesktopDailyParams } from '@hermes/shared'

import type { SharedMetricsRequester } from './shared-metrics'

/** Old gateways reject `via=state` before executing the daily report. Preserve legacy metrics there. */
export async function sendDesktopDaily(
  request: SharedMetricsRequester,
  params: SharedMetricsDesktopDailyParams,
  canRetry: () => boolean
) {
  try {
    return await request<{ recorded?: boolean }>('shared_metrics.desktop_daily', { ...params })
  } catch (error) {
    if (
      !(error instanceof JsonRpcGatewayError) ||
      ![4000, -32602].includes(error.code ?? 0) ||
      !params.actions?.some(action => action.via === 'state')
    ) {
      throw error
    }

    if (!canRetry()) {
      return
    }

    return request<{ recorded?: boolean }>('shared_metrics.desktop_daily', {
      ...params,
      actions: params.actions.filter(action => !action.action.startsWith('ia.'))
    })
  }
}
