// The Rstack CLI loads `vize()` from `rstack.config.ts` through `define.extends()`.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { resolveFixturePath } from "../test/helpers.ts";
import { vize } from "./index.ts";

const fixture = path.dirname(resolveFixturePath("rstack-cli", "rstack.config.ts"));
const rstackBin = path.join(
  path.dirname(createRequire(import.meta.url).resolve("rstack/package.json")),
  "bin/rs.js",
);

function rs(args: string[], dist?: string) {
  const result = spawnSync(process.execPath, [rstackBin, ...args], {
    cwd: fixture,
    encoding: "utf8",
    env: { ...process.env, ...(dist ? { VIZE_RSTACK_DIST: dist } : {}), NO_COLOR: "1" },
  });
  assert.equal(result.status, 0, `rs ${args.join(" ")}\n${result.stdout}\n${result.stderr}`);
  return result.stdout;
}

function distDirectory(t: { after(fn: () => void): void }) {
  const dist = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-rstack-")));
  t.after(() => fs.rmSync(dist, { recursive: true, force: true }));
  return dist;
}

function read(dist: string, extension: string) {
  return fs
    .readdirSync(dist, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(extension))
    .map((file) => fs.readFileSync(path.join(dist, file), "utf8"))
    .join("\n");
}

void test("vize() adds one pluginVize per selected Rstack tool", () => {
  const app = vize();
  assert.deepEqual(Object.keys(app), ["app"]);
  assert.deepEqual(
    app.app?.plugins.map((plugin) => plugin.name),
    ["rsbuild:vize"],
  );
  const all = vize({ targets: ["lib", "doc"] });
  assert.deepEqual(Object.keys(all), ["lib", "doc"]);
  assert.equal(all.doc?.builderConfig.plugins[0]?.name, "rsbuild:vize");
  assert.notEqual(all.lib?.plugins[0], all.doc?.builderConfig.plugins[0]);
  assert.throws(() => vize({ targets: [] }), /at least one/);
  assert.throws(() => vize({ targets: ["test" as "app"] }), /Unknown Rstack target "test"/);
});

void test("rs build compiles SFCs through the shared app layer", (t) => {
  const dist = distDirectory(t);
  rs(["build"], dist);
  const css = read(dist, ".css");
  assert.match(css, /\.counter\[data-v-[0-9a-f]{8}\]/);
  assert.match(css, /\.accent-/);
  assert.doesNotMatch(read(dist, ".js"), /defineProps</);
});

void test("rs lib keeps vue external with the shared lib layer", (t) => {
  const dist = distDirectory(t);
  rs(["lib", "--config", "rstack.lib.config.ts"], dist);
  assert.match(read(dist, ".js"), /from ["']vue["']/);
  assert.match(read(dist, ".css"), /\.counter\[data-v-[0-9a-f]{8}\]/);
});

void test("rs test inherits pluginVize from define.app()", () => {
  const output = rs(["test"]);
  assert.match(output, /mounts a Vize-compiled SFC/);
  assert.doesNotMatch(output, /✗|FAIL/);
});
