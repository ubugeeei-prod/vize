import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const BASE = "65a280aca9684d4577ad04ef75da8da05ad235ff";
const HEAD = "b0d8e9a104bdfa8954766824728a34b902d9200d";
const here = path.dirname(fileURLToPath(import.meta.url));
const workspace = path.resolve(here, "../../..");
const output = path.resolve(process.env.VIZE_SOURCE_PAIR_OUTPUT);
assert.equal(process.env.GITHUB_ACTIONS, "true", "prepare only in the isolated Actions job");
assert.equal(process.platform, "linux");
assert.equal(process.version, "v24.14.0");
assert.ok(!fs.existsSync(output), "never replace qualification evidence");
fs.mkdirSync(output, { recursive: true });
const hash = (file) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");
function tree(directory) {
  return Object.fromEntries(
    fs
      .readdirSync(directory, { recursive: true })
      .sort()
      .filter((name) => fs.statSync(path.join(directory, name)).isFile())
      .map((name) => [name, hash(path.join(directory, name))]),
  );
}
const nativeEnvironment = Object.fromEntries(
  ["NAPI_RS_NATIVE_LIBRARY_PATH", "NAPI_RS_FORCE_WASI"].map((name) => [
    name,
    { wasPresent: process.env[name] !== undefined, effective: null },
  ]),
);
for (const name of Object.keys(nativeEnvironment)) delete process.env[name];
const commands = [];
function run(program, args, cwd, name, extra = {}) {
  name = String(commands.length).padStart(4, "0") + "-" + name;
  const startedUTC = new Date().toISOString();
  const result = spawnSync(program, args, {
    cwd,
    env: { ...process.env, ...extra },
    encoding: "utf8",
    maxBuffer: 128 * 1024 * 1024,
    timeout: 45 * 60_000,
  });
  fs.writeFileSync(path.join(output, name + ".log"), (result.stdout ?? "") + (result.stderr ?? ""));
  commands.push({
    program,
    args,
    cwd,
    name,
    startedUTC,
    finishedUTC: new Date().toISOString(),
    status: result.status,
    error: result.error?.message ?? null,
  });
  fs.writeFileSync(
    path.join(output, "prepare-status.json"),
    JSON.stringify({ base: BASE, head: HEAD, complete: false, commands }, null, 2) + "\n",
  );
  assert.ifError(result.error);
  assert.equal(result.status, 0, `${name}: ${result.stderr?.slice(-2000)}`);
  return result.stdout.trim();
}
const git = (args, cwd = workspace) =>
  run(
    "git",
    args,
    cwd,
    "git-" + createHash("sha256").update(args.join("\0")).digest("hex").slice(0, 12),
  );
const source = {};
const projects = JSON.parse(
  run("pnpm", ["list", "-r", "--depth", "-1", "--json"], workspace, "workspace-projects"),
);
for (const [role, ref] of [
  ["base", BASE],
  ["head", HEAD],
]) {
  const root = path.join(output, "source-" + role);
  git(["worktree", "add", "--detach", root, ref]);
  for (const folder of [workspace, ...projects.map((project) => project.path)]) {
    const relative = path.relative(workspace, folder);
    assert.ok(!relative.startsWith("..") && !path.isAbsolute(relative));
    const modules = path.join(folder, "node_modules"),
      target = path.join(root, relative, "node_modules");
    if (fs.existsSync(modules) && !fs.existsSync(target)) fs.symlinkSync(modules, target, "dir");
  }
  assert.equal(git(["status", "--porcelain", "--untracked-files=no"], root), "");
  source[role] = { root, ref, tree: git(["rev-parse", "HEAD^{tree}"], root) };
}
assert.equal(
  git([
    "diff",
    "--name-only",
    HEAD,
    "HEAD",
    "--",
    "npm/native",
    "crates",
    "Cargo.toml",
    "Cargo.lock",
  ]),
  "",
);
const nativeRoot = path.join(source.head.root, "npm/native");
const nativeTarget = path.join(output, "native-target");
assert.ok(!fs.existsSync(nativeTarget));
run(
  process.execPath,
  ["scripts/build-local.mts", "--release"],
  nativeRoot,
  "native-release-build",
  { CARGO_TARGET_DIR: nativeTarget },
);
const bindings = fs.readdirSync(nativeRoot).filter((name) => /^vize-vitrine\..*\.node$/.test(name));
assert.equal(bindings.length, 1, "one locally built binding required");
const binding = bindings[0],
  binary = path.join(nativeRoot, binding),
  binaryHash = hash(binary);
