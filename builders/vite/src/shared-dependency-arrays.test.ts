/**
 * Components typed through one barrel list the same dependency paths. With
 * `shareDependencyArrays`, a batch gives consecutive results with equal lists
 * one frozen array instead of filling a fresh array for each. Only an equal
 * list may share, and the plugin's own modules never hold the native array,
 * so nothing it does can write into a frozen one.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import * as native from "@vizejs/native";

import { compileBatchForTargets } from "./compile-targets.ts";
import { buildCompileBatchOptions } from "./compile-options.ts";
import { compileBatch } from "./compiler.ts";
import { makeState } from "./test/precompile-cache-project.ts";
import { getCompileOptionsForRequest } from "./plugin/state.ts";
import type { CompiledModule } from "./types.ts";

const component = (from: string) => `<script setup lang="ts">
import type { Props } from "${from}";
const props = defineProps<Props>();
</script>

<template><p>{{ props.label }}</p></template>
`;

/**
 * Two barrels of the same size: `./left` and `./right` each reach two
 * modules, so their lists have the same length and different names.
 */
function barrelProject() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-shared-deps-")));
  const write = (name: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  };
  for (const side of ["left", "right"]) {
    write(`${side}-models/index.ts`, `export * from "./a";\nexport * from "./b";\n`);
    write(`${side}-models/a.ts`, `export interface A { label: string }\n`);
    write(`${side}-models/b.ts`, `export interface B { count?: number }\n`);
    write(
      `${side}.ts`,
      `import type { A, B } from "./${side}-models";\nexport interface Props extends A, B {}\n`,
    );
  }
  // Left, right, left, left: only the last left follows an equal list.
  const order = ["One.vue", "Two.vue", "Three.vue", "Four.vue"];
  const sides = ["./left", "./right", "./left", "./left"];
  const files = order.map((name, index) => {
    write(name, component(sides[index]));
    return { path: path.join(root, name), source: component(sides[index]) };
  });
  return { root, files, cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}

type Row = { path: string; dependencies?: string[] | null };

function dependencyArrays(rows: Row[]) {
  return rows.map((row) => row.dependencies ?? undefined);
}

void test("only consecutive results with equal lists share one frozen array", () => {
  const project = barrelProject();
  try {
    const options = buildCompileBatchOptions(
      getCompileOptionsForRequest(makeState(project.root), false),
    );
    const fresh = native.compileSfcBatchWithResults(project.files, {
      ...options,
      shareDependencyArrays: false,
    });
    const shared = native.compileSfcBatchWithResults(project.files, {
      ...options,
      shareDependencyArrays: true,
    });
    assert.deepEqual(
      dependencyArrays(shared.results),
      dependencyArrays(fresh.results),
      "sharing changes no list",
    );
    assert.equal(JSON.stringify(shared.results), JSON.stringify(fresh.results));

    const [one, two, three, four] = dependencyArrays(shared.results);
    assert.ok(one && two && three && four);
    assert.equal(one.length, two.length, "the barrels list as many paths");
    assert.notDeepEqual(one, two);
    // Each list that differs from the one before it gets an array of its own.
    assert.notEqual(two, one);
    assert.notEqual(three, two);
    assert.equal(four, three, "an equal list that follows shares its array");
    assert.ok(Object.isFrozen(four));
    assert.ok(!Object.isFrozen(one) && !Object.isFrozen(two));
    assert.throws(() => {
      four.push("/written.ts");
    }, TypeError);

    for (const list of dependencyArrays(fresh.results)) assert.ok(list && !Object.isFrozen(list));
    const [, , freshThree, freshFour] = dependencyArrays(fresh.results);
    assert.notEqual(freshFour, freshThree, "without the option every result gets its own array");
  } finally {
    project.cleanup();
  }
});

void test("the plugin's modules hold mutable copies of a shared list", () => {
  const project = barrelProject();
  try {
    const state = makeState(project.root);
    const client = getCompileOptionsForRequest(state, false);
    assert.equal(buildCompileBatchOptions(client).shareDependencyArrays, true);

    const cache = new Map<string, CompiledModule>();
    compileBatch(project.files, cache, client, { log: false });
    const targets = compileBatchForTargets(
      project.files,
      new Map<string, CompiledModule>(),
      client,
      getCompileOptionsForRequest(state, true),
      { log: false },
    );

    const [, , three, four] = project.files.map((file) => cache.get(file.path)?.dependencies);
    const [, , ssrThree, ssrFour] = project.files.map(
      (file) => targets.sibling.get(file.path)?.compiled.dependencies,
    );
    for (const [left, right] of [
      [three, four],
      [ssrThree, ssrFour],
    ]) {
      assert.ok(left && right);
      assert.deepEqual(left, right);
      assert.notEqual(left, right);
      assert.ok(!Object.isFrozen(left) && !Object.isFrozen(right));
      // Strict-mode module code: a write into a frozen array would throw here.
      right.push("/written.ts");
      assert.notDeepEqual(left, right);
    }
  } finally {
    project.cleanup();
  }
});
