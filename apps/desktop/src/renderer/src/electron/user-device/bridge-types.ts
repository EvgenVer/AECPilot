// Re-export stub (ours, outside the donor zone): a vendored file reaches their
// `apps/desktop/electron/user-device/bridge-types.ts` by a relative path our mirror cannot reproduce — see donor/README.md.
export * from '../../donor/hermes-electron/user-device/bridge-types'
