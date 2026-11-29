import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const evidenceVariable = "VIZE_PATINA_FAILURE_EVIDENCE_DIR";
const schema = "vize.ui.patina-custody-activation";
const directoryName = "ui-patina-failure-inputs";
const markerName = "activation.json";
const markerLimit = 16 * 1024;

function context(env: NodeJS.ProcessEnv, repo?: string) {
  const { GITHUB_ACTIONS, GITHUB_SHA, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT, GITHUB_JOB, RUNNER_TEMP } =
    env;
  if (
    GITHUB_ACTIONS !== "true" ||
    !GITHUB_SHA ||
    !/^[a-f0-9]{40}$/iu.test(GITHUB_SHA) ||
    !GITHUB_RUN_ID ||
    !/^\d+$/u.test(GITHUB_RUN_ID) ||
    !GITHUB_RUN_ATTEMPT ||
    !/^\d+$/u.test(GITHUB_RUN_ATTEMPT) ||
    !GITHUB_JOB ||
    GITHUB_JOB.length > 256 ||
    !RUNNER_TEMP ||
    !path.isAbsolute(RUNNER_TEMP)
  )
    return;
  const repository = repo ?? fileURLToPath(new URL("../../../../", import.meta.url));
  return {
    directory: path.join(fs.realpathSync(RUNNER_TEMP), directoryName),
    requestedDirectory: path.resolve(RUNNER_TEMP, directoryName),
    identity: {
      schema,
      version: 1,
      sourceRevision: GITHUB_SHA,
      repositoryRoot: fs.realpathSync(repository),
      runId: GITHUB_RUN_ID,
      runAttempt: GITHUB_RUN_ATTEMPT,
      job: GITHUB_JOB,
    },
  };
}

/** Write only the opt-in marker in the directory the owning UI step just cleared. */
export function writeEvidenceActivation(env = process.env, repo?: string): boolean {
  if (!env[evidenceVariable]) return false;
  try {
    const selected = context(env, repo);
    if (!selected || path.resolve(env[evidenceVariable]!) !== selected.requestedDirectory)
      return false;
    // Existing or symlinked directories are not a freshly cleared invocation.
    fs.mkdirSync(selected.directory, { mode: 0o700 });
    fs.writeFileSync(
      path.join(selected.directory, markerName),
      JSON.stringify(selected.identity) + "\n",
      { encoding: "utf8", flag: "wx", mode: 0o600 },
    );
    return true;
  } catch {
    return false;
  }
}

function readMarker(directory: string): unknown {
  const owned = fs.lstatSync(directory);
  if (!owned.isDirectory() || owned.isSymbolicLink()) return;
  const filename = path.join(directory, markerName);
  const before = fs.lstatSync(filename);
  if (!before.isFile() || before.isSymbolicLink() || before.size > markerLimit) return;
  const fd = fs.openSync(filename, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  try {
    const opened = fs.fstatSync(fd);
    if (!opened.isFile() || opened.dev !== before.dev || opened.ino !== before.ino) return;
    const bytes = Buffer.alloc(markerLimit + 1);
    const size = fs.readSync(fd, bytes, 0, bytes.length, 0);
    if (size > markerLimit || fs.fstatSync(fd).size !== size) return;
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, size)));
  } finally {
    fs.closeSync(fd);
  }
}

/** Rehydrate only the private flag after the unchanged cached package-script boundary. */
export function restoreEvidenceActivation(env = process.env, repo?: string): boolean {
  // Preserve the original explicit opt-in, including caller-selected local output.
  if (env[evidenceVariable]) return false;
  try {
    const selected = context(env, repo);
    if (!selected) return false;
    const marker = readMarker(selected.directory);
    if (typeof marker !== "object" || marker === null || Array.isArray(marker)) return false;
    const entries = Object.entries(selected.identity);
    if (Object.keys(marker).length !== entries.length) return false;
    for (const [key, expected] of entries) {
      if (!Object.hasOwn(marker, key) || (marker as Record<string, unknown>)[key] !== expected)
        return false;
    }
    // The output path is derived from forwarded runner context, never the marker.
    env[evidenceVariable] = selected.directory;
    return true;
  } catch {
    return false;
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  writeEvidenceActivation();
}
