import fs from "node:fs";
import path from "node:path";

import type { ProjectDetection } from "./detect.js";
import {
  appendMembers,
  detectIndentUnit,
  memberObjectStart,
  parseJsonc,
  renderJsonValue,
  rootObjectStart,
} from "./jsonc.js";
import type { FeatureResult, PlanDraft } from "./plan-types.js";
import { turboTaskDefinitions, TURBO_ROOT_INPUTS_SINCE } from "./turbo-tasks.js";

const TURBO_SCHEMA = "https://turborepo.dev/schema.json";

/**
 * Plans the Turborepo task entries in the root `turbo.json`.
 *
 * Entries are only ever added: a task the config already defines keeps its
 * exact text, whatever it says, so a second run is a no-op and a hand-tuned
 * `vize:check` is never replaced. The edit is textual, which keeps comments and
 * formatting; a config the scanner cannot read is reported as blocked with the
 * snippet to paste.
 */
export function planTurbo(detection: ProjectDetection, draft: PlanDraft): FeatureResult {
  const definitions = desiredTasks(detection);
  const existing = detection.workspace.turboConfig;
  if (existing === null) {
    const directory = detection.workspace.workspaceRoot ?? detection.root;
    const filename = path.join(directory, "turbo.json");
    const document = { $schema: TURBO_SCHEMA, tasks: definitions };
    draft.files.push({ filename, source: `${renderJsonValue(document, "  ", 0)}\n` });
    draft.createdFiles.push(displayPath(detection, filename));
    return configured(`writes ${displayPath(detection, filename)} with the Vize tasks`);
  }

  const display = displayPath(detection, existing);
  const source = fs.readFileSync(existing, "utf8");
  const parsed = parseJsonc(source) as Record<string, unknown> | undefined;
  const snippet = renderTasksSnippet(definitions);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return blocked(`${display} is not a JSON object this tool can extend safely`, snippet);
  }
  if (!("tasks" in parsed) && "pipeline" in parsed) {
    return blocked(
      `${display} uses the Turborepo 1.x \`pipeline\` key; run \`npx @turbo/codemod migrate\` first`,
      snippet,
    );
  }
  const tasks = parsed.tasks ?? {};
  if (typeof tasks !== "object" || tasks === null || Array.isArray(tasks)) {
    return blocked(`\`tasks\` in ${display} is not an object`, snippet);
  }
  const missing = Object.keys(definitions).filter((name) => !(name in tasks));
  if (missing.length === 0) {
    return {
      id: "turbo",
      outcome: "unchanged",
      detail: `${display} already defines the Vize tasks`,
      snippet: null,
    };
  }

  const edited = insertTasks(source, missing, definitions);
  if (edited === null || !sameTasks(parseJsonc(edited), tasks, missing)) {
    return blocked(`${display} could not be edited without rewriting it`, snippet);
  }
  draft.files.push({ filename: existing, source: edited });
  draft.updatedFiles.push(display);
  return configured(`adds ${missing.join(", ")} to ${display}`);
}

/** Task names the root config still lacks; empty when nothing is missing. */
export function missingTurboTasks(detection: ProjectDetection): readonly string[] {
  const definitions = desiredTasks(detection);
  const config = detection.workspace.turboConfig;
  if (config === null) {
    return Object.keys(definitions);
  }
  let parsed: unknown;
  try {
    parsed = parseJsonc(fs.readFileSync(config, "utf8"));
  } catch {
    return Object.keys(definitions);
  }
  const tasks = (parsed as { tasks?: unknown } | undefined)?.tasks;
  if (typeof tasks !== "object" || tasks === null) {
    return Object.keys(definitions);
  }
  return Object.keys(definitions).filter((name) => !(name in tasks));
}

function desiredTasks(detection: ProjectDetection): Readonly<Record<string, unknown>> {
  const fmt = detection.scripts["vize:fmt"];
  return turboTaskDefinitions({
    fmtWrites: fmt !== undefined && /\s--write\b/u.test(fmt) && !/\s--check\b/u.test(fmt),
    rootInputs: supportsRootInputs(detection),
  });
}

/**
 * `$TURBO_ROOT$` arrived in Turborepo 2.5. A workspace that pins an older
 * `turbo` would reject the glob, so the root tsconfig input is left out there.
 */
function supportsRootInputs(detection: ProjectDetection): boolean {
  const directory = detection.workspace.workspaceRoot ?? detection.root;
  let manifest: Record<string, Record<string, unknown> | undefined>;
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(directory, "package.json"), "utf8"));
  } catch {
    return true;
  }
  const declared = manifest.devDependencies?.turbo ?? manifest.dependencies?.turbo;
  const version = typeof declared === "string" ? /(\d+)\.(\d+)/u.exec(declared) : null;
  if (version === null) {
    return true;
  }
  const [major, minor] = TURBO_ROOT_INPUTS_SINCE.split(".").map(Number);
  const declaredMajor = Number(version[1]);
  return declaredMajor > major! || (declaredMajor === major && Number(version[2]) >= minor!);
}

function insertTasks(
  source: string,
  missing: readonly string[],
  definitions: Readonly<Record<string, unknown>>,
): string | null {
  const root = rootObjectStart(source);
  if (root === -1) {
    return null;
  }
  const indent = detectIndentUnit(source);
  const tasks = memberObjectStart(source, root, "tasks");
  if (tasks === null) {
    return null;
  }
  if (tasks === -1) {
    const value = Object.fromEntries(missing.map((name) => [name, definitions[name]]));
    return appendMembers(
      source,
      root,
      [`"tasks": ${renderJsonValue(value, indent, 1)}`],
      indent,
      "",
    );
  }
  const members = missing.map(
    (name) => `${JSON.stringify(name)}: ${renderJsonValue(definitions[name], indent, 2)}`,
  );
  return appendMembers(source, tasks, members, indent.repeat(2), indent);
}

/** The edit must keep every existing task and add exactly the missing ones. */
function sameTasks(edited: unknown, before: object, missing: readonly string[]): boolean {
  const after = (edited as { tasks?: Record<string, unknown> } | undefined)?.tasks;
  if (after === undefined) {
    return false;
  }
  const expected = [...Object.keys(before), ...missing].sort();
  const actual = Object.keys(after).sort();
  return (
    JSON.stringify(expected) === JSON.stringify(actual) &&
    Object.entries(before).every(
      ([name, value]) => JSON.stringify(after[name]) === JSON.stringify(value),
    )
  );
}

function renderTasksSnippet(definitions: Readonly<Record<string, unknown>>): string {
  return `"tasks": ${renderJsonValue(definitions, "  ", 0)}`;
}

function displayPath(detection: ProjectDetection, filename: string): string {
  return path.relative(detection.root, filename).split(path.sep).join("/");
}

function configured(detail: string): FeatureResult {
  return { id: "turbo", outcome: "configured", detail, snippet: null };
}

function blocked(detail: string, snippet: string): FeatureResult {
  return { id: "turbo", outcome: "blocked", detail, snippet };
}
