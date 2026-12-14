// Installs a pinned hermes-agent into an isolated venv under runtime/, and
// prepares an isolated HERMES_HOME dev profile — both outside the repo's
// root uv workspace and outside any user-level Hermes install/profile.
//
// Usage: node runtime/setup.mjs [--no-payload]
// Idempotent: safe to re-run; re-installs the same pinned version in place.
//
// Since phase 3 (task T21.2) setup also stages the two runtimes the installer ships —
// the core payload built by their PM (`runtime/core`, payload/stage_core.py) and our
// Python 3.12 for the MCP servers (`runtime/mcp`, payload/stage-mcp.mjs) — so a working
// copy runs on exactly what an engineer gets (plugin switches and the agent's fallback
// browser need the PM payload, T21). The editable venv stays: it hosts the staging and
// the pin-raise tooling. `--no-payload` skips the staging (it takes minutes).
//
// Moving the pin to another Python version (0.21.5 on 3.12 → 0.22.2 on 3.14,
// task T20.3): move the old `.hermes-venv` aside first (`.hermes-venv-<version>`,
// gitignored) — `uv venv --allow-existing` keeps the old interpreter's files, and
// the moved copy is the rollback (rename it back and check `.hermes-src` out at
// the old commit; the editable install points at that directory).

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  DEV_HERMES_SRC_DIR as HERMES_SRC_DIR,
  DEV_VENV_DIR as VENV_DIR,
  HERMES_HOME_DIR,
  HERMES_REPO,
  HERMES_SHA,
  HERMES_VERSION,
  OFFICIAL_PLUGINS,
  OFFICIAL_PLUGINS_CHECKOUT_DIR,
  OFFICIAL_PLUGINS_REPO,
  OFFICIAL_PLUGINS_SHA,
  officialPluginDir,
  MEM0_PLUGIN_CHECKOUT_DIR,
  MEM0_PLUGIN_DIR,
  MEM0_PLUGIN_REPO,
  MEM0_PLUGIN_SHA,
  MEM0_PLUGIN_SUBDIR,
  MEM0_PLUGIN_VERSION,
  PYTHON_VERSION,
  RUNTIME_DIR,
} from "./hermes-env.mjs";

// The development paths on purpose (task T21.2): once a payload is staged, `VENV_DIR`,
// `HERMES_SRC_DIR` and `HERMES_BIN` of hermes-env name the payload — re-running setup
// must never create a venv or fetch git inside `runtime/core`.
const isWindowsHost = process.platform === "win32";
const HERMES_BIN = path.join(VENV_DIR, isWindowsHost ? "Scripts/hermes.exe" : "bin/hermes");
const DEV_PYTHON_BIN = path.join(VENV_DIR, isWindowsHost ? "Scripts/python.exe" : "bin/python");

function run(command, args, cwd) {
  console.log(`+ ${command} ${args.join(" ")}`);
  const result = spawnSync(command, args, { stdio: "inherit", cwd });
  if (result.error) {
    if (result.error.code === "ENOENT") {
      throw new Error(
        "'uv' not found in PATH — install uv (see docs/operations.md) and re-run",
      );
    }
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`${command} exited with code ${result.status}`);
  }
}

/** The core now comes from git (docs/plan-details.md, decision D1), so git is a build
 * prerequisite. uv shells out to it and reports the miss as a build-backend
 * failure buried in a wall of output; say it plainly first instead. */
function requireGit() {
  const probe = spawnSync("git", ["--version"], { stdio: "pipe" });
  if (probe.error?.code === "ENOENT" || probe.status !== 0) {
    throw new Error(
      "'git' not found in PATH — hermes-agent is installed from its git " +
        "repository (PyPI publication was discontinued upstream), so git is " +
        "required. Install git, reopen the shell, and re-run.",
    );
  }
}

/** HEAD of a source checkout, or null if there is no checkout yet. */
function headSha(dir = HERMES_SRC_DIR) {
  const result = spawnSync("git", ["rev-parse", "HEAD"], {
    cwd: dir,
    stdio: "pipe",
    encoding: "utf-8",
  });
  return result.status === 0 ? result.stdout.trim() : null;
}

/** Fetches exactly the pinned commit — depth 1, no tags, no branches. A moved
 * tag cannot reach us: the commit id is what is asked for and what is checked. */
