// Private release acceptance: ordinary public installs, unchanged browser laws.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cohorts, startHost, stopHost } from "./live-edits-hosts.ts";
import { runEdits } from "./live-edits-steps.ts";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const version = process.env.VIZE_PUBLIC_VERSION!;
const id = process.env.VIZE_PUBLIC_COHORT!;
assert.match(version, /^0\.\d+\.0$/);
const cohort = cohorts.find((value) => value.id === id)!;
assert.ok(cohort, "select one unchanged cohort");
assert.ok(!process.env.VIZE_LIVE_STOCK && !process.env.VIZE_NUXT_NATIVE_CUSTODY);
const output = path.join(process.env.RUNNER_TEMP!, `public-${version}-${id}`);
assert.equal(fs.existsSync(output), false);
fs.mkdirSync(output);
const workspace = path.join(process.env.RUNNER_TEMP!, `consumer-${version}-${id}`);
assert.equal(fs.existsSync(workspace), false);
fs.mkdirSync(workspace);
const fixtures = path.join(root, "tools/support/compat/nuxt/fixtures");
for (const [from, to] of cohort.layers)
  fs.cpSync(path.join(fixtures, "live-edits", from), path.join(workspace, to), { recursive: true });
for (const file of ["note-block.mjs", "host-plugins.mjs"])
  fs.copyFileSync(path.join(fixtures, "live-edits", file), path.join(workspace, file));
const manifest = JSON.parse(
  fs.readFileSync(path.join(fixtures, cohort.install, "package.json"), "utf8"),
);
manifest.dependencies = {
  ...manifest.dependencies,
  "@vizejs/nuxt": version,
  "@vizejs/vite-plugin": version,
  "@vizejs/native": version,
  "@playwright/test": "1.65.0",
};
delete manifest.scripts;
// A standalone vp consumer requires its matching Vite alias (the CI host sets this itself).
if (cohort.id === "vite-plus") {
  manifest.dependencies.vite = "npm:@voidzero-dev/vite-plus-core@1.5.0";
  manifest.overrides = { ...manifest.overrides, vite: manifest.dependencies.vite };
}
fs.writeFileSync(path.join(workspace, "package.json"), JSON.stringify(manifest, null, 2));
fs.writeFileSync(path.join(workspace, ".node-version"), process.version.slice(1));
const sha = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");
const write = (file: string, value: unknown) =>
  fs.writeFileSync(path.join(output, file), JSON.stringify(value, null, 2) + "\n");
const inputs = fs
  .readdirSync(workspace, { recursive: true })
  .map(String)
  .sort()
  .filter((file) => fs.statSync(path.join(workspace, file)).isFile())
  .map((file) => ({ file, sha256: sha(fs.readFileSync(path.join(workspace, file))) }));
write("initial-inputs.json", inputs);
const cache = path.join(process.env.RUNNER_TEMP!, `npm-cache-${version}-${id}`);
const command = ["install", "--no-audit", "--no-fund", "--cache", cache];
const installed = spawnSync("npm", command, { cwd: workspace, encoding: "utf8", timeout: 600_000 });
fs.writeFileSync(path.join(output, "npm-install.log"), installed.stdout + installed.stderr);
write("install.json", {
  command: ["npm", ...command],
  status: installed.status,
  error: installed.error?.message,
});
assert.equal(installed.status, 0);
fs.copyFileSync(path.join(workspace, "package.json"), path.join(output, "package.json"));
fs.copyFileSync(path.join(workspace, "package-lock.json"), path.join(output, "package-lock.json"));
const lock = JSON.parse(fs.readFileSync(path.join(workspace, "package-lock.json"), "utf8"));
const entries = Object.entries(lock.packages).filter(([name]) =>
  /(?:^|\/)node_modules\/(?:@vizejs\/[^/]+|vize)$/.test(name),
);
assert.ok(entries.length > 3);
const registry = [];
for (const [directory, packet] of entries) {
  const entry = packet as { version: string; integrity: string; resolved: string };
  assert.equal(entry.version, version, directory);
  const name = directory.split("node_modules/").at(-1)!;
  const response = await fetch(`https://registry.npmjs.org/${encodeURIComponent(name)}/${version}`);
  assert.equal(response.status, 200, name);
  const metadata = (await response.json()) as { dist: { integrity: string; tarball: string } };
  assert.equal(entry.integrity, metadata.dist.integrity, directory);
  assert.equal(entry.resolved, metadata.dist.tarball, directory);
  registry.push({ directory, version, integrity: entry.integrity, resolved: entry.resolved });
}
write("public-registry-integrities.json", registry);
const require = createRequire(path.join(workspace, "package.json"));
require("@vizejs/native");
const binaries = Object.keys(require.cache).filter(
  (file) => file.endsWith(".node") && file.includes("vize"),
);
assert.equal(binaries.length, 1);
write(
  "native-provider.json",
  binaries.map((file) => ({ file, sha256: sha(fs.readFileSync(file)) })),
);
const browserInstall = spawnSync(
  process.execPath,
  [
    path.join(path.dirname(require.resolve("@playwright/test/package.json")), "cli.js"),
    "install",
    "--with-deps",
    "chromium",
  ],
  { cwd: workspace, encoding: "utf8", timeout: 300_000 },
);
fs.writeFileSync(
  path.join(output, "chromium-install.log"),
  browserInstall.stdout + browserInstall.stderr,
);
assert.equal(browserInstall.status, 0);
const browser = await require("@playwright/test").chromium.launch();
const host = await startHost(cohort, workspace, output, {});
let failure: unknown;
try {
  const observed = await runEdits(cohort, workspace, host, browser, output);
  write("result.json", {
    version,
    cohort: id,
    browser: browser.version(),
    publicInstall: true,
    sourceOverlay: false,
    ...observed,
  });
} catch (error) {
  failure = error;
  write("result.json", {
    version,
    cohort: id,
    publicInstall: true,
    sourceOverlay: false,
    error: error instanceof Error ? error.stack : String(error),
  });
} finally {
  await stopHost(host);
  await browser.close();
}
if (failure) throw failure;
console.log(`Public ${version} ${id} complete live-edit observations passed`);
