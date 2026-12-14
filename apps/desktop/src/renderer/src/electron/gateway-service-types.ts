// Re-export stub (ours, outside the donor zone): a vendored file reaches their
// `apps/desktop/electron/gateway-service-types.ts` by a relative path our mirror cannot reproduce — see donor/README.md.
export * from '../donor/hermes-electron/gateway-service-types'
