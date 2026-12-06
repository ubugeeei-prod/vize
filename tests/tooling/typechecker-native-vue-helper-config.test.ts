import assert from "node:assert/strict";
import { test } from "node:test";
import { assertConfigScopedVueHelper } from "../../tools/benchmarks/scripts/typechecker-native-vue-helper-config.mjs";

const scoped = "../../apps/web/__vize_helpers.d.ts";
const root = "../../__vize_helpers.d.ts";
const modes = ["explicit", "default", "sharded"];
// The roots asserted by virtual_project/project/config/reference_helpers.rs.
const shardRoots = ["../../__vize_vue_modules.d.ts", "../../apps/web/Counter.vue.ts", scoped];
const ordinaryRoots = [...shardRoots, "../../shared/plain.ts"];

test("ordinary include configs and the shard's explicit file list retain their scoped helper", () => {
  for (const mode of modes) {
    const field = mode === "sharded" ? "files" : "include";
    const entries = mode === "sharded" ? shardRoots : ordinaryRoots;
    assert.doesNotThrow(() =>
      assertConfigScopedVueHelper({ compilerOptions: { noEmit: true }, [field]: entries }, mode),
    );
  }
});

test("the shard receipt requires its files field and cannot fall back to an unrelated include", () => {
  assert.throws(() => assertConfigScopedVueHelper({ include: [scoped] }, "sharded"));
  assert.throws(() => assertConfigScopedVueHelper({ files: [], include: [scoped] }, "sharded"));
  for (const mode of ["explicit", "default"]) {
    assert.throws(() => assertConfigScopedVueHelper({ files: [scoped] }, mode));
  }
});

test("every mode rejects a missing helper, a root helper, and a malformed selected field", () => {
  for (const mode of modes) {
    const field = mode === "sharded" ? "files" : "include";
    for (const entries of [[], [root], [scoped, root], scoped, null]) {
      assert.throws(() => assertConfigScopedVueHelper({ [field]: entries }, mode));
    }
  }
});

test("an unknown CLI mode cannot receive helper-binding credit", () => {
  assert.throws(() => assertConfigScopedVueHelper({ include: [scoped], files: [scoped] }, "other"));
});
