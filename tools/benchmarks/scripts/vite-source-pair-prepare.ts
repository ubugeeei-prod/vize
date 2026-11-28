import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  BASE,
  HEAD,
  Preparation,
  environment,
  hmrOracleOwners,
} from "./vite-source-pair-prepare-source.ts";
import {
  array,
  hash,
  native as checkedNative,
  object,
  read,
  string,
  tree,
  write,
  type Source,
  type Variant,
} from "./vite-source-pair-data.ts";
import { Interrupted } from "./vite-source-pair-runtime.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const workspace = path.resolve(here, "../../..");
const output = path.resolve(environment("VIZE_SOURCE_PAIR_OUTPUT"));
assert.equal(process.env.GITHUB_ACTIONS, "true", "prepare only in the isolated Actions job");
assert.equal(process.platform, "linux");
assert.equal(process.version, "v24.14.0");
assert.ok(!fs.existsSync(output), "never replace qualification evidence");
fs.mkdirSync(output, { recursive: true });
const nativeEnvironment = Object.fromEntries(
  ["NAPI_RS_NATIVE_LIBRARY_PATH", "NAPI_RS_FORCE_WASI"].map((name) => [
    name,
    { wasPresent: process.env[name] !== undefined, effective: null },
  ]),
);
for (const name of Object.keys(nativeEnvironment)) delete process.env[name];
const preparation = new Preparation(output, workspace);
const run = preparation.run.bind(preparation),
  git = preparation.git.bind(preparation);
