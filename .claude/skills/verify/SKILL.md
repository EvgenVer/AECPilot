---
name: verify
description: Check a change by really running AECPilot the way an engineer uses it. Use before committing a change to the product's code, and at the end of a stage.
---

# Verify a change in AECPilot

Go through the part that changed, not the whole product. Everything here is free; the
projects `acceptance-live` and `desktop`, the evals in `eval/` and the probes whose header
says «СТОИТ ДЕНЕГ» call a paid model and need the owner's consent first.

## The window or the main process

1. Build: `corepack pnpm build`.
2. Run the scenario that covers the change against the mock gateway, one file at a time:
   `corepack pnpm -C apps/desktop exec playwright test blocks-t102-gantt --project acceptance`.
   The files are in `apps/desktop/e2e/acceptance/blocks-*.spec.ts`. For start-up and the shell
   use `--project smoke`.
3. If no scenario covers the change, add a step to the nearest one: open the page, do what the
   engineer would do, and check what they see.

## An MCP server, the plugin or a skill

1. `uv run pytest -q mcp/<server>` or `uv run pytest -q plugins`.
2. When the change is visible to the agent, call the tool through its server, as the tests in
   `mcp/<server>/tests` do, on a small real document from the fixtures.

## The core and its settings

Run the free probe for that part, `runtime/*-probe.*`, on a temporary copy of
`runtime/e2e-profile` with `AEC_HERMES_HOME` pointing at the copy. Never write to
`runtime/dev-profile`: it is the owner's.

## Always

- Try something that must fail: a missing document, a value that is not in the sources, a
  path outside the project, a cancelled dialog. The product must say so and invent nothing.
- After a red Playwright run look at the first failure only: the tests after it run in an
  empty application.
- Leave no `electron.exe` and no `gateway run` process behind.
- Show the output or the screenshot in the evidence, not "it works".

If a step here is wrong, fix this file.
