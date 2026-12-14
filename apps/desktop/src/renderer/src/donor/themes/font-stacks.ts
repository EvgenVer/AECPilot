/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/themes/font-stacks.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
// Color-emoji fonts to append to every stack as a last resort. None of the UI
// text/mono fonts carry emoji glyphs, so without this emoji render as tofu
// boxes on platforms whose default text font lacks them (e.g. Linux/#40364).
// Covers macOS, Windows, Linux, plus the `emoji` generic for anything else.
export const EMOJI_FALLBACK = '"Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol", "Noto Color Emoji", emoji'

// Neo-grotesque Thai fallbacks matching Mona Sans's proportions across Linux, macOS, and Windows (HADESK-266).
// Noto Sans Thai is bundled (styles.css @font-face, Thai code points only), so it is there on every host.
export const THAI_SANS_FALLBACK = '"Noto Sans Thai", "Sukhumvit Set", "Thonburi", "Leelawadee UI"'