fs.copyFileSync(binary, path.join(workspace, "npm/native", binding));
const nativeRequire = createRequire(import.meta.url);
const directNative = nativeRequire(binary);
const nativeToken = directNative.getNativeBuildToken();
const native = nativeRequire(path.join(nativeRoot, "index.js"));
assert.equal(native, directNative, "source loader must select the freshly built local binding");
const packScript = path.join(here, "vite-source-pair-pack.mjs");
const tarballs = {};
for (const [name, relative] of [
  ["unplugin", "npm/builder/unplugin"],
  ["cli", "npm/cli"],
]) {
  const root = path.join(workspace, relative);
  run(process.execPath, [packScript, workspace, path.join(root, "dist")], root, name + "-build");
  const destination = path.join(output, "pack-" + name);
  fs.mkdirSync(destination);
  run(
    "pnpm",
    ["pack", "--ignore-scripts", "--pack-destination", destination],
    root,
    name + "-pack",
  );
  const files = fs.readdirSync(destination).filter((file) => file.endsWith(".tgz"));
  assert.equal(files.length, 1);
  tarballs[name] = path.join(destination, files[0]);
}
const variants = {};
for (const role of ["base", "head"]) {
  const directory = path.join(output, "image-" + role);
  run(
    process.execPath,
    [packScript, workspace, directory],
    path.join(source[role].root, "npm/builder/vite"),
    "vite-" + role + "-build",
  );
  variants[role] = { directory, files: tree(directory) };
}
// This temporary native package is an explicit source image, not a published-package qualification.
const nativeImage = path.join(output, "native-package", "package");
fs.mkdirSync(nativeImage, { recursive: true });
const nativeManifest = JSON.parse(fs.readFileSync(path.join(nativeRoot, "package.json")));
for (const file of fs
  .readdirSync(nativeRoot)
  .filter((name) => name.endsWith(".js") || name.endsWith(".d.ts")))
  fs.copyFileSync(path.join(nativeRoot, file), path.join(nativeImage, file));
fs.copyFileSync(binary, path.join(nativeImage, binding));
delete nativeManifest.optionalDependencies;
delete nativeManifest.devDependencies;
delete nativeManifest.scripts;
nativeManifest.files = fs.readdirSync(nativeImage);
fs.writeFileSync(
  path.join(nativeImage, "package.json"),
  JSON.stringify(nativeManifest, null, 2) + "\n",
);
tarballs.native = path.join(output, "native-source-image.tgz");
run(
  "tar",
  ["-czf", tarballs.native, "-C", path.dirname(nativeImage), "package"],
  output,
  "native-image-pack",
);
// Materialize workspace/catalog dependency versions through pnpm's normal pack path.
const pluginRoot = path.join(workspace, "npm/builder/vite");
fs.rmSync(path.join(pluginRoot, "dist"), { recursive: true, force: true });
fs.cpSync(variants.head.directory, path.join(pluginRoot, "dist"), { recursive: true });
const pluginPack = path.join(output, "pack-vite");
fs.mkdirSync(pluginPack);
run(
  "pnpm",
  ["pack", "--ignore-scripts", "--pack-destination", pluginPack],
  pluginRoot,
  "vite-pack",
);
const pluginFiles = fs.readdirSync(pluginPack).filter((file) => file.endsWith(".tgz"));
assert.equal(pluginFiles.length, 1);
tarballs.vite = path.join(pluginPack, pluginFiles[0]);
const consumer = path.join(output, "consumer");
fs.mkdirSync(consumer);
fs.writeFileSync(
  path.join(consumer, "package.json"),
  JSON.stringify({ private: true, type: "module" }) + "\n",
);
const npm = path.join(path.dirname(process.execPath), "../lib/node_modules/npm/bin/npm-cli.js");
assert.ok(fs.existsSync(npm));
run(
  process.execPath,
  [
    npm,
    "install",
    "--save-exact",
    "--ignore-scripts",
    "--no-fund",
    "--no-audit",
    ...Object.values(tarballs),
    "vite@8.4.0",
    "vue@3.5.46",
    "@vitejs/plugin-vue@6.0.11",
    "typescript@6.0.3",
  ],
  consumer,
  "consumer-install",
);
const fixture = path.join(workspace, "tools/benchmarks/fixtures/vite-source-pair");
const fixtureInputs = JSON.parse(fs.readFileSync(path.join(fixture, "inputs.json")));
for (const [name, expected] of Object.entries(fixtureInputs.files)) {
  const stored = path.join(fixture, name + ".txt");
  assert.equal(hash(stored), expected);
  fs.copyFileSync(stored, path.join(consumer, name));
}
const consumerRequire = createRequire(path.join(consumer, "package.json"));
const installedNative = fs.realpathSync(consumerRequire.resolve("@vizejs/native"));
for (const name of ["@vizejs/vite-plugin", "@vizejs/unplugin", "vize/config"]) {
  const entry = consumerRequire.resolve(name);
  assert.equal(
    fs.realpathSync(createRequire(entry).resolve("@vizejs/native")),
    installedNative,
    name,
  );
}
const loadedNative = consumerRequire("@vizejs/native");
assert.equal(loadedNative.getNativeBuildToken(), nativeToken);
const nativeFolder = path.dirname(installedNative);
assert.equal(hash(path.join(nativeFolder, binding)), binaryHash);
assert.equal(
  loadedNative,
  consumerRequire(path.join(nativeFolder, binding)),
  "consumer loader must select the hashed local binding",
);
const vue = fs.realpathSync(consumerRequire.resolve("vue"));
assert.ok(
  !vue.includes("/node_modules/.pnpm/"),
  "the primary fixture must retain its flat Vue topology",
);
for (const role of ["base", "head"])
  assert.equal(git(["status", "--porcelain", "--untracked-files=no"], source[role].root), "");
