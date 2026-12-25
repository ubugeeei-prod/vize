import { readToolingProgram } from "../../../../tests/tooling/support/program-path.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { packageRoot, prepareOutputDir, resolveFixturePath } from "./test/helpers.ts";

const bun = spawnSync("bun", ["--version"], { encoding: "utf8" });
const skip = bun.status === 0 || process.env.CI ? false : "Bun is not installed in this host";

interface Fetched {
  status: number;
  text: string;
}

/** Serve the fixture's HTML entry through `Bun.serve` with the `[serve.static]` plugin. */
function serve(
  name: string,
  development: boolean,
): { html: Fetched; js: Fetched[]; css: Fetched[] } {
  const root = prepareOutputDir(name);
  // The report lives outside the app directory, which the dev server watches.
  // Writing it there queues a hot-reload event right before `server.stop`,
  // and Bun 1.3 frees that event with the server, then runs it (segfault in
  // the dev server's hot-reload task; Bun 1.4 drops an orphaned event).
  const report = path.join(prepareOutputDir(`${name}-report`), "report.json");
  const plugin = path.join(import.meta.dirname, "bun-serve.ts");
  // Bun.serve names production assets relative to the working directory, so
  // the app lives in the project, with the `vue` the package tests use.
  fs.cpSync(resolveFixturePath("bun-serve", ""), root, { recursive: true });
  fs.symlinkSync(
    path.join(packageRoot, "node_modules"),
    path.join(root, "node_modules"),
    "junction",
  );
  fs.writeFileSync(
    path.join(root, "bunfig.toml"),
    `[serve.static]\nplugins = [${JSON.stringify(plugin)}]\n`,
  );
  fs.writeFileSync(
    path.join(root, "serve.ts"),
    readToolingProgram(new URL("../scripts/test-programs/bun/serve-html.ts.in", import.meta.url), {
      HTML: JSON.stringify("./index.html"),
      DEVELOPMENT: JSON.stringify(development),
      REPORT: JSON.stringify(report),
    }),
  );
  const result = spawnSync("bun", ["run", "./serve.ts"], {
    cwd: root,
    env: { ...process.env, NODE_ENV: development ? "development" : "production" },
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
    timeout: 120_000,
  });
  assert.equal(result.status, 0, `${result.signal}\n${result.stdout}\n${result.stderr}`);
  return JSON.parse(fs.readFileSync(report, "utf8"));
}

void test("Bun's dev server bundles an HTML entry's SFC with HMR records", { skip }, () => {
  const { html, js, css } = serve("bun-serve-dev", true);
  assert.equal(html.status, 200);
  assert.ok(js.length > 0, html.text);
  const script = js.map((asset) => asset.text).join("\n");
  assert.ok(js.every((asset) => asset.status === 200));
  assert.match(script, /from the Bun dev server/);
  assert.doesNotMatch(script, /<template>/);
  assert.match(script, /createRecord/);
  // The record lives in hot data: Bun 1.3 can dispose one module twice.
  assert.match(script, /\.data\.vize = current/);
  assert.doesNotMatch(script, /\.dispose\(\(?data/);
  // The dev server drops a CSS Module's default import, so the component
  // injects its compiled CSS instead of reading an import binding Bun removed.
  assert.doesNotMatch(script, /vue_type_style_index_\d+_module/);
  assert.match(script, /__vize_css__/);
  const styles = css.map((asset) => asset.text).join("\n") + script;
  assert.match(styles, /\.shell\[data-v-[0-9a-f]{8}\]/u);
  assert.match(styles, /letter-spacing/u);
});

void test("Bun.serve production bundles carry no HMR records", { skip }, () => {
  const { html, js, css } = serve("bun-serve-production", false);
  assert.equal(html.status, 200);
  const script = js.map((asset) => asset.text).join("\n");
  assert.match(script, /from the Bun dev server/);
  assert.doesNotMatch(script, /createRecord|__VUE_HMR_RUNTIME__/);
  const styles = css.map((asset) => asset.text).join("\n");
  assert.match(styles, /\.shell\[data-v-[0-9a-f]{8}\]/u);
  // Production bundles keep the CSS Module import and Bun's CSS output.
  assert.match(styles, /letter-spacing/u);
  assert.doesNotMatch(script, /__vize_css__/);
});
