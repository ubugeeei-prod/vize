// Rslib and Rstest load `pluginVize` as a regular Rsbuild plugin.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createRslib } from "@rslib/core";
import { createRstest } from "@rstest/core/api";
import { resolveFixturePath } from "../test/helpers.ts";
import { pluginVize } from "./index.ts";

const component = fs.readFileSync(resolveFixturePath("rsbuild-rstest", "Counter.vue"), "utf8");

void test("Rslib builds a Vue component library", async (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-rslib-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const files = {
    // Rslib externalizes peer dependencies, so `vue` stays an import.
    "package.json": JSON.stringify({
      name: "vize-rslib-probe",
      type: "module",
      peerDependencies: { vue: "*" },
    }),
    "src/index.ts": 'export { default as Counter } from "./Counter.vue";\n',
    "src/Counter.vue": component,
  };
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), content);
  }

  const rslib = await createRslib({
    cwd: root,
    config: {
      logLevel: "error",
      lib: [{ format: "esm", syntax: "es2022" }],
      output: { target: "web", minify: false },
      plugins: [pluginVize()],
    },
  });
  await rslib.build();

  const dist = path.join(root, "dist");
  const outputs = fs.readdirSync(dist, { recursive: true, encoding: "utf8" });
  const js = outputs.filter((file) => file.endsWith(".js"));
  const css = outputs.filter((file) => file.endsWith(".css"));
  assert.ok(js.length > 0, `no JavaScript in ${outputs.join(", ")}`);
  const code = js.map((file) => fs.readFileSync(path.join(dist, file), "utf8")).join("\n");
  const styles = css.map((file) => fs.readFileSync(path.join(dist, file), "utf8")).join("\n");
  assert.match(code, /from ["']vue["']/);
  assert.doesNotMatch(code, /defineProps</);
  assert.match(code, /export \{[^}]*Counter/);
  assert.match(styles, /\.counter\[data-v-[0-9a-f]{8}\]/);
});

void test("Rstest mounts a Vize-compiled SFC in happy-dom", async () => {
  const rstest = await createRstest({
    cwd: path.dirname(resolveFixturePath("rsbuild-rstest", "Counter.vue")),
    config: {
      plugins: [pluginVize()],
      testEnvironment: "happy-dom",
      include: ["**/*.rstest.ts"],
      reporters: [],
    },
  });
  const result = await rstest.run();
  const errors = [
    ...result.unhandledErrors.map((error) => error.message),
    ...result.testResults.flatMap((entry) => entry.errors?.map((error) => error.message) ?? []),
  ];
  assert.equal(result.status, "pass", errors.join("\n"));
  assert.equal(result.summary.tests.passed, 1);
});
