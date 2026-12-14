// Re-export stub (ours, outside the donor zone): a vendored file reaches their
// `apps/desktop/electron/presence.ts` by a relative path our mirror cannot reproduce — see donor/README.md.
export * from '../donor/hermes-electron/presence'
