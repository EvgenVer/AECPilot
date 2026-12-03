// Registers the `aec-rag` MCP server and our skill pack in the hermes profile
// (task 2.12).
//
// Two edits to config.yaml, both idempotent and both text-level (no YAML
// parser dependency), same as runtime/register-aec-sources.mjs:
//
//   1. `mcp_servers.aec-rag` — stdio server, `aec-rag serve --project <...>`,
//      so the agent gets rag_status / rag_query / rag_overview / rag_check_quote /
//      rag_graph_* for the open project. Registered tool names carry hermes's
//      `mcp_{server}_{tool}` prefix with hyphens sanitized, i.e.
//      `mcp_aec_rag_rag_query`.
//   2. `skills.external_dirs` — our repo's `skills/` directory, read by
//      `agent/skill_utils.get_external_skills_dirs`. Pointing at the repo
//      rather than copying files into the profile means a skill edit takes
//      effect on the next `skills.reload`, and the profile never holds a stale
//      fork of a skill that lives in git.
//
// Usage:
//   node runtime/register-aec-rag.mjs <projectJsonPath>

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RUNTIME_DIR, HERMES_HOME_DIR, mcpServerCommand } from "./hermes-env.mjs";
import { mergeMcpServerIntoConfigYaml } from "./register-aec-sources.mjs";

const REPO_ROOT = path.resolve(RUNTIME_DIR, "..");

// Development: the workspace's console script; installed: `python -m aec_rag` with
// our staged interpreter (hermes-env.mjs::mcpServerCommand, task T22).
const AEC_RAG_COMMAND = mcpServerCommand("aec-rag");
export const AEC_RAG_BIN = AEC_RAG_COMMAND.command;
export const AEC_RAG_ARGS = AEC_RAG_COMMAND.args;

// `AEC_SKILLS_DIR` — копия навыков для живых автотестов (задача T20.11): агент
// стенда не должен иметь доступа к файлам навыков в репозитории.
export const SKILLS_DIR = process.env.AEC_SKILLS_DIR || path.join(REPO_ROOT, "skills");
export const CONFIG_PATH = path.join(HERMES_HOME_DIR, "config.yaml");

