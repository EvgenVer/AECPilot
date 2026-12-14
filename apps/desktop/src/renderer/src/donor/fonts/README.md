# donor/fonts

Binary assets copied from `apps/desktop/src/fonts/` at `DONOR_SHA`
(`0d1146454c1f98757ec420f14ab480c29dc8367e`, `v1.0.3`, checked 2026-12-14). They carry no
provenance header for the obvious reason — this file is the header for all of
them. `donor/styles.css` and `donor/app/redesign/tokens/type.css` load them by
relative path, so they must keep these names.

- `JetBrainsMono-{Regular,Bold,Italic}.woff2` — JetBrains Mono, the terminal and
  code face.
- `MonaSans.ttf` — Mona Sans, the redesign's text face.
- `Oswald.ttf` — Oswald, the redesign's display face.
- `NotoSansThai.ttf` — Noto Sans Thai, the fallback for Thai script.

All four are **SIL OFL 1.1**, not the donor's MIT. Their license texts sit in
`apps/desktop/third-party-licenses/donor-fonts/` (copied from the donor's
`public/licenses/fonts/`) and are printed by `third-party-notices.cjs` in the
licenses screen.
