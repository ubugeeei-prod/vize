// One original cached-static DOM Rust/API witness; no generic Rust or SSR admission.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

type ReadFile = (side: "base" | "head", path: string) => Buffer | null;
type Registration = { ids: string[]; sources: Set<string> };

export const COMPILER_DOM_STACK_REGISTRATION = {
  "id": "compiler/dom/cached-static-stack",
  "state": "active",
  "adapter": "compiler-dom-recorded-map-rust-api-v1",
  "targets": ["dom"],
  "scope":
    "Original compatibility and recorded DOM module/map equality and cached-tree stack safety; registration is not execution or CLI/SSR parity evidence.",
  "sources": [
    {
      "path": "crates/vize_atelier_core/src/codegen/children.rs",
      "beforeSha256": "5b1a243a7ab30864cca0c733b8de917db3e0c8e01acdaf75446f93151e198ae5",
      "afterSha256": "bf1ef9a10eab55d9e372e69d4b7b0c7f8b6dcefaa802e0ea82bd74df32afaa35",
    },
  ],
  "inputs": [
    {
      "path": "tests/_fixtures/differential/compiler/cached-static-stack/cached-1-siblings.vue.txt",
      "sha256": "2ffbd703165b645c6d0bfb1d01622ab22f5cbc37d3c79a02eca25090ad5d96f2",
    },
    {
      "path": "tests/_fixtures/differential/compiler/cached-static-stack/cached-2-siblings.vue.txt",
      "sha256": "8a8ae7092fefe89424a18758723062ab1f85674b956e314902f22b433e04302e",
    },
  ],
  "witness": {
    "path": "crates/vize_atelier_dom/tests/l4_recorded_links.rs",
    "beforeSha256": "0d77047e93242eff27f382c725bb37673aabcb2cf38957df041b01eae84feaeb",
    "afterSha256": "0709b915958e4e4aaab0d3b5db92a2eee346b2b5e7cb1fb9661f06f2073194b2",
    "package": "vize_atelier_dom",
    "target": "integration",
    "selector": "l4_recorded_links::recorded_cached_trees_keep_deep_links_on_a_small_stack",
  },
} as const;

const digest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
function pinned(read: ReadFile, side: "base" | "head", path: string, expected: string): void {
  const bytes = read(side, path);
  assert(
    bytes !== null && digest(bytes) === expected,
    `missing/stale DOM stack input or source: ${path}`,
  );
}

export function newCompilerDomStackCases(
  previous: unknown,
  current: unknown,
  read: ReadFile,
): Registration {
  const result: Registration = { ids: [], sources: new Set() };
  const approved = COMPILER_DOM_STACK_REGISTRATION;
  if (previous !== undefined) {
    assert.deepEqual(previous, [approved], "unregistered historical DOM stack family");
    assert.deepEqual(current, previous, "historical DOM stack registration must remain immutable");
    return result;
  }
  if (current === undefined) return result;
  assert.deepEqual(current, [approved], "one closed original DOM stack registration is required");
  for (const source of approved.sources) {
    pinned(read, "base", source.path, source.beforeSha256);
    pinned(read, "head", source.path, source.afterSha256);
    result.sources.add(source.path);
  }
  for (const input of approved.inputs) pinned(read, "head", input.path, input.sha256);
  pinned(read, "base", approved.witness.path, approved.witness.beforeSha256);
  pinned(read, "head", approved.witness.path, approved.witness.afterSha256);
  result.ids.push(approved.id);
  return result;
}

export function onlyCompilerDomStackChanges(
  paths: readonly string[],
  registration: Registration,
): boolean {
  return (
    registration.ids.length > 0 &&
    paths.length > 0 &&
    paths.every((path) => registration.sources.has(path))
  );
}