function fetchCore() {
  fs.mkdirSync(HERMES_SRC_DIR, { recursive: true });
  if (!fs.existsSync(`${HERMES_SRC_DIR}/.git`)) {
    run("git", ["init", "--quiet"], HERMES_SRC_DIR);
    run("git", ["remote", "add", "origin", HERMES_REPO], HERMES_SRC_DIR);
  }
  // Their `website/i18n/zh-Hans/**` paths pass 260 characters; without this,
  // checkout on Windows fails file by file and leaves a half-populated tree.
  run("git", ["config", "core.longpaths", "true"], HERMES_SRC_DIR);

  if (headSha() === HERMES_SHA) {
    console.log(`   already at ${HERMES_SHA} — skipping fetch`);
    return;
  }
  run("git", ["fetch", "--depth", "1", "--no-tags", "origin", HERMES_SHA], HERMES_SRC_DIR);
  run("git", ["checkout", "--detach", "--force", HERMES_SHA], HERMES_SRC_DIR);

  const head = headSha();
  if (head !== HERMES_SHA) {
    throw new Error(`checkout landed on ${head}, expected ${HERMES_SHA}`);
  }
}

/** The Mem0 plugin at its pin: the same commit-not-tag rule as the core, plus a
 * sparse, blobless checkout — their repository is a monorepo and only one
 * subdirectory is the plugin. */
function fetchMem0Plugin() {
  const dir = MEM0_PLUGIN_CHECKOUT_DIR;
  fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(`${dir}/.git`)) {
    run("git", ["init", "--quiet"], dir);
    run("git", ["remote", "add", "origin", MEM0_PLUGIN_REPO], dir);
  }
  run("git", ["config", "core.longpaths", "true"], dir);
  run("git", ["sparse-checkout", "set", "--no-cone", `/${MEM0_PLUGIN_SUBDIR}/`], dir);

  if (headSha(dir) === MEM0_PLUGIN_SHA && fs.existsSync(`${MEM0_PLUGIN_DIR}/__init__.py`)) {
    console.log(`   already at ${MEM0_PLUGIN_SHA} — skipping fetch`);
    return;
  }
  run(
    "git",
    ["fetch", "--depth", "1", "--no-tags", "--filter=blob:none", "origin", MEM0_PLUGIN_SHA],
    dir,
  );
  run("git", ["checkout", "--detach", "--force", MEM0_PLUGIN_SHA], dir);

  const head = headSha(dir);
  if (head !== MEM0_PLUGIN_SHA) {
    throw new Error(`Mem0 plugin checkout landed on ${head}, expected ${MEM0_PLUGIN_SHA}`);
  }
  const manifest = fs.readFileSync(`${MEM0_PLUGIN_DIR}/pyproject.toml`, "utf-8");
  if (!manifest.includes(`version = "${MEM0_PLUGIN_VERSION}"`)) {
    throw new Error(`Mem0 plugin at ${MEM0_PLUGIN_SHA} is not version ${MEM0_PLUGIN_VERSION}`);
  }
}

/** The official plugins at their pin (tasks T54, T122): one sparse, blobless,
 * commit-not-tag checkout, like Mem0 — their repository holds many plugins and only the
 * ones we ship are populated. Each manifest must carry the version their catalog names. */
function fetchOfficialPlugins() {
  const dir = OFFICIAL_PLUGINS_CHECKOUT_DIR;
  fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(`${dir}/.git`)) {
    run("git", ["init", "--quiet"], dir);
    run("git", ["remote", "add", "origin", OFFICIAL_PLUGINS_REPO], dir);
  }
  run("git", ["config", "core.longpaths", "true"], dir);
  run("git", ["sparse-checkout", "set", "--no-cone", ...OFFICIAL_PLUGINS.map(({ id }) => `/${id}/`)], dir);

  const present = OFFICIAL_PLUGINS.every(({ id }) => fs.existsSync(path.join(officialPluginDir(id), "plugin.yaml")));
  if (headSha(dir) === OFFICIAL_PLUGINS_SHA && present) {
    console.log(`   already at ${OFFICIAL_PLUGINS_SHA} — skipping fetch`);
  } else {
    run(
      "git",
      ["fetch", "--depth", "1", "--no-tags", "--filter=blob:none", "origin", OFFICIAL_PLUGINS_SHA],
      dir,
    );
    run("git", ["checkout", "--detach", "--force", OFFICIAL_PLUGINS_SHA], dir);
  }

  const head = headSha(dir);
  if (head !== OFFICIAL_PLUGINS_SHA) {
    throw new Error(`official plugins checkout landed on ${head}, expected ${OFFICIAL_PLUGINS_SHA}`);
  }
  for (const { id, version } of OFFICIAL_PLUGINS) {
    const manifest = fs.readFileSync(path.join(officialPluginDir(id), "plugin.yaml"), "utf-8");
    if (!new RegExp(`^version:\\s*["']?${version.replaceAll(".", "\\.")}["']?\\s*$`, "m").test(manifest)) {
      throw new Error(`${id} at ${OFFICIAL_PLUGINS_SHA} is not version ${version}`);
    }
  }
}

