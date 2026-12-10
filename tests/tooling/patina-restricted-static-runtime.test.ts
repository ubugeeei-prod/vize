import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { projectViteConfigSource } from "../../crates/vize_carton/src/config/loader/vite-runtime.mjs";
import { nativeLoaderPath } from "./support/native-config-script.ts";

test("static attribute objects cross both the source projection and native config module", async () => {
  const policy = [
    { key: "type", value: "/^(date|month)$/", message: "Use a date picker component." },
    { key: "disabled", value: true, element: "input" },
  ];
  const input = {
    vue: { linter: { ruleOptions: { "vue/no-restricted-static-attribute": policy } } },
  };
  const expected = { typeChecker: { jsxTypecheck: true }, linter: input.vue.linter };
  assert.deepEqual(await projectViteConfigSource(input), expected);
  const directory = mkdtempSync(join(tmpdir(), "vize-static-config-"));
  try {
    const file = join(directory, "vite.config.mjs");
    writeFileSync(file, `export default ${JSON.stringify(input)};`);
    const result = JSON.parse(
      execFileSync(process.execPath, [await nativeLoaderPath(), file], {
        cwd: directory,
        encoding: "utf8",
      }),
    );
    assert.deepEqual(result.config, { ...expected, __vizeProjectRoot: directory });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
