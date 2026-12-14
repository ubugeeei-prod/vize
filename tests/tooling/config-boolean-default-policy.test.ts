import assert from "node:assert/strict";
import { test } from "node:test";
import {
  mergeVueConfigOptions,
  vueConfigOptions,
} from "../../crates/vize_carton/src/config/loader/vite-runtime.mjs";

const rule = "script/no-boolean-default";

type LinterOptions = {
  linter: {
    maxWarnings?: number;
    rules?: Record<string, unknown>;
    ruleOptions?: Record<string, unknown>;
  };
};

test("Boolean default policies validate in root and file-scoped canonical options", () => {
  for (const policy of ["no-default", "default-false"]) {
    const linter = { rules: { [rule]: "off" }, ruleOptions: { [rule]: policy } };
    const vue = { linter, entries: [{ name: "components", files: ["src/**/*.vue"], linter }] };
    assert.equal(vueConfigOptions({ vue }), vue);
    assert.equal(vue.linter.rules[rule], "off");
  }
});

test("canonical validation rejects unknown Boolean policies and wrong value types", () => {
  for (const policy of ["allow-false", "DEFAULT-FALSE", "", true, false, 0, {}, []]) {
    const linter = { ruleOptions: { [rule]: policy } };
    for (const vue of [{ linter }, { entries: [{ name: "components", linter }] }]) {
      assert.throws(() => vueConfigOptions({ vue }), /script\/no-boolean-default/u);
    }
  }
});

test("policy overlays preserve unrelated options and never mutate their authored inputs", () => {
  const base: LinterOptions = {
    linter: {
      rules: { [rule]: "error" },
      ruleOptions: {
        [rule]: "default-false",
        "vue/html-quotes": { style: "single", avoidEscape: true },
      },
    },
  };
  const override: LinterOptions = {
    linter: { rules: { [rule]: "off" }, ruleOptions: { [rule]: "no-default" } },
  };
  const originalBase = structuredClone(base);
  const originalOverride = structuredClone(override);
  assert.deepEqual(
    mergeVueConfigOptions<LinterOptions>(base, { linter: { maxWarnings: 0 } })?.linter.ruleOptions,
    base.linter.ruleOptions,
  );
  const merged = mergeVueConfigOptions(base, override);
  assert.ok(merged);
  assert.equal(merged.linter.ruleOptions?.[rule], "no-default");
  assert.equal(merged.linter.rules?.[rule], "off");
  assert.deepEqual(
    merged.linter.ruleOptions?.["vue/html-quotes"],
    base.linter.ruleOptions?.["vue/html-quotes"],
  );
  assert.deepEqual(base, originalBase);
  assert.deepEqual(override, originalOverride);
});
