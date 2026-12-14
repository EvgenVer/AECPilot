/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/store/seen-group-rooms.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import { atom } from 'nanostores'

import type { GatewayGroupRoom } from '@/plugins/hermes-bots/canonical-group-registry'

/** The gateway group chats the redesign's sidebar has listed for the backend this window is on.
 *  Kept outside the section because the sidebar is a sheet below wide and unmounts each time it
 *  closes. Gateway-bound: a re-home wipes it (gateway-switch.ts). Not persisted. */
export const $seenGroupRooms = atom<GatewayGroupRoom[]>([])