/** Constraints = the exact versions the core's own `uv.lock` resolved at the pin
 * (task T20.1). Without them a plain `pip install -e` resolves the core's ranges
 * against today's index, and the venv runs versions upstream never tested
 * together. Generated from the pinned tree on every run, so it cannot drift
 * from the pin; gitignored. */
function writeConstraints() {
  run(
    "uv",
    [
      "export",
      "--frozen",
      "--extra",
      "mcp",
      // `ddgs` — бесключевой веб-поиск по умолчанию в нашем профиле. До 0.22 он
      // стоял в основных зависимостях ядра, с 0.22 — необязательный extra
      // (задача T20.9: `web-search-probe` показал «ddgs package is not installed»).
      "--extra",
      "ddgs",
      "--extra",
      "stt-whisper",
      "--no-dev",
      "--no-hashes",
      "--no-emit-project",
      "--output-file",
      path.join(RUNTIME_DIR, "uv-constraints.txt"),
    ],
    HERMES_SRC_DIR,
  );
}

/** Overrides = ours (`uv-overrides.txt`) plus the core's own `[tool.uv]
 * override-dependencies` at the pin (task T51). Since 0.23.0 the core holds versions that
 * way — `Pillow==13.0.0` over `browser-harness`'s exact `pillow==12.3.0`, `cryptography`,
 * `pynacl` — and `uv pip install` reads `[tool.uv]` of no project: without these lines
 * the resolution is impossible (measured, `runtime/contracts/measure-0.23.0.md`).
 * Generated from the pinned tree on every run, like the constraints; gitignored. The
 * file name stays relative to RUNTIME_DIR (uv splits `--override` at whitespace). */
const EFFECTIVE_OVERRIDES = "uv-overrides-effective.txt";

function writeOverrides() {
  const read = spawnSync(
    DEV_PYTHON_BIN,
    [
      "-I",
      "-c",
      "import sys, tomllib; d = tomllib.load(open(sys.argv[1], 'rb'));" +
        " print('\\n'.join(d.get('tool', {}).get('uv', {}).get('override-dependencies', [])))",
      path.join(HERMES_SRC_DIR, "pyproject.toml"),
    ],
    { encoding: "utf-8" },
  );
  if (read.status !== 0) {
    throw new Error(`reading the core's [tool.uv] overrides failed: ${(read.stderr ?? "").slice(-300)}`);
  }
  const core = read.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const ours = fs.readFileSync(path.join(RUNTIME_DIR, "uv-overrides.txt"), "utf-8");
  fs.writeFileSync(
    path.join(RUNTIME_DIR, EFFECTIVE_OVERRIDES),
    `${ours.trimEnd()}\n\n# The core's [tool.uv] override-dependencies at ${HERMES_SHA} (setup.mjs, writeOverrides).\n${core.join("\n")}\n`,
  );
  console.log(`  core overrides: ${core.length ? core.join(", ") : "none"}`);
}

const STAGE_PAYLOAD = !process.argv.includes("--no-payload");
const STEPS = STAGE_PAYLOAD ? 8 : 5;

console.log(`== 1/${STEPS}: creating isolated venv at ${VENV_DIR}`);
run("uv", [
  "venv",
  VENV_DIR,
  "--python",
  PYTHON_VERSION,
  "--allow-existing", // idempotent: keep re-running without clearing/erroring
]);

console.log(`== 2/${STEPS}: fetching hermes-agent source at ${HERMES_SHA.slice(0, 12)}`);
// Pinned to a commit id, never to the tag: the author dropped PyPI and Homebrew,
// and a tag can be moved after the fact. See hermes-env.mjs for how the commit
// was resolved from tag v2026.8.3.
requireGit();
fetchCore();

console.log(
  `== 3/${STEPS}: fetching Mem0 plugin ${MEM0_PLUGIN_VERSION} at ${MEM0_PLUGIN_SHA.slice(0, 12)}`,
);
fetchMem0Plugin();
console.log(
  `   + official plugins ${OFFICIAL_PLUGINS.map(({ id, version }) => `${id} ${version}`).join(", ")} at ${OFFICIAL_PLUGINS_SHA.slice(0, 12)}`,
);
fetchOfficialPlugins();
writeConstraints();
writeOverrides();

