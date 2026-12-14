// Re-export stub (ours, outside the donor zone): a vendored file reaches their
// `apps/shared/src/user-device.ts` by a relative path our mirror cannot reproduce — see donor/README.md.
export * from '../../donor/hermes-shared/user-device'
