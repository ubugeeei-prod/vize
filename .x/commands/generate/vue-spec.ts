/**
 * Writes what the official tools of Vue do with every case of `spec`.
 *
 * Usage: node .x/commands/generate/vue-spec.ts [--check] [part...]
 *
 * The cases are written by hand in the `cases` of each part. This command writes the
 * results next to them as Pkl, and then has Pkl write the whole part as JSON.
 * `--check` fails instead of writing when a file is stale.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  isEntrypoint,
  printLine,
  repositoryRoot,
  runEntrypoint,
} from "../../support/command-runtime.ts";
import { behaviorResults } from "../../support/vue-spec/behavior.ts";
import { compilerResults } from "../../support/vue-spec/compiler.ts";
import { filesBelow, pkl, sync } from "../../support/vue-spec/files.ts";
import { typeResults } from "../../support/vue-spec/types.ts";

/** The parts of the spec, and what writes the results of each. */
const PARTS = {
  compiler: compilerResults,
  types: typeResults,
  behavior: behaviorResults,
};

async function generatePart(
  root: string,
  part: keyof typeof PARTS,
  check: boolean,
): Promise<string[]> {
  const spec = path.join(root, "spec", part);
  const topics = JSON.parse(pkl(root, ["-x", "topicsJson", path.join(spec, "Spec.pkl")]));
  const present = filesBelow(spec).filter((file) => file.startsWith("vue-"));
  const changed = sync(spec, await PARTS[part](root, topics), present, check);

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

/** Runs one part in this process. */
async function runPart(root: string, part: keyof typeof PARTS, check: boolean): Promise<number> {
  const changed = await generatePart(root, part, check);
  if (!check) printLine(`spec/${part}: ${changed.length} files changed`);
  for (const file of check ? changed : []) {
    printLine(`spec/${part}/${file} is stale; run node .x/commands/generate/vue-spec.ts`);
  }
  return check && changed.length > 0 ? 1 : 0;
}

/** Runs one part in a process of its own, because one of them needs a global DOM. */
function spawnPart(part: string, flags: readonly string[]): Promise<number> {
  const child = spawn(process.execPath, [import.meta.filename, ...flags, part], {
    stdio: "inherit",
  });
  return new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => resolve(code ?? 1));
  });
}

export async function generateVueSpec(
  args: readonly string[] = process.argv.slice(2),
): Promise<number> {
  const flags = args.filter((arg) => arg === "--check");
  const known = Object.keys(PARTS) as (keyof typeof PARTS)[];
  const named = args.filter((arg) => arg !== "--check");
  if (named.some((arg) => !(arg in PARTS))) {
    printLine(`Usage: node .x/commands/generate/vue-spec.ts [--check] [${known.join("] [")}]`);
    return 1;
  }
  const parts = named.length > 0 ? known.filter((part) => named.includes(part)) : known;
  if (parts.length === 1) {
    return runPart(repositoryRoot(import.meta.url), parts[0]!, flags.length > 0);
  }
  return Math.max(...(await Promise.all(parts.map((part) => spawnPart(part, flags)))));
}

if (isEntrypoint(import.meta.url)) runEntrypoint(() => generateVueSpec());