const EXTERNAL_DIRS_SECTION_RE = /^skills:\s*(#.*)?$/;
const TOP_LEVEL_LINE_RE = /^\S/;

/**
 * Merges `skills.external_dirs: [<dir>]` into a hermes config.yaml text,
 * leaving every other key alone. Returns `{ text, changed }`. An existing
 * `external_dirs` list that already contains the directory is left untouched;
 * one that does not is replaced wholesale — the key is ours to manage, the
 * rest of `skills:` is not.
 */
/** The value of one `    - <scalar>` list line: double-quoted (JSON escapes),
 *  single-quoted (`''` is a quote) or plain. `null` when it is not a list item. */
function listItemValue(line) {
  const match = /^\s+-\s+(.*?)\s*$/.exec(line);
  if (!match) return null;
  const raw = match[1];
  if (raw.startsWith('"')) {
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  }
  if (raw.startsWith("'") && raw.endsWith("'") && raw.length >= 2) return raw.slice(1, -1).replace(/''/g, "'");
  return raw;
}

export function mergeSkillsDirIntoConfigYaml(yamlText, directory) {
  const entry = `    - ${JSON.stringify(directory)}`;
  const block = ["skills:", "  external_dirs:", entry];

  const hadTrailingNewline = yamlText.endsWith("\n");
  const lines = (hadTrailingNewline ? yamlText.slice(0, -1) : yamlText).split("\n");

  const sectionStart = lines.findIndex((line) => EXTERNAL_DIRS_SECTION_RE.test(line));
  if (sectionStart === -1) {
    const separator = yamlText === "" || hadTrailingNewline ? "" : "\n";
    return { text: `${yamlText}${separator}${block.join("\n")}\n`, changed: true };
  }

  let sectionEnd = lines.length;
  for (let i = sectionStart + 1; i < lines.length; i++) {
    if (TOP_LEVEL_LINE_RE.test(lines[i])) {
      sectionEnd = i;
      break;
    }
  }

  const sectionLines = lines.slice(sectionStart + 1, sectionEnd);
  const listStart = sectionLines.findIndex((line) => /^  external_dirs:\s*(#.*)?$/.test(line));

  if (listStart === -1) {
    const nextSection = [...sectionLines, "  external_dirs:", entry];
    return {
      text: [
        ...lines.slice(0, sectionStart + 1),
        ...nextSection,
        ...lines.slice(sectionEnd),
      ].join("\n") + "\n",
      changed: true,
    };
  }

  let listEnd = sectionLines.length;
  for (let i = listStart + 1; i < sectionLines.length; i++) {
    if (!/^\s{4,}-\s/.test(sectionLines[i])) {
      listEnd = i;
      break;
    }
  }

  const items = sectionLines.slice(listStart + 1, listEnd);
  // Compared as a YAML scalar, in every form it can take: our own output is the
  // JSON-quoted form (escaped backslashes), and the core rewrites config.yaml with
  // the plain or single-quoted form. Matching only one form appended the same
  // directory again on every open (task T50: four copies in runtime/e2e-profile).
  const already = items.some((line) => listItemValue(line) === directory);
  if (already) {
    return { text: yamlText, changed: false };
  }

  const nextSection = [
    ...sectionLines.slice(0, listStart + 1),
    ...items,
    entry,
    ...sectionLines.slice(listEnd),
  ];
  return {
    text: [
      ...lines.slice(0, sectionStart + 1),
      ...nextSection,
      ...lines.slice(sectionEnd),
    ].join("\n") + "\n",
    changed: true,
  };
}

/**
 * The server's env block (task 3G.3, D-154). `ragEnv` is the chosen provider as
 * the app resolved it — address, key variable NAME, models (`AEC_RAG_*`, see
 * `aec_rag/rag_index.py`); the key itself goes in as a `${env:…}` reference to
 * that variable. Without a provider only the home path is written, and the
 * server answers every call with «провайдер не задан».
 */
export function aecRagEnv(ragEnv, hermesHomeDir) {
  // Task T80: the extraction model may come from another provider with its own
  // key. The core strips an MCP server's environment to its env block, so that
  // key is referenced here too, or the server never sees it.
  const keyRefs = {};
  for (const keyEnv of [ragEnv.AEC_RAG_KEY_ENV, ragEnv.AEC_RAG_EXTRACTION_KEY_ENV]) {
    if (keyEnv) keyRefs[keyEnv] = `\${env:${keyEnv}}`;
  }
  return {
    ...ragEnv,
    ...keyRefs,
    AEC_HERMES_HOME: hermesHomeDir,
  };
}

/**
 * Registers `aec-rag` against `projectJsonPath` and points hermes at our skill
 * pack. Returns `{ projectJsonPath, command, configPath, changed }`; `changed`
 * is true if either edit changed anything, which is what tells the caller a
 * `reload.mcp` is worth doing.
 */
export function registerAecRag({ projectJsonPath, ragEnv = {} } = {}) {
  if (!fs.existsSync(AEC_RAG_BIN)) {
    throw new Error(`aec-rag binary not found at ${AEC_RAG_BIN} — run 'uv sync' first`);
  }
  if (!projectJsonPath) {
    throw new Error("registerAecRag needs a projectJsonPath");
  }

  const resolved = path.resolve(projectJsonPath);
  const existing = fs.existsSync(CONFIG_PATH) ? fs.readFileSync(CONFIG_PATH, "utf-8") : "";

  const server = mergeMcpServerIntoConfigYaml(existing, "aec-rag", {
    command: AEC_RAG_BIN,
    args: [...AEC_RAG_ARGS, "serve", "--project", resolved],
    // A reference, not a value. Hermes strips its own environment before
    // spawning an MCP child (`tools/mcp_tool._build_safe_env`), so without this
    // line the server has no provider key and every query fails; with the value
    // instead of the reference the key would sit in config.yaml in plain text,
    // which rule R2 forbids. `${env:VAR}` is resolved from the hermes process
    // environment, where our safeStorage put it at spawn time.
    // A path, not a secret, and it goes in as a literal because the same env
    // stripping hides HERMES_HOME too: without it `rag_check_quote` cannot find
    // the `grounded-citations` matcher it borrows (SPEC UR26, task 3.30).
    env: aecRagEnv(ragEnv, HERMES_HOME_DIR),
    enabled: true,
  });
  const skills = fs.existsSync(SKILLS_DIR)
    ? mergeSkillsDirIntoConfigYaml(server.text, SKILLS_DIR)
    : { text: server.text, changed: false };

  const changed = server.changed || skills.changed;
  if (changed) {
    fs.mkdirSync(HERMES_HOME_DIR, { recursive: true });
    fs.writeFileSync(CONFIG_PATH, skills.text, "utf-8");
  }

  return { projectJsonPath: resolved, command: AEC_RAG_BIN, configPath: CONFIG_PATH, changed };
}

const isMain =
  process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);

if (isMain) {
  const result = registerAecRag({ projectJsonPath: process.argv[2] });
  console.log(`== aec-rag registered in ${result.configPath} (changed=${result.changed})`);
  console.log(`== command: ${result.command}`);
  console.log(`== skills dir: ${SKILLS_DIR}`);
}
