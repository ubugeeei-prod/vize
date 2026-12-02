/** Build-free portable measurements of an exact PUBLIC npm release. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { CompilerKind, DevRun, MeasuredSurface, PortableSnapshot } from "./benchmark-types.ts";
import { assertViteDevRun, buildViteDevSurfaces } from "./compare-tools-vite-dev.ts";
import { createSurface } from "./compare-tools-report.mjs";
import { writeViteDevProject } from "./vite-dev-project.ts";

const [version, directory, output] = process.argv.slice(2);
assert.ok(version, "pass an exact public release version");
assert.match(version, /^\d+\.\d+\.\d+$/, "pass an exact public release version");
assert.ok(directory && output, "pass an isolated install directory and output JSON");
mkdirSync(resolve(directory), { recursive: true });
const root = realpathSync(resolve(directory));
const dependencies = {
  "@vizejs/native": version,
  "@vizejs/vite-plugin": version,
  "@vitejs/plugin-vue": "6.0.10",
  vite: "8.0.0",
  vue: "3.5.46",
  typescript: "6.0.3",
};
writeFileSync(
  join(root, "package.json"),
  JSON.stringify({ private: true, type: "module", dependencies }),
);
const install = spawnSync(
  process.platform === "win32" ? "npm.cmd" : "npm",
  ["install", "--registry=https://registry.npmjs.org", "--no-audit", "--no-fund"],
  { cwd: root, encoding: "utf8", shell: process.platform === "win32" },
);
if (install.status !== 0)
  throw new Error(`public npm install failed: ${install.stdout}\n${install.stderr}`);
const require = createRequire(join(root, "package.json"));
const manifest = (name: string): { version: string } =>
  JSON.parse(readFileSync(join(root, "node_modules", name, "package.json"), "utf8"));
for (const name of ["@vizejs/native", "@vizejs/vite-plugin"])
  assert.equal(manifest(name).version, version);
const native = require("@vizejs/native") as {
  compileSfc(source: string, options: { filename: string }): { code: string; errors?: string[] };
};
const compiler = await import(pathToFileURL(require.resolve("vue/compiler-sfc")).href);
compiler.registerTS(() => require("typescript"));
const viteEntry = pathToFileURL(require.resolve("vite")).href;
const { build } = await import(viteEntry);
const pluginUrl = pathToFileURL(require.resolve("@vizejs/vite-plugin")).href;
const vize = (await import(pluginUrl)).default;
const vue = (await import(pathToFileURL(require.resolve("@vitejs/plugin-vue")).href)).default;
const components = Number(process.env.VIZE_PORTABLE_COMPONENTS ?? 1000);
const runs = Number(process.env.VIZE_PORTABLE_RUNS ?? 3);
const warmups = 1;
assert.ok(Number.isInteger(components) && components > 0);
assert.ok(Number.isInteger(runs) && runs >= 3);
const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return Number((sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2).toFixed(3));
};
const samples: Record<CompilerKind, { compile: number[]; build: number[]; dev: DevRun[] }> = {
  vue: { compile: [], build: [], dev: [] },
  vize: { compile: [], build: [], dev: [] },
};
const source =
  '<script setup lang="ts">defineProps<{ label: string }>();</script>\n<template><div>{{ label }}</div></template>';
// Preflight both compiler outputs before timing their identical inputs.
const compile = (kind: CompilerKind, index: number) => {
  const filename = `Item${index}.vue`;
  if (kind === "vize") {
    const result = native.compileSfc(source, { filename });
    assert.equal(result.errors?.length ?? 0, 0);
    assert.ok(result.code?.includes("label"));
  } else {
    const { descriptor, errors } = compiler.parse(source, { filename });
    assert.equal(errors.length, 0);
    const result = compiler.compileScript(descriptor, { id: filename, inlineTemplate: true });
    assert.ok(result.content.includes("label"));
  }
};
for (let iteration = -warmups; iteration < runs; iteration++) {
  for (const kind of iteration % 2 === 0
    ? (["vue", "vize"] as const)
    : (["vize", "vue"] as const)) {
    const dir = join(root, `${kind}-${iteration}`);
    writeViteDevProject(dir, { compiler: kind, vizePluginUrl: pluginUrl, components });
    let at = performance.now();
    for (let index = 0; index < components; index++) compile(kind, index);
    const compileMs = performance.now() - at;
    at = performance.now();
    const built = (await build({
      root: dir,
      configFile: false,
      plugins: [kind === "vue" ? vue() : vize()],
      logLevel: "silent",
      build: { minify: false, write: false, rollupOptions: { external: ["vue"] } },
    })) as
      | { output: Array<{ type: string; code?: string }> }
      | Array<{ output: Array<{ type: string; code?: string }> }>;
    const buildMs = performance.now() - at;
    const chunks = (Array.isArray(built) ? built : [built]).flatMap((item) => item.output);
    assert.ok(chunks.some((chunk) => chunk.type === "chunk" && chunk.code?.includes("item")));
    const child = spawnSync(
      process.execPath,
      [fileURLToPath(new URL("./vite-dev-bench.ts", import.meta.url)), String(components)],
      {
        cwd: dir,
        encoding: "utf8",
        timeout: 600_000,
        maxBuffer: 16 * 1024 * 1024,
        env: {
          ...process.env,
          NODE_ENV: "development",
          VITE_DEV_BENCH_VITE: viteEntry,
          VITE_DEV_BENCH_TYPESCRIPT: require.resolve("typescript"),
        },
      },
    );
    if (child.status !== 0) throw new Error(`portable dev ${kind}: ${child.stderr}`);
    const dev = JSON.parse(child.stdout.trim().split("\n").at(-1) ?? "null") as DevRun;
    writeFileSync(join(root, `${kind}-${iteration}-dev.json`), JSON.stringify(dev, null, 2));
    assertViteDevRun(dev, `${kind}@${version}`);
    if (kind === "vize") assert.match(dev.firstLoad.componentUrl ?? "", /\?vue&vize/);
    if (iteration >= 0) {
      samples[kind].compile.push(compileMs);
      samples[kind].build.push(buildMs);
      samples[kind].dev.push(dev);
    }
  }
}
const surface = (id: "compile" | "build", label: string): MeasuredSurface =>
  createSurface({
    id,
    label,
    files: components,
    bytes: 0,
    baselineId: "vite-plugin-vue",
    vizeSingleId: null,
    vizeMaxId: "vize-vite-plugin",
    variants: (["vue", "vize"] as const).map((kind) => ({
      id: kind === "vue" ? "vite-plugin-vue" : "vize-vite-plugin",
      label:
        id === "compile"
          ? kind === "vue"
            ? "@vue/compiler-sfc (1T)"
            : "@vizejs/native (1T)"
          : kind === "vue"
            ? "@vitejs/plugin-vue"
            : "@vizejs/vite-plugin",
      runs: samples[kind][id],
      medianMs: median(samples[kind][id]),
      throughput: "n/a",
    })),
  });
const lock = readFileSync(join(root, "package-lock.json"));
const data: PortableSnapshot = {
  schemaVersion: 1,
  kind: "portable-public-release",
  generatedAt: new Date().toISOString(),
  release: version,
  versions: Object.fromEntries(
    Object.keys(dependencies).map((name) => [name, manifest(name).version]),
  ),
  commit: {
    sha: process.env.GITHUB_SHA ?? "",
    runUrl: process.env.GITHUB_RUN_ID
      ? `https://github.com/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
      : "",
  },
  runner: {
    label: process.env.VIZE_PORTABLE_RUNNER ?? "local",
    platform: process.platform,
    arch: process.arch,
    cpuCount: os.cpus().length,
    cpuModel: os.cpus()[0]?.model,
    node: process.version,
  },
  settings: { runs, warmups, components, barrelModules: 200 },
  packageLockSha256: createHash("sha256").update(lock).digest("hex"),
  surfaces: [
    surface("compile", "SFC compile (1T)"),
    surface("build", "Vite build"),
    ...buildViteDevSurfaces(
      { "vite-plugin-vue": samples.vue.dev, "vize-vite-plugin": samples.vize.dev },
      components,
    ),
  ],
  devRuns: { "vite-plugin-vue": samples.vue.dev, "vize-vite-plugin": samples.vize.dev },
};
writeFileSync(resolve(output), `${JSON.stringify(data, null, 2)}\n`);
copyFileSync(join(root, "package-lock.json"), `${resolve(output)}.package-lock.json`);