try {
  const source: Record<string, Source> = {};
  const projectJson: unknown = JSON.parse(
    await run("pnpm", ["list", "-r", "--depth", "-1", "--json"], workspace, "workspace-projects"),
  );
  const projects = array(projectJson).map((project) => string(object(project).path));
  for (const [role, ref] of [
    ["base", BASE],
    ["head", HEAD],
  ]) {
    const root = path.join(output, "source-" + role);
    await git(["worktree", "add", "--detach", root, ref]);
    for (const folder of [workspace, ...projects]) {
      const relative = path.relative(workspace, folder);
      assert.ok(!relative.startsWith("..") && !path.isAbsolute(relative));
      const modules = path.join(folder, "node_modules"),
        target = path.join(root, relative, "node_modules");
      if (fs.existsSync(modules) && !fs.existsSync(target)) fs.symlinkSync(modules, target, "dir");
    }
    assert.equal(await git(["status", "--porcelain", "--untracked-files=no"], root), "");
    source[role] = { root, ref, tree: await git(["rev-parse", "HEAD^{tree}"], root) };
  }
  assert.equal(
    await git([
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
  await run(
    process.execPath,
    ["scripts/build-local.mts", "--release"],
    nativeRoot,
    "native-release-build",
    { CARGO_TARGET_DIR: nativeTarget },
  );
  const bindings = fs
    .readdirSync(nativeRoot)
    .filter((name) => /^vize-vitrine\..*\.node$/.test(name));
  assert.equal(bindings.length, 1, "one locally built binding required");
  const binding = bindings[0],
    binary = path.join(nativeRoot, binding),
    binaryHash = hash(binary);
  fs.copyFileSync(binary, path.join(workspace, "npm/native", binding));
  const nativeRequire = createRequire(import.meta.url);
  const directValue: unknown = nativeRequire(binary);
  const directNative = checkedNative(directValue);
  const nativeToken = directNative.getNativeBuildToken();
  const native: unknown = nativeRequire(path.join(nativeRoot, "index.js"));
  assert.equal(native, directNative, "source loader must select the freshly built local binding");
  const packScript = path.join(here, "vite-source-pair-pack.ts");
  const tarballs: Record<string, string> = {};
  for (const [name, relative] of [
    ["unplugin", "npm/builder/unplugin"],
    ["cli", "npm/cli"],
  ]) {
    const root = path.join(workspace, relative);
    await run(
      process.execPath,
      [packScript, workspace, path.join(root, "dist")],
      root,
      name + "-build",
    );
    const destination = path.join(output, "pack-" + name);
    fs.mkdirSync(destination);
    await run(
      "pnpm",
      ["pack", "--ignore-scripts", "--pack-destination", destination],
      root,
      name + "-pack",
    );
    const files = fs.readdirSync(destination).filter((file) => file.endsWith(".tgz"));
    assert.equal(files.length, 1);
    tarballs[name] = path.join(destination, files[0]);
  }
  const variants: Record<string, Variant> = {};
  for (const role of ["base", "head"]) {
    const directory = path.join(output, "image-" + role);
    await run(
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
  const nativeManifest = object(read(path.join(nativeRoot, "package.json")));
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
  await run(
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
  await run(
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
  await run(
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
  const fixtureInputs = object(read(path.join(fixture, "inputs.json")));
  const execution: Record<string, string> = {};
  for (const [name, expected] of Object.entries(object(fixtureInputs.files))) {
    const stored = path.join(
      fixture,
      name.endsWith(".ts") && name !== "vite.config.ts" ? name : name + ".txt",
    );
    assert.equal(hash(stored), expected);
    fs.copyFileSync(stored, path.join(consumer, name));
    execution[name] = hash(path.join(consumer, name));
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
  const loadedValue: unknown = consumerRequire("@vizejs/native");
  const loadedNative = checkedNative(loadedValue);
  assert.equal(loadedNative.getNativeBuildToken(), nativeToken);
  const nativeFolder = path.dirname(installedNative);
  assert.equal(hash(path.join(nativeFolder, binding)), binaryHash);
  assert.equal(
    loadedNative,
    checkedNative(consumerRequire(path.join(nativeFolder, binding))),
    "consumer loader must select the hashed local binding",
  );
  const vue = fs.realpathSync(consumerRequire.resolve("vue"));
  assert.ok(
    !vue.includes("/node_modules/.pnpm/"),
    "the primary fixture must retain its flat Vue topology",
  );
  for (const role of ["base", "head"])
    assert.equal(
      await git(["status", "--porcelain", "--untracked-files=no"], source[role].root),
      "",
    );
  const harness = path.join(output, "frozen-harness");
  const harnessScripts = path.join(harness, "scripts");
  fs.mkdirSync(harnessScripts, { recursive: true });
  for (const name of fs
    .readdirSync(here)
    .filter((name) => name.startsWith("vite-source-pair-") && name.endsWith(".ts")))
    fs.copyFileSync(path.join(here, name), path.join(harnessScripts, name));
  fs.cpSync(fixture, path.join(harness, "fixtures/vite-source-pair"), { recursive: true });
  fs.symlinkSync(path.join(consumer, "node_modules"), path.join(harness, "node_modules"), "dir");
  const oracleDirectory = path.dirname(consumerRequire.resolve("typescript/package.json"));
  const receipt = {
    scope:
      "Preparation only. Same optimized source Native image across original65a/b0d8 JS adapters; no release,physical-pnpm,Windows13795 or performance acceptance.",
    workflow: await git(["rev-parse", "HEAD"]),
    source,
    hmrOracleOwners: await hmrOracleOwners(preparation, source.head.root),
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
      rustc: await run("rustc", ["-Vv"], workspace, "rustc"),
      cargo: await run("cargo", ["-V"], workspace, "cargo"),
      npm: await run(process.execPath, [npm, "-v"], workspace, "npm"),
      pnpm: await run("pnpm", ["-v"], workspace, "pnpm"),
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
    execution,
    nativeInstalled: { directory: nativeFolder, files: tree(nativeFolder) },
    oracle: { directory: oracleDirectory, files: tree(oracleDirectory) },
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
  preparation.save(true);
  write(path.join(output, "prepare.json"), receipt);
  console.log(JSON.stringify({ output, source: HEAD, nativeToken, nativeBinary: binaryHash, vue }));
} catch (error: unknown) {
  if (error instanceof Interrupted) process.exitCode = error.exitCode;
  else process.exitCode = 1;
  throw error;
} finally {
  await preparation.runtime.close();
}
