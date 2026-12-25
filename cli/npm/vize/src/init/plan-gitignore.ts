import fs from "node:fs";
import path from "node:path";

import type { ProjectDetection } from "./detect.js";
import type { PlanDraft } from "./plan-types.js";

const IGNORE_ENTRY = ".vize/";

/**
 * Makes sure `.vize/` is git-ignored.
 *
 * Type-aware lint and `vize check` keep session state in the package's `.vize/`
 * directory. Committed, it churns every review; left untracked but not
 * ignored, it changes Turborepo's default input hash, so every cached Vize task
 * would miss after its own run.
 *
 * An existing rule anywhere from the package up to the repository root counts.
 * Otherwise the entry goes into the nearest existing `.gitignore` -- the
 * repository root's covers every package -- or a new one in the package.
 */
export function planGitignore(detection: ProjectDetection, draft: PlanDraft): void {
  const candidates = ignoreFileChain(detection);
  for (const filename of candidates) {
    const source = readIfExists(filename);
    if (
      source !== null &&
      ignoresVizeDirectory(source, path.dirname(filename) === detection.root)
    ) {
      return;
    }
  }
  const target = candidates.find((filename) => readIfExists(filename) !== null);
  const display = (filename: string): string =>
    path.relative(detection.root, filename).split(path.sep).join("/");
  if (target === undefined) {
    const filename = path.join(detection.root, ".gitignore");
    draft.files.push({ filename, source: `${IGNORE_ENTRY}\n` });
    draft.createdFiles.push(display(filename));
    return;
  }
  const source = readIfExists(target)!;
  const separator = source === "" || source.endsWith("\n") ? "" : "\n";
  draft.files.push({ filename: target, source: `${source}${separator}${IGNORE_ENTRY}\n` });
  draft.updatedFiles.push(display(target));
}

/** `.gitignore` paths from the package up to the repository root, nearest first. */
function ignoreFileChain(detection: ProjectDetection): readonly string[] {
  const top = detection.workspace.repositoryRoot;
  const chain = [path.join(detection.root, ".gitignore")];
  if (top === null || !isInside(detection.root, top)) {
    return chain;
  }
  let directory = detection.root;
  while (directory !== top) {
    directory = path.dirname(directory);
    chain.push(path.join(directory, ".gitignore"));
  }
  return chain;
}

/**
 * Whether a `.gitignore` already ignores the package's `.vize/`. An anchored
 * rule (`/.vize/`) only counts in the package's own file; unanchored rules match
 * at any depth.
 */
export function ignoresVizeDirectory(source: string, inPackage: boolean): boolean {
  return source.split(/\r?\n/u).some((raw) => {
    const line = raw.trim();
    const unanchored = /^(?:\*\*\/)?\.vize(?:\/(?:\*\*?)?)?$/u.test(line);
    return unanchored || (inPackage && /^\/\.vize(?:\/(?:\*\*?)?)?$/u.test(line));
  });
}

function isInside(child: string, parent: string): boolean {
  const relative = path.relative(parent, child);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function readIfExists(filename: string): string | null {
  try {
    return fs.readFileSync(filename, "utf8");
  } catch {
    return null;
  }
}