console.log(`== 4/${STEPS}: installing hermes-agent[mcp,ddgs,stt-whisper] ${HERMES_VERSION} (editable) + Mem0 plugin deps`);
// Editable is not a preference — upstream's build backend raises on any wheel or
// sdist build ("Hermes is distributed via the shell installer, Docker image, or
// Nix"; setup.py) and names `uv pip install -e .` as the developer path. So the
// venv keeps a link to HERMES_SRC_DIR instead of a copy, and that directory is
// part of the installation.
//
// The `mcp` extra pulls in hermes's pinned mcp==1.28.1 + starlette==1.3.1
// (patched for CVE-2026-48710) — required for hermes to act as an MCP *client*
// (connect to stdio/HTTP MCP servers like mcp/aec_sources) via
// tools/mcp_tool.py. Without it, tools.mcp_tool._MCP_AVAILABLE is False and no
// MCP server can ever connect, regardless of what's registered in config.yaml.
//
// `stt-whisper` is the core's local speech recognition (faster-whisper, task T59, UR49).
//
// Mem0 is the SECOND layer of agent memory (задача 5.1, решение владельца
// 2026-08-31 — вариант A, «го» на установку 2026-09-08). Its requirements go
// into the CORE venv, because the provider implements their ABC
// `agent/memory_provider.py` and runs inside the core. Since 0.22.0 they come
// from the plugin (`mem0-plugin-requirements.txt`), not from a core extra, and
// are resolved together with the core in the same command (task T20.3).
//
// `--constraint uv-constraints.txt`: the versions of the core's `uv.lock` at
// the pin (writeConstraints above).
//
// `--override`: the core's base dependency list is taken as-is with one
// exception, `pillow-heif` (0.21.3, task 3.B5е). Its Windows wheel bundles
// libx265 under GPLv2 and declares the wheel itself GPLv2 — excluded by SPEC
// N8/C3 (owner decision 2026-09-15). The core imports it inside a try/except
// (`tools/vision_tools_image_prep.py`, `agent/image_routing.py`): without it
// HEIC/HEIF photos are rejected with an actionable error, AVIF is decoded by
// Pillow itself. The override file carries a marker that is never true, which
// removes the requirement from the resolution instead of pinning it.
// The file is named relative to RUNTIME_DIR (and the command runs there):
// uv 0.12.1 splits the `--override` value at whitespace, so an absolute path
// under `D:\my program\…` is read as `D:\my` (measured, task 3.B5).
run(
  "uv",
  [
    "pip",
    "install",
    // The root pyproject's `exclude-dependencies` (our MCP servers) would otherwise drop
    // `tokenizers` and `huggingface-hub` here: uv reads it for every project under the
    // repository, and faster-whisper cannot start without them (task T59).
    "--no-config",
    "--python",
    VENV_DIR,
    "--override",
    EFFECTIVE_OVERRIDES,
    "--constraint",
    "uv-constraints.txt",
    "-r",
    "mem0-plugin-requirements.txt",
    "-e",
    `${HERMES_SRC_DIR}[mcp,ddgs,stt-whisper]`,
  ],
  RUNTIME_DIR,
);

console.log(`== 5/${STEPS}: preparing isolated HERMES_HOME at ${HERMES_HOME_DIR}`);
fs.mkdirSync(HERMES_HOME_DIR, { recursive: true });

if (STAGE_PAYLOAD) {
  console.log(`== 6/${STEPS}: staging the core payload (their PM) at runtime/core`);
  run(
    DEV_PYTHON_BIN,
    [path.join(RUNTIME_DIR, "payload", "stage_core.py"), "--out", path.join(RUNTIME_DIR, "core")],
    RUNTIME_DIR,
  );
  console.log(`== 7/${STEPS}: staging our Python for the MCP servers at runtime/mcp`);
  run(
    process.execPath,
    [path.join(RUNTIME_DIR, "payload", "stage-mcp.mjs"), "--out", path.join(RUNTIME_DIR, "mcp")],
    RUNTIME_DIR,
  );
  // Task T23: the hashes travel inside each payload; the versions are compared with the
  // tracked record and only reported — a pin raise changes them on purpose (`--write`).
  console.log(`== 8/${STEPS}: hashing the payloads, comparing versions with the record`);
  const hashes = path.join(RUNTIME_DIR, "payload", "payload-hashes.mjs");
  run(process.execPath, [hashes, "record"], RUNTIME_DIR);
  run(process.execPath, [hashes, "versions"], RUNTIME_DIR);
  // The copy now matches our sources: `pnpm dev` / `pnpm app` refresh it when they drift.
  run(process.execPath, [path.join(RUNTIME_DIR, "payload", "mcp-fresh.mjs"), "--stamp"], RUNTIME_DIR);
}

console.log("\nDone.");
console.log(`HERMES_BIN=${HERMES_BIN}`);
console.log(`HERMES_HOME=${HERMES_HOME_DIR}`);
console.log(`MEM0_PLUGIN_DIR=${MEM0_PLUGIN_DIR}`);
console.log(`OFFICIAL_PLUGINS_DIR=${OFFICIAL_PLUGINS_CHECKOUT_DIR}`);
