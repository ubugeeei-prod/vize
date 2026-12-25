// Nuxt's post-compiler transforms that find an SFC by its file path or by
// unhead's script gate must name and rewrite a Vize-compiled SFC as they do one
// compiled by @vitejs/plugin-vue: stock Nuxt, the released adapter, and the
// candidate adapter, on the reported files.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { at, readJson } from "../../json-value.ts";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const fixture = path.join(root, "tools/support/compat/nuxt/fixtures/nuxt-sfc-module-id");
// The frozen Nuxt 5 production reproduction already pins this cohort.
const dependencies = fs.realpathSync(
  path.join(root, "tools/support/compat/nuxt/fixtures/nuxt5-runtime-build/node_modules"),
);
const artifacts = path.resolve(
  process.argv[2] ?? path.join(os.tmpdir(), "vize-nuxt-sfc-module-id"),
);
const candidateDist = path.join(root, "npm/framework/nuxt/dist");

const versions: Record<string, string> = {};
for (const [name, version] of [
  ["nuxt", "5.0.0-2611031025-9496b7e"],
  ["@unhead/bundler", "3.4.3"],
  ["@vizejs/nuxt", "0.676.0"],
] as const) {
  versions[name] = String(at(readJson(path.join(dependencies, name, "package.json")), "version"));
  assert.equal(versions[name], version);
}
fs.mkdirSync(artifacts, { recursive: true });

type Arm = { name: string; vize: boolean; candidate: boolean };

function prepareWorkspace(arm: Arm): string {
  const workspace = path.join(artifacts, arm.name);
  assert.equal(fs.existsSync(workspace), false, `${arm.name} workspace must start absent`);
  fs.cpSync(fixture, workspace, { recursive: true });
  const modules = path.join(workspace, "node_modules");
  fs.mkdirSync(path.join(modules, "@vizejs"), { recursive: true });
  for (const entry of fs.readdirSync(dependencies)) {
    if (entry === "@vizejs" || entry === ".cache") continue;
    fs.symlinkSync(path.join(dependencies, entry), path.join(modules, entry), "dir");
  }
  for (const entry of fs.readdirSync(path.join(dependencies, "@vizejs"))) {
    const installed = path.join(dependencies, "@vizejs", entry);
    const target = path.join(modules, "@vizejs", entry);
    if (!arm.candidate || entry !== "nuxt") {
      fs.symlinkSync(installed, target, "dir");
      continue;
    }
    assert.ok(fs.existsSync(path.join(candidateDist, "index.mjs")));
    fs.cpSync(installed, target, { recursive: true });
    fs.rmSync(path.join(target, "dist"), { recursive: true });
    fs.cpSync(candidateDist, path.join(target, "dist"), { recursive: true });
  }
  return workspace;
}

function build(arm: Arm): string {
  const workspace = prepareWorkspace(arm);
  const logPath = path.join(artifacts, `${arm.name}-build.log`);
  const logFd = fs.openSync(logPath, "w");
  let result: ReturnType<typeof spawnSync>;
  try {
    result = spawnSync(
      process.execPath,
      [path.join(workspace, "node_modules/nuxt/bin/nuxt.mjs"), "build"],
      {
        cwd: workspace,
        env: {
          ...process.env,
          VIZE_ENABLED: String(arm.vize),
          NO_COLOR: "1",
          NUXT_TELEMETRY_DISABLED: "1",
        },
        stdio: ["ignore", logFd, logFd],
        timeout: 300_000,
      },
    );
  } finally {
    fs.closeSync(logFd);
  }
  assert.equal(result.error, undefined);
  assert.equal(result.signal, null, `${arm.name} build must not be killed`);
  assert.equal(result.status, 0, `${arm.name} build must pass; see ${logPath}`);
  fs.rmSync(path.join(workspace, "node_modules"), { recursive: true, force: true });
  return workspace;
}

const PROBE_NAMES = new Set(["Bar", "FooBar", "index", "named", "named-route"]);

/** The probe components' names and the form of the robots head entry in one bundle. */
function observe(directory: string, extension: string) {
  const names = new Set<string>();
  const robots = new Set<string>();
  for (const entry of fs.readdirSync(directory, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(extension)) continue;
    const code = fs.readFileSync(path.join(entry.parentPath, entry.name), "utf8");
    for (const match of code.matchAll(/__name:\s*["'`]([\w-]+)["'`]/g)) {
      if (PROBE_NAMES.has(match[1])) names.add(match[1]);
    }
    if (/meta:\s*\[\s*\{\s*name:\s*["'`]robots["'`],\s*content:\s*["'`]noindex/.test(code)) {
      robots.add("useHead meta entry");
    }
    if (/robots:\s*["'`]noindex/.test(code)) robots.add("useSeoMeta argument");
  }
  return { names: [...names].sort(), robots: [...robots].sort() };
}

function observeBuild(workspace: string) {
  const output = path.join(workspace, ".output");
  return {
    server: observe(path.join(output, "server"), ".mjs"),
    client: observe(path.join(output, "public/_nuxt"), ".js"),
  };
}

const stock = { name: "stock", vize: false, candidate: false };
const released = { name: "released", vize: true, candidate: false };
const candidate = { name: "candidate", vize: true, candidate: true };

const observed: Record<string, ReturnType<typeof observeBuild>> = {};
for (const arm of [stock, released, candidate]) observed[arm.name] = observeBuild(build(arm));

const expected = {
  names: ["FooBar", "index", "named", "named-route"],
  robots: ["useHead meta entry"],
};
assert.deepEqual(observed.stock, { server: expected, client: expected });
assert.notDeepEqual(observed.released, observed.stock, "the released adapter must reproduce");
assert.deepEqual(observed.candidate, observed.stock);

fs.writeFileSync(
  path.join(artifacts, "proof.json"),
  JSON.stringify(
    {
      candidateHead: process.env.GITHUB_SHA ?? null,
      versions,
      observed,
    },
    null,
    2,
  ) + "\n",
);
console.log("Nuxt names and rewrites Vize-compiled SFCs as it does @vitejs/plugin-vue's");
