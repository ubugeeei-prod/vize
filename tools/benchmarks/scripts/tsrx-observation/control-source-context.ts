/** Frozen authored inputs and the finite legacy minimal-plant native context. */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { corpusInventory, writeJson } from "../pr-performance-observation-evidence.ts";
import { validateNativeCache } from "./native-checked-cache.ts";
import { object, packet, parseJson, fatalUtf8, type Workload } from "./native-context-protocol.ts";
import type { RawCacheSnapshot } from "./raw-cache-snapshot.ts";

export const MINIMAL_OPTIONS = {
  esModuleInterop: true,
  isolatedModules: true,
  lib: ["ESNext", "DOM"],
  module: "ESNext",
  moduleResolution: "bundler",
  noEmit: true,
  skipLibCheck: true,
  strict: true,
  target: "ESNext",
  types: [],
};
export function retainAuthoredInputs(project: string, evidence: string) {
  const inventory = corpusInventory(project);
  mkdirSync(evidence, { recursive: true });
  for (const entry of inventory.files) {
    const target = join(evidence, "files", entry.path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, readFileSync(join(project, entry.path)), { flag: "wx" });
  }
  // The published frozen hashes refer to the retained copies and the actual inputs.
  const retained = corpusInventory(join(evidence, "files"));
  assert.deepEqual(retained.files, inventory.files);
  writeJson(join(evidence, "inventory.json"), inventory);
  return inventory;
}
export function assertAuthoredUnchanged(
  before: ReturnType<typeof corpusInventory>,
  after: ReturnType<typeof corpusInventory>,
) {
  assert.deepEqual(after, before, "check control changed actual authored inputs/config");
}
export function validateMinimalContext(
  snapshot: RawCacheSnapshot,
  stdout: string,
  project: string,
  inventory: ReturnType<typeof corpusInventory>,
  evidence: string,
) {
  assert(snapshot.complete, "complete all-member raw custody required");
  const authored = object(parseJson(fatalUtf8(readFileSync(join(project, "tsconfig.json")))));
  assert.deepEqual(
    authored,
    {
      compilerOptions: MINIMAL_OPTIONS,
      vueCompilerOptions: { strictTemplates: true },
      include: ["**/*.vue", "**/*.ts"],
    },
    "only the frozen legacy minimal-plant configuration is admitted",
  );
  const files = inventory.sfcFiles;
  assert(files.length === 1 || files.length === 2);
  const programs = [
    { root: ".", tsconfig: "tsconfig.json", compilerOptions: MINIMAL_OPTIONS, files },
  ];
  const actual = packet(stdout, files, programs);
  const workload: Workload = {
    inputInventory: inventory.files,
    expectedCheckedFiles: files,
    expectedPrograms: programs,
    expectedErrorCounts: { base: null, head: null },
    expectedDiagnosticStrings: { base: null, head: null },
  };
  const retained = snapshot.files.map((entry) => ({
    ...entry,
    path: join(entry.root, entry.path),
  }));
  const result = validateNativeCache(
    {
      root: project,
      evidence,
      files: retained.filter((entry) => entry.path.endsWith(".tsbuildinfo")),
      inputs: retained,
    },
    false,
    { project, packet: actual, workload },
  );
  assert.equal(result.programs.length, 1, "minimal control must check one actual native program");
  assert.equal(result.receipts.length, 1, "minimal control requires one paired native receipt");
  return actual;
}
