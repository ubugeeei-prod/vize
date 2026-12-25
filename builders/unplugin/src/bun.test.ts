import { readToolingProgram } from "../../../../tests/tooling/support/program-path.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { prepareOutputDir, resolveFixturePath } from "./test/helpers.ts";

const bun = spawnSync("bun", ["--version"], { encoding: "utf8" });
const enabled = bun.status === 0;

interface BunBuildReport {
  success: boolean;
  logs: { level: string; message: string }[];
  outputs: { path: string; kind: string; text: string }[];
}

function buildWithBun(name: string, entrypoint: string): BunBuildReport {
  const root = prepareOutputDir(name);
  const report = path.join(root, "report.json");
  const driver = path.join(root, "build.ts");
  const plugin = pathToFileURL(path.join(import.meta.dirname, "bun.ts")).href;
  fs.writeFileSync(
    driver,
    readToolingProgram(
      new URL("../scripts/test-programs/bun/build-with-bun.js.in", import.meta.url),
      {
        PLUGIN: JSON.stringify(plugin),
        ENTRY: JSON.stringify(entrypoint),
        OUTPUT_DIRECTORY: JSON.stringify(path.join(root, "dist")),
        PROJECT: JSON.stringify(root),
        REPORT: JSON.stringify(report),
      },
    ),
  );
  const result = spawnSync("bun", ["run", driver], {
    cwd: root,
    env: process.env,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return JSON.parse(fs.readFileSync(report, "utf8")) as BunBuildReport;
}

void test(
  "Bun.build emits CSS Modules, <style src> and an external source map for an SFC entry",
  { skip: enabled || process.env.CI ? false : "Bun is not installed in this host" },
  () => {
    const observed = buildWithBun("bun-styles", resolveFixturePath("bun-runtime", "Greeting.vue"));
    assert.equal(observed.success, true);
    assert.deepEqual(observed.logs, []);
    const javascript = observed.outputs.find((output) => output.kind === "entry-point")?.text ?? "";
    const css = observed.outputs
      .filter((output) => output.path.endsWith(".css"))
      .map((output) => output.text)
      .join("\n");
    assert.match(javascript, /Hello, /);
    assert.match(javascript, /__cssModules/);
    assert.match(css, /\.greeting\[data-v-[0-9a-f]{8}\]/u);
    // The CSS Module class is renamed, and the bundle maps the authored name to it.
    const moduleClass = /\.(title_[\w-]+)\s*\{/u.exec(css)?.[1];
    assert.ok(moduleClass, css);
    assert.ok(javascript.includes(moduleClass), javascript);
    // Bun's CSS printer shortens `rebeccapurple` to `#639`.
    assert.match(css, /\.themed\s*\{\s*border-color:\s*(?:rebeccapurple|#639)/u);
    const map = observed.outputs.find((output) => output.kind === "sourcemap");
    assert.ok(map, JSON.stringify(observed.outputs.map((output) => output.kind)));
    const sources = (JSON.parse(map.text) as { sources: string[] }).sources;
    assert.ok(
      sources.some((source) => source.endsWith("Greeting.vue")),
      JSON.stringify(sources),
    );
    assert.match(javascript, /\/\/# debugId=|\/\/# sourceMappingURL=/u);
  },
);

void test(
  "the actual Bun bundler compiles an imported Vue SFC and emits its scoped CSS",
  { skip: enabled || process.env.CI ? false : "Bun is not installed in this host" },
  () => {
    const root = prepareOutputDir("bun-basic");
    const report = path.join(root, "report.json");
    const driver = path.join(root, "build.ts");
    const outdir = path.join(root, "dist");
    const plugin = pathToFileURL(path.join(import.meta.dirname, "bun.ts")).href;
    const entrypoint = resolveFixturePath("basic", "entry.ts");
    fs.writeFileSync(
      driver,
      readToolingProgram(
        new URL("../scripts/test-programs/bun/build-with-bun.js.in", import.meta.url),
        {
          PLUGIN: JSON.stringify(plugin),
          ENTRY: JSON.stringify(entrypoint),
          OUTPUT_DIRECTORY: JSON.stringify(outdir),
          PROJECT: JSON.stringify(root),
          REPORT: JSON.stringify(report),
        },
      ),
    );
    const result = spawnSync("bun", ["run", driver], {
      cwd: root,
      env: process.env,
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.equal(result.signal, null);
    const observed = JSON.parse(fs.readFileSync(report, "utf8")) as {
      success: boolean;
      logs: { level: string; message: string }[];
      outputs: { path: string; kind: string; text: string }[];
    };
    assert.equal(observed.success, true);
    assert.deepEqual(observed.logs, []);
    const javascript = observed.outputs.find((output) => output.kind === "entry-point")?.text ?? "";
    const css =
      observed.outputs.find((output) => output.kind === "asset" && output.path.endsWith(".css"))
        ?.text ?? "";
    assert.match(javascript, /Hello from Vize unplugin/);
    assert.doesNotMatch(javascript, /<template>/);
    assert.match(css, /\.root\[data-v-[0-9a-f]{8}\]/u);
    assert.match(css, /color:\s*tomato/u);
  },
);
