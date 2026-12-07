import { readToolingProgram } from "../../../../tests/tooling/support/program-path.ts";
import assert from "node:assert/strict";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { packageRoot, prepareOutputDir, resolveFixturePath } from "./test/helpers.ts";

const bun = spawnSync("bun", ["--version"], { encoding: "utf8" });
const skip = bun.status === 0 || process.env.CI ? false : "Bun is not installed in this host";
const preload = path.join(import.meta.dirname, "bun-preload.ts");

function program(name: string, values: Record<string, string>): string {
  const quoted = Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, JSON.stringify(value)]),
  );
  return readToolingProgram(
    new URL(`../scripts/test-programs/bun/${name}.in`, import.meta.url),
    quoted,
  );
}

/** A project whose bunfig.toml preloads the Vize runtime plugin for `bun run` and `bun test`. */
function prepareProject(name: string): string {
  const root = prepareOutputDir(name);
  const happyDom = resolveFixturePath("bun-runtime", "happy-dom.ts");
  fs.writeFileSync(
    path.join(root, "bunfig.toml"),
    [
      `preload = [${JSON.stringify(preload)}]`,
      "",
      "[test]",
      `preload = [${JSON.stringify(happyDom)}, ${JSON.stringify(preload)}]`,
      "",
    ].join("\n"),
  );
  // The project imports the same `vue` the fixtures resolve.
  fs.symlinkSync(
    path.join(packageRoot, "node_modules"),
    path.join(root, "node_modules"),
    "junction",
  );
  return root;
}

function runBun(root: string, args: string[]): SpawnSyncReturns<string> {
  return spawnSync("bun", args, {
    cwd: root,
    env: { ...process.env, NODE_ENV: "development" },
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
}

void test(
  "bun test mounts a preloaded SFC with injected scoped, module and src styles",
  { skip },
  () => {
    const root = prepareProject("bun-runtime-test");
    fs.writeFileSync(
      path.join(root, "mount.test.ts"),
      program("runtime-mount.test.ts", {
        GREETING: resolveFixturePath("bun-runtime", "Greeting.vue"),
        SASS: resolveFixturePath("bun-runtime", "Sass.vue"),
        JSX: resolveFixturePath("jsx", "App.jsx"),
      }),
    );
    const result = runBun(root, ["test", "./mount.test.ts"]);
    const output = `${result.stdout}\n${result.stderr}`;
    assert.equal(result.status, 0, output);
    assert.match(output, /\b3 pass\b/);
    assert.match(output, /\b0 fail\b/);
  },
);

void test("bun run renders a preloaded SFC on the server without a document", { skip }, () => {
  const root = prepareProject("bun-runtime-run");
  const report = path.join(root, "report.json");
  fs.writeFileSync(
    path.join(root, "render.ts"),
    program("runtime-render.ts", {
      GREETING: resolveFixturePath("bun-runtime", "Greeting.vue"),
      REPORT: report,
    }),
  );
  const result = runBun(root, ["run", "./render.ts"]);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  const observed = JSON.parse(fs.readFileSync(report, "utf8")) as {
    html: string;
    hasDocument: boolean;
  };
  assert.equal(observed.hasDocument, false);
  assert.match(observed.html, /Hello, server!/);
  assert.match(observed.html, /data-v-[0-9a-f]{8}/);
  assert.doesNotMatch(observed.html, /<style/);
});
