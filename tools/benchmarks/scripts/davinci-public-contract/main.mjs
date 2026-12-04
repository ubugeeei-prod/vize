// Branch-only observer. Every product import executes in a new public install.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import {
  contained, exactVersion, publicBundleTest, publicLoaderTest, refuseOverrides,
  sha256, sourcePins, validateInputManifest, verifyIntegrity,
} from "./contract.mjs";

const directory = path.dirname(fileURLToPath(import.meta.url));
const fixtureRoot = path.join(directory, "fixtures");
const [versionInput, sourceSha, releaseSha, outputInput] = process.argv.slice(2);
const version = exactVersion(versionInput);
assert.match(sourceSha ?? "", /^[0-9a-f]{40}$/);
assert.match(releaseSha ?? "", /^[0-9a-f]{40}$/);
assert.equal(process.argv.length, 6);
refuseOverrides(process.env);
assert.equal(process.version, "v24.14.0");
assert.equal(process.platform, "linux");
assert.equal(process.arch, "x64");
const output = path.resolve(outputInput);
assert(!fs.existsSync(output), "observation directory must be new");
fs.mkdirSync(output, { recursive: true });
const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-public-contract-")));
assert(!contained(path.resolve(directory, "../../../.."), project));
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  ["PATH", "TMPDIR", "TEMP", "TMP", "SystemRoot"].includes(key)));
Object.assign(env, { CI: "true", NO_COLOR: "1" });
const commands = [];
const receipt = {
  schema: "vize.davinci-public-contract.observation", version: 1,
  requestedVersion: version, sourceSha, releaseSha, sourcePins, project,
  driverSha: process.env.GITHUB_SHA ?? null,
  runId: process.env.GITHUB_RUN_ID ?? null, runAttempt: process.env.GITHUB_RUN_ATTEMPT ?? null,
  host: { platform: process.platform, architecture: process.arch, node: process.version,
    versions: process.versions, os: os.release(), cpus: os.cpus().length },
  state: "started", commands, packages: [],
  limits: ["One Linux x64 public consumer; no latency, allocation, stack, 500 ms or complete-Davinci claim."],
};
const write = (name, value) => fs.writeFileSync(path.join(output, name),
  JSON.stringify(value, null, 2) + "\n");
const retain = () => write("observation.json", receipt);
retain();

function run(name, command, argv, cwd = project, allowed = [0]) {
  const result = spawnSync(command, argv, {
    cwd, env, encoding: null, maxBuffer: 128 * 1024 * 1024, timeout: 360_000,
  });
  const stdout = result.stdout ?? Buffer.alloc(0), stderr = result.stderr ?? Buffer.alloc(0);
  fs.writeFileSync(path.join(output, `${name}.stdout`), stdout);
  fs.writeFileSync(path.join(output, `${name}.stderr`), stderr);
  commands.push({ name, command, argv, cwd, status: result.status, signal: result.signal,
    error: result.error?.message ?? null, stdoutSha256: sha256(stdout), stderrSha256: sha256(stderr) });
  retain();
  assert.equal(result.error, undefined, name);
  assert.equal(result.signal, null, name);
  assert(allowed.includes(result.status), `${name}: exit ${result.status}; see retained raw streams`);
  return stdout;
}

async function json(url, filename) {
  const headers = { accept: "application/json", "user-agent": "vize-public-contract" };
  if (new URL(url).hostname === "api.github.com" && process.env.GH_TOKEN)
    headers.authorization = `Bearer ${process.env.GH_TOKEN}`;
  const response = await fetch(url, {
    headers,
  });
  assert.equal(response.status, 200, url);
  const text = await response.text();
  fs.writeFileSync(path.join(output, filename), text + "\n");
  return JSON.parse(text);
}

function stageInput(relative, destination = path.join(project, relative)) {
  const bytes = fs.readFileSync(path.join(fixtureRoot, relative));
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(destination, bytes);
  return bytes;
}