const harness = path.join(output, "frozen-harness");
fs.mkdirSync(harness);
for (const name of fs
  .readdirSync(here)
  .filter((name) => name.startsWith("vite-source-pair-") || name === "vite_source_pair_runtime.py"))
  fs.copyFileSync(path.join(here, name), path.join(harness, name));
fs.cpSync(fixture, path.join(harness, "fixture"), { recursive: true });
const receipt = {
  scope:
    "Preparation only. Same optimized source Native image across original65a/b0d8 JS adapters; no release,physical-pnpm,Windows13795 or performance acceptance.",
  workflow: git(["rev-parse", "HEAD"]),
  source,
  variants,
  consumer,
  node: process.version,
  nativeEnvironment,
  native: {
    source: HEAD,
    binaryHash,
    binding,
    token: nativeToken,
    targetStartedEmpty: true,
    targetDir: nativeTarget,
    profile: "release",
    features: "napi,legacy",
    glue: tree(nativeImage),
    manifests: Object.fromEntries(
      ["Cargo.toml", "Cargo.lock", ".cargo/config.toml"].map((name) => {
        const file = path.join(source.head.root, name);
        return [name, fs.existsSync(file) ? hash(file) : null];
      }),
    ),
    compilerEnvironment: Object.fromEntries(
      [
        "RUSTC",
        "RUSTFLAGS",
        "CARGO_ENCODED_RUSTFLAGS",
        "RUSTC_WRAPPER",
        "RUSTC_WORKSPACE_WRAPPER",
        "CARGO_BUILD_TARGET",
      ].map((name) => [name, process.env[name] ?? null]),
    ),
  },
  tooling: {
    rustc: run("rustc", ["-Vv"], workspace, "rustc"),
    cargo: run("cargo", ["-V"], workspace, "cargo"),
    npm: run(process.execPath, [npm, "-v"], workspace, "npm"),
    pnpm: run("pnpm", ["-v"], workspace, "pnpm"),
  },
  resource: {
    platform: process.platform,
    arch: process.arch,
    cpus: os.cpus(),
    totalMemory: os.totalmem(),
    cgroup: Object.fromEntries(
      ["cpu.max", "cpu.stat", "cpuset.cpus.effective", "memory.max"].map((name) => {
        const file = path.join("/sys/fs/cgroup", name);
        return [name, fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null];
      }),
    ),
  },
  harness: tree(harness),
  fixture: tree(fixture),
  consumerLock: hash(path.join(consumer, "package-lock.json")),
  vue,
  tarballs: Object.fromEntries(
    Object.entries(tarballs).map(([name, file]) => [name, { file, sha256: hash(file) }]),
  ),
};
assert.deepEqual(
  tree(path.join(consumer, "node_modules/@vizejs/vite-plugin/dist")),
  variants.head.files,
);
fs.writeFileSync(
  path.join(output, "prepare-status.json"),
  JSON.stringify({ base: BASE, head: HEAD, complete: true, commands }, null, 2) + "\n",
);
fs.writeFileSync(path.join(output, "prepare.json"), JSON.stringify(receipt, null, 2) + "\n");
console.log(JSON.stringify({ output, source: HEAD, nativeToken, nativeBinary: binaryHash, vue }));
