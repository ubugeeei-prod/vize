import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { test } from "node:test";
import {
  COMPILER_DOM_STACK_REGISTRATION as approved,
  newCompilerDomStackCases,
  onlyCompilerDomStackChanges,
} from "../../tools/support/compat/github/compiler-dom-stack-fixtures.ts";

const producer = approved.sources[0].path;
const witness = approved.witness.path;
// Keep the admitted correction executable after a later fix changes live sources.
// Tooling uses the original full-history checkout; registration checks real base/head bytes.
const admittedSourceRevision = "2ddc4f4da8b4d43423e25c3350bf4ecda02ae601";
const admitted = (file: string) =>
  execFileSync("git", ["show", `${admittedSourceRevision}:${file}`], { encoding: "utf8" });
const baseline = admitted(producer);
const oldImport = "use vize_l0::ToCompactString;";
const newImport = "use vize_l0::{ToCompactString, ensure_sufficient_stack};";
const oldSignature =
  "fn generate_cached_static_vnode(ctx: &mut CodegenContext, el: &ElementNode<'_>, cached: bool) {\n";
const newBoundary =
  "fn generate_cached_static_vnode(ctx: &mut CodegenContext, el: &ElementNode<'_>, cached: bool) {\n    ensure_sufficient_stack(|| generate_cached_static_vnode_guarded(ctx, el, cached));\n}\n\nfn generate_cached_static_vnode_guarded(\n    ctx: &mut CodegenContext,\n    el: &ElementNode<'_>,\n    cached: bool,\n) {\n";
const source = baseline.replace(oldImport, newImport).replace(oldSignature, newBoundary);
const binding =
  '        let pinned = match siblings {\n            1 => include_str!("../../../tests/_fixtures/differential/compiler/cached-static-stack/cached-1-siblings.vue.txt"),\n            _ => include_str!("../../../tests/_fixtures/differential/compiler/cached-static-stack/cached-2-siblings.vue.txt"),\n        };\n        assert_eq!(source.as_str(), pinned, "the original generated input stays byte-identical");\n';
const previousWitness = admitted(witness);
const reference =
  '        let reference = compat(&source, &reference_surface.compat).expect("deep compatibility map");';
const witnessSource = previousWitness.replace(reference, binding + reference);
const hash = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
assert.equal(hash(baseline), approved.sources[0].beforeSha256, "exact production inverse");
assert.equal(hash(source), approved.sources[0].afterSha256, "the admitted production guard only");
assert.equal(
  hash(witnessSource.replace(binding, "")),
  approved.witness.beforeSha256,
  "only additive input-binding assertions",
);
const manifest = JSON.parse(
  fs.readFileSync("tests/_fixtures/differential/compiler/manifest.json", "utf8"),
);
const row = manifest.compilerDomStackCases;
const base = new Map<string, Buffer>([
  [producer, Buffer.from(baseline)],
  [witness, Buffer.from(previousWitness)],
]);
const head = new Map<string, Buffer>([
  [producer, Buffer.from(source)],
  [witness, Buffer.from(witnessSource)],
  ...approved.inputs.map((input) => [input.path, fs.readFileSync(input.path)] as const),
]);
function read(side: "base" | "head", path: string): Buffer | null {
  return (side === "base" ? base : head).get(path) ?? null;
}
function changed(path: string, value: Buffer | null, side: "base" | "head" = "head") {
  return (candidate: "base" | "head", key: string): Buffer | null =>
    candidate === side && key === path ? value : read(candidate, key);
}

test("admits only the real source-pinned cached DOM witness and two original physical inputs", () => {
  const admitted = newCompilerDomStackCases(undefined, row, read);
  assert.deepEqual(admitted.ids, [approved.id]);
  assert.deepEqual([...admitted.sources], [producer]);
  assert(onlyCompilerDomStackChanges([producer], admitted));
});

test("missing and mutated physical inputs cannot receive registration credit", () => {
  for (const input of approved.inputs) {
    assert.throws(() => newCompilerDomStackCases(undefined, row, changed(input.path, null)));
    const mutated = Buffer.concat([read("head", input.path)!, Buffer.from("<i/>")]);
    assert.throws(() => newCompilerDomStackCases(undefined, row, changed(input.path, mutated)));
  }
});

test("wrong producer before or after bytes cannot reuse the closed correction", () => {
  for (const side of ["base", "head"] as const) {
    assert.throws(() =>
      newCompilerDomStackCases(
        undefined,
        row,
        changed(producer, Buffer.from("different source"), side),
      ),
    );
  }
});

test("removing or weakening an original stack/map/cache witness is rejected", () => {
  assert.throws(() => newCompilerDomStackCases(undefined, row, changed(witness, null)));
  const weakened = witnessSource.replace(
    ".stack_size(256 * 1024)",
    ".stack_size(64 * 1024 * 1024)",
  );
  assert.notEqual(weakened, witnessSource);
  assert.throws(() =>
    newCompilerDomStackCases(undefined, row, changed(witness, Buffer.from(weakened))),
  );
});

type MutableCase = {
  id: string;
  targets: string[];
  adapter: string;
  inputs: { sha256: string }[];
  allowOtherSources?: boolean;
};

test("case identity, target, adapter and extra schema cannot become a generic Rust escape", () => {
  const mutations: ((value: MutableCase) => void)[] = [
    (value) => {
      value.id += "-unreviewed";
    },
    (value) => {
      value.targets = ["ssr"];
    },
    (value) => {
      value.adapter = "generic-rust-v1";
    },
    (value) => {
      value.allowOtherSources = true;
    },
    (value) => {
      value.inputs[0]!.sha256 = "0".repeat(64);
    },
  ];
  for (const mutate of mutations) {
    const invalid = structuredClone(row) as MutableCase[];
    mutate(invalid[0]!);
    assert.throws(() => newCompilerDomStackCases(undefined, invalid, read));
  }
});

test("the genuine case cannot cover unrelated or empty compiler changes", () => {
  const admitted = newCompilerDomStackCases(undefined, row, read);
  assert(!onlyCompilerDomStackChanges([], admitted));
  assert(!onlyCompilerDomStackChanges(["crates/vize_atelier_ssr/src/compile.rs"], admitted));
  assert(
    !onlyCompilerDomStackChanges(
      [producer, "crates/vize_atelier_core/src/codegen/node.rs"],
      admitted,
    ),
  );
  assert(!onlyCompilerDomStackChanges([producer], { ids: [], sources: new Set([producer]) }));
});

test("historical registration cannot be dropped, mutated or reused as a new fix input", () => {
  assert.deepEqual(newCompilerDomStackCases(row, row, read).ids, []);
  assert.throws(() => newCompilerDomStackCases(row, undefined, read));
  assert.throws(() => newCompilerDomStackCases(row, [], read));
  const invalid = structuredClone(row) as MutableCase[];
  invalid[0]!.inputs[0]!.sha256 = "0".repeat(64);
  assert.throws(() => newCompilerDomStackCases(row, invalid, read));
  assert.deepEqual(newCompilerDomStackCases(undefined, undefined, read).ids, []);
});