try {
  const manifest = JSON.parse(fs.readFileSync(path.join(directory, "inputs.json"), "utf8"));
  validateInputManifest(manifest, (relative) => fs.readFileSync(path.join(fixtureRoot, relative)));
  receipt.inputManifestSha256 = sha256(fs.readFileSync(path.join(directory, "inputs.json")));
  write("input-manifest.json", manifest);
  const github = "https://api.github.com/repos/ubugeeei-prod/vize";
  const tag = await json(`${github}/commits/v${version}`, "release-tag-commit.json");
  assert.equal(tag.sha, releaseSha);
  assert.deepEqual(tag.parents.map((parent) => parent.sha), [sourceSha]);
  const tree = await json(`${github}/git/trees/${sourceSha}?recursive=1`, "release-source-tree.json");
  assert.equal(tree.truncated, false, "complete released source tree required");
  const sourceEntries = new Map(tree.tree.map((entry) => [entry.path, entry]));
  assert.equal(sourceEntries.get("tests/_fixtures/tsrx")?.sha, sourcePins.tsrxTree);
  for (const entry of manifest.files) {
    // These are historical producer tests, not inputs loaded by the public CLI.
    if (entry.path.startsWith("crates/vize/src/commands/lint/tests/")) continue;
    assert.equal(sourceEntries.get(entry.path)?.sha, entry.blob,
      `released source input drift: ${entry.path}`);
  }
  const requested = {
    vize: version, "@vizejs/native": version, "@vizejs/rspack-plugin": version,
    "@rspack/core": "2.3.1", "@jridgewell/trace-mapping": "0.3.31", vue: "3.5.35",
  };
  fs.writeFileSync(path.join(project, "package.json"), JSON.stringify({
    name: "vize-public-contract-consumer", private: true, type: "module", dependencies: requested,
  }, null, 2) + "\n");
  for (const name of ["user", "global"]) fs.writeFileSync(path.join(project, `${name}.npmrc`), "");
  const npmArgs = [
    "--registry=https://registry.npmjs.org", `--cache=${path.join(project, "npm-cache")}`,
    `--userconfig=${path.join(project, "user.npmrc")}`, `--globalconfig=${path.join(project, "global.npmrc")}`,
  ];
  run("npm-version", "npm", ["--version"]);
  run("npm-install", "npm", ["install", "--no-audit", "--no-fund", ...npmArgs]);
  const lockBytes = fs.readFileSync(path.join(project, "package-lock.json"));
  const lock = JSON.parse(lockBytes);
  fs.writeFileSync(path.join(output, "package-lock.json"), lockBytes);
  receipt.lockSha256 = sha256(lockBytes);
  run("npm-installed-graph", "npm", ["ls", "--all", "--json", ...npmArgs]);
  const nodeModules = fs.realpathSync(path.join(project, "node_modules"));
  for (const [name, expectedVersion] of Object.entries(requested)) {
    const installed = JSON.parse(fs.readFileSync(path.join(nodeModules, name, "package.json"), "utf8"));
    assert.equal(installed.version, expectedVersion, `${name}: exact direct public dependency`);
  }
  for (const [relative, entry] of Object.entries(lock.packages)) {
    if (!relative.startsWith("node_modules/")) continue;
    const installed = path.join(project, relative);
    if (!fs.existsSync(path.join(installed, "package.json"))) continue;
    assert(contained(nodeModules, fs.realpathSync(installed)), "public dependency is a workspace link");
    const metadata = JSON.parse(fs.readFileSync(path.join(installed, "package.json"), "utf8"));
    if (!(metadata.name === "vize" || metadata.name.startsWith("@vizejs/"))) continue;
    assert.equal(metadata.version, version, `${metadata.name}: public package version`);
    assert.equal(entry.version, version);
    assert.equal(entry.link, undefined);
    assert.match(entry.resolved, /^https:\/\/registry\.npmjs\.org\//);
    const label = metadata.name.replaceAll(/[^a-zA-Z0-9_-]/g, "_");
    const published = await json(`https://registry.npmjs.org/${encodeURIComponent(metadata.name)}/${version}`,
      `registry-${label}.json`);
    assert.equal(published.name, metadata.name);
    assert.equal(published.version, version);
    assert.equal(published.dist.integrity, entry.integrity);
    assert.equal(published.dist.tarball, entry.resolved);
    if (published.gitHead) assert.equal(published.gitHead, releaseSha);
    const response = await fetch(published.dist.tarball);
    assert.equal(response.status, 200);
    const archive = Buffer.from(await response.arrayBuffer());
    verifyIntegrity(archive, published.dist.integrity);
    const tarball = path.join(output, `public-${label}.tgz`);
    fs.writeFileSync(tarball, archive);
    receipt.packages.push({ name: metadata.name, version, installed,
      resolved: entry.resolved, integrity: entry.integrity, tarball,
      tarballSha256: sha256(archive), tarballBytes: archive.length, images: [] });
    retain();
  }
  for (const name of ["vize", "@vizejs/native", "@vizejs/rspack-plugin"])
    assert(receipt.packages.some((entry) => entry.name === name));
  for (const entry of manifest.files.filter((entry) => entry.path.startsWith("tests/_fixtures/tsrx/")))
    stageInput(entry.path);
  const loaderPath = "npm/builder/rspack/src/loader/tsrx-loader.test.ts";
  const bundlePath = "npm/builder/rspack/src/tsrx.test.ts";
  const loader = path.join(project, loaderPath.replace(".test.ts", ".public.test.ts"));
  const bundle = path.join(project, bundlePath.replace(".test.ts", ".public.test.ts"));
  for (const [relative, destination, adapt] of [
    [loaderPath, loader, publicLoaderTest], [bundlePath, bundle, publicBundleTest],
  ]) {
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    const text = adapt(fs.readFileSync(path.join(fixtureRoot, relative)));
    fs.writeFileSync(destination, text);
    fs.writeFileSync(path.join(output, path.basename(destination)), text);
  }
  for (const name of ["native-receipt.cjs", "cli.mjs"])
    fs.copyFileSync(path.join(directory, name), path.join(project, name));
  run("native-receipt", process.execPath,
    [path.join(project, "native-receipt.cjs"), path.join(output, "native-receipt.json")]);
  const native = JSON.parse(fs.readFileSync(path.join(output, "native-receipt.json"), "utf8"));
  for (const image of native.images) {
    const absolute = fs.realpathSync(path.join(project, image.path));
    assert(contained(nodeModules, absolute));
    const owner = receipt.packages.filter((entry) => contained(entry.installed, absolute))
      .sort((a, b) => b.installed.length - a.installed.length)[0];
    assert(owner, "native image must belong to a verified public archive");
    const member = `package/${path.relative(owner.installed, absolute).split(path.sep).join("/")}`;
    const bytes = run("native-image-archive", "tar", ["-xOf", owner.tarball, member]);
    assert.equal(sha256(bytes), image.sha256, "loaded addon differs from public tarball");
    assert.equal(bytes.length, image.bytes);
    owner.images.push({ member, ...image });
  }
  run("public-cli-version", process.execPath,
    [path.join(project, "node_modules/vize/bin/vize"), "--version"]);
  assert.equal(fs.readFileSync(path.join(output, "public-cli-version.stdout"), "utf8").trim(),
    `vize ${version}`);
  const tsrxTests = run("public-tsrx-contract", process.execPath,
    ["--test", "--test-reporter=tap", loader, bundle]).toString("utf8");
  for (const [name, expected] of [["tests", 9], ["pass", 9], ["fail", 0],
    ["cancelled", 0], ["skipped", 0], ["todo", 0]])
    assert.match(tsrxTests, new RegExp(`^# ${name} ${expected}$`, "m"));
  receipt.tsrxTestAccounting = { tests: 9, passed: 9, failed: 0, skipped: 0 };
  run("public-cli-fix-contract", process.execPath, [path.join(project, "cli.mjs"), fixtureRoot, output]);
  receipt.state = "passed";
} catch (error) {
  receipt.state = "failed";
  receipt.failure = error instanceof Error ? { name: error.name, message: error.message,
    stack: error.stack } : { message: String(error) };
  process.exitCode = 1;
} finally {
  retain();
  console.log(JSON.stringify({ state: receipt.state, output, version, sourceSha, releaseSha,
    commands: commands.length, failure: receipt.failure?.message ?? null }));
}
