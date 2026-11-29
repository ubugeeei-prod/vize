import assert from "node:assert/strict";
import test from "node:test";
import { observableOrder } from "./imported-props-observables.ts";
import type { FileInput, FileResult, NativeApi } from "./imported-props-types.ts";

function emitter(deferred: boolean, tracked = true) {
  const compile = (files: FileInput[], dependencies: boolean) => {
    const results: FileResult[] = [];
    // Sparse slots let inherited numeric setters observe each row insertion.
    results.length = files.length;
    const pending = new Map<number, FileResult>();
    for (const [index, file] of files.entries()) {
      const row: FileResult = {
        path: file.path,
        code: "compiled",
        scopeId: "scope",
        hasScoped: false,
        errors: [],
        warnings: [],
        styles: [],
        customBlocks: [],
        macroArtifacts: [],
      };
      row.map = "source map";
      if (dependencies && !deferred) row.dependencies = ["props.ts"];
      results[index] = row;
      if (dependencies && deferred) pending.set(index, row);
    }
    for (const row of pending.values()) row.dependencies = ["props.ts"];
    return { results, successCount: files.length, failedCount: 0, timeMs: 0 };
  };
  return {
    compileSfcBatchWithResults: (files: FileInput[]) => compile(files, tracked),
    compileSfcBatchForTargets: (files: FileInput[]) => ({
      targets: [compile(files, tracked), compile(files, false)],
      dependenciesShared: files.map(() => true),
      timeMs: 0,
    }),
  } satisfies Pick<NativeApi, "compileSfcBatchWithResults" | "compileSfcBatchForTargets">;
}

const files = ["Alpha.vue", "Beta.vue"].map((path) => ({ path, source: "source" }));
const inner = { path: "Reentrant.vue", source: "source" };

await test("observable controls retain row, array, throw and reentrant callback order", () => {
  const controls = observableOrder(emitter(false), files, inner);
  assert.equal(Object.keys(controls).length, 10);
  assert.equal(Object.getOwnPropertyDescriptor(Object.prototype, "map"), undefined);
  assert.equal(Object.getOwnPropertyDescriptor(Object.prototype, "dependencies"), undefined);
  assert.equal(Object.getOwnPropertyDescriptor(Array.prototype, "0"), undefined);
  assert.equal(Object.getOwnPropertyDescriptor(Array.prototype, "1"), undefined);
});

await test("observable controls reject restoring dependencies after row insertion", () => {
  assert.throws(
    () => observableOrder(emitter(true), files, inner),
    /preserve field and array insertion order/u,
  );
  assert.equal(Object.getOwnPropertyDescriptor(Object.prototype, "map"), undefined);
  assert.equal(Object.getOwnPropertyDescriptor(Object.prototype, "dependencies"), undefined);
  assert.equal(Object.getOwnPropertyDescriptor(Array.prototype, "0"), undefined);
  assert.equal(Object.getOwnPropertyDescriptor(Array.prototype, "1"), undefined);
});

await test("untracked controls observe map setters, exact throws and reentrant row insertion", () => {
  const controls = observableOrder(emitter(false, false), files, inner, [false, false]);
  assert.equal(Object.keys(controls).length, 10);
  assert.equal(Object.getOwnPropertyDescriptor(Object.prototype, "map"), undefined);
  assert.equal(Object.getOwnPropertyDescriptor(Array.prototype, "0"), undefined);
});
