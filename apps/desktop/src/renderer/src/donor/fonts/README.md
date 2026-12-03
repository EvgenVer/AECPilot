# donor/fonts

Binary assets copied from `apps/desktop/src/fonts/` at `DONOR_SHA`; byte for byte
the same at `caafe5389ae585ef77387a962aee05b1bcf17029` (`v0.23.3`, checked 2026-12-03). They carry no
provenance header for the obvious reason — this file is the header for all of
them. `donor/styles.css` loads them by relative path, so they must keep these
names.

- `JetBrainsMono-{Regular,Bold,Italic}.woff2` — JetBrains Mono, **Apache-2.0**
  (JetBrains s.r.o.), bundled by the donor so the terminal's bold and italic
  share the regular face's metrics instead of squeezing against a system
  fallback. Not covered by the donor's own MIT — its license travels with the
  font and belongs in the licenses screen alongside it (task 6.x).

Their brand display face (`Collapse`, from `@nous-research/ui`) is deliberately
absent: see edit [4] in `donor/styles.css`.
