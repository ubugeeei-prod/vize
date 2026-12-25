/**
 * Writes what the official tools of Vue do with every case of `spec`.
 *
 * Usage: node .x/commands/generate/vue-spec.ts [--check]
 *
 * The cases are written by hand in the `cases` of each part. This command writes the
 * results next to them as Pkl, and then has Pkl write the whole part as JSON.
 * `--check` fails instead of writing when a file is stale.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  isEntrypoint,
  printLine,
  repositoryRoot,
  runEntrypoint,
} from "../../support/command-runtime.ts";
import { compilerResults } from "../../support/vue-spec/compiler.ts";
import { filesBelow, pkl, sync } from "../../support/vue-spec/files.ts";
import { typeResults } from "../../support/vue-spec/types.ts";

/** The parts of the spec, and what writes the results of each. */
const PARTS = { compiler: compilerResults, types: typeResults };

function generatePart(root: string, part: keyof typeof PARTS, check: boolean): string[] {
  const spec = path.join(root, "spec", part);
  const topics = JSON.parse(pkl(root, ["-x", "topicsJson", path.join(spec, "Spec.pkl")]));
  const present = filesBelow(spec).filter((file) => file.startsWith("vue-"));
  const changed = sync(spec, PARTS[part](root, topics), present, check);

  const written = fs.mkdtempSync(path.join(os.tmpdir(), "vue-spec-"));
  try {
    pkl(root, ["-m", written, path.join(spec, "Spec.pkl")]);
    const json = new Map(
      filesBelow(written).map((file) => [file, fs.readFileSync(path.join(written, file), "utf8")]),
    );
    const target = path.join(spec, "json");
    changed.push(...sync(target, json, filesBelow(target), check).map((file) => `json/${file}`));
  } finally {
    fs.rmSync(written, { recursive: true, force: true });
  }
  return changed;
}

export function generateVueSpec(args: readonly string[] = process.argv.slice(2)): number {
  const check = args.includes("--check");
  if (args.some((arg) => arg !== "--check")) {
    printLine("Usage: node .x/commands/generate/vue-spec.ts [--check]");
    return 1;
  }
  const root = repositoryRoot(import.meta.url);
  let stale = false;
  for (const part of Object.keys(PARTS) as (keyof typeof PARTS)[]) {
    const changed = generatePart(root, part, check);
    stale ||= changed.length > 0;
    if (!check) printLine(`spec/${part}: ${changed.length} files changed`);
    for (const file of check ? changed : []) {
      printLine(`spec/${part}/${file} is stale; run node .x/commands/generate/vue-spec.ts`);
    }
  }
  return check && stale ? 1 : 0;
}

if (isEntrypoint(import.meta.url)) runEntrypoint(() => generateVueSpec());
