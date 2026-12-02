/** Existing image replay only. No Rust, dependency installation or source repair. */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hash, inputs, record, verifyReceipt, retainSyntax } from "./contract.ts";

const temporary = process.env.RUNNER_TEMP;
assert.ok(temporary);
const evidence = path.join(temporary, "jsx-child-baseline-replay");
fs.mkdirSync(evidence, { recursive: true });
const write = (name: string, value: unknown) =>
  fs.writeFileSync(path.join(evidence, name), JSON.stringify(value, null, 2) + "\n");
const failures: string[] = [];
try {
  assert.equal(process.version, "v24.14.0");
  assert.equal(process.platform, "linux");
  assert.equal(process.arch, "x64");
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(process.env.NAPI_RS_NATIVE_LIBRARY_PATH, undefined);
  assert.equal(process.env.NAPI_RS_FORCE_WASI, undefined);
  const scripts = path.dirname(fileURLToPath(import.meta.url));
  const planBytes = fs.readFileSync(path.join(scripts, "../plan.json"));
  assert.equal(hash(planBytes), process.env.BASELINE_REPLAY_PLAN_SHA256);
  const plan: unknown = JSON.parse(planBytes.toString());
  record(plan);
  record(plan.scripts);
  record(plan.receipt);
  for (const [file, sha256] of Object.entries(plan.scripts))
    assert.equal(hash(fs.readFileSync(path.join(scripts, file))), sha256);
  write("plan.json", plan);
  const source = path.resolve("baseline-source");
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: source, maxBuffer: 16 * 1024 * 1024 })
      .toString()
      .trim();
  assert.equal(git("rev-parse", "HEAD"), plan.physicalRef);
  assert.equal(git("rev-parse", "HEAD^{tree}"), plan.sourceTree);
  assert.equal(git("rev-parse", "HEAD^2"), plan.originalRef);
  assert.equal(git("rev-parse", `${String(plan.originalRef)}^{tree}`), plan.sourceTree);
  const sourceBefore = {
    head: git("rev-parse", "HEAD"),
    tree: git("rev-parse", "HEAD^{tree}"),
    status: git("status", "--porcelain=v1"),
  };
  assert.equal(sourceBefore.status, "");
  write("source-before.json", sourceBefore);
  record(plan.locks);
  for (const [file, sha256] of Object.entries(plan.locks))
    assert.equal(hash(fs.readFileSync(path.join(source, file))), sha256);
  const token = process.env.BASELINE_REPLAY_GITHUB_TOKEN;
  assert.ok(token);
  const request = async (suffix: string) => {
    const timeoutMs = suffix ? 120_000 : 30_000;
    const statusFile = suffix ? "transport-zip.json" : "transport-api.json";
    write(statusFile, { phase: "request", timeoutMs });
    let response: Response;
    try {
      response = await fetch(
        `https://api.github.com/repos/ubugeeei-prod/vize/actions/artifacts/${String(plan.artifactId)}${suffix}`,
        {
          signal: AbortSignal.timeout(timeoutMs),
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
          },
        },
      );
    } catch (error) {
      write(statusFile, { phase: "failed", timeoutMs, error: String(error) });
      throw error;
    }
    write(statusFile, { phase: "headers", timeoutMs, status: response.status });
    assert.ok(response.ok, `artifact response status ${response.status}`);
    return response;
  };
  const metadata: unknown = await (await request("")).json();
  record(metadata);
  record(metadata.workflow_run);
  assert.equal(metadata.id, plan.artifactId);
  assert.equal(metadata.digest, `sha256:${String(plan.archiveSha256)}`);
  assert.equal(metadata.size_in_bytes, plan.archiveBytes);
  assert.equal(metadata.expired, false);
  assert.equal(metadata.workflow_run.id, plan.producerRun);
  write("producer-artifact.json", metadata);
  const archive = path.join(evidence, "baseline-artifact.zip");
  const fd = fs.openSync(archive, "wx");
  let complete = false;
  try {
    const response = await request("/zip");
    assert.ok(response.body);
    for await (const chunk of response.body) {
      let offset = 0;
      while (offset < chunk.length) {
        const written = fs.writeSync(fd, chunk, offset, chunk.length - offset);
        assert.ok(written > 0);
        offset += written;
      }
    }
    complete = true;
  } finally {
    fs.closeSync(fd);
    const persisted = fs.readFileSync(archive);
    write("download-status.json", {
      complete,
      archive,
      bytes: persisted.length,
      sha256: hash(persisted),
    });
  }
  const persisted = fs.readFileSync(archive);
  assert.equal(hash(persisted), plan.archiveSha256);
  assert.equal(persisted.length, plan.archiveBytes);
  delete process.env.BASELINE_REPLAY_GITHUB_TOKEN;
  const artifact = path.join(temporary, "jsx-child-baseline-image");
  fs.mkdirSync(artifact);
  execFileSync("unzip", ["-q", archive, "-d", artifact]);
  const receiptBytes = fs.readFileSync(path.join(artifact, "build-receipt.json"));
  assert.equal(hash(receiptBytes), plan.receiptSha256);
  const receipt = verifyReceipt(JSON.parse(receiptBytes.toString()), plan.receipt);
  record(receipt.source);
  assert.equal(receipt.source.head, plan.physicalRef);
  assert.equal(receipt.source.tree, plan.sourceTree);
  const image = fs.readFileSync(path.join(artifact, "formatter-observe.node"));
  assert.equal(hash(image), plan.receipt.imageSha256);
  assert.ok(typeof plan.receipt.token === "string");
  assert.ok(image.includes(Buffer.from(plan.receipt.token)));
  fs.copyFileSync(
    path.join(artifact, "build-receipt.json"),
    path.join(evidence, "producer-build-receipt.json"),
  );
  fs.copyFileSync(
    path.join(artifact, "cargo.stdout.bin"),
    path.join(evidence, "producer-cargo.stdout.bin"),
  );
  record(receipt.process);
  record(receipt.process.stdout);
  assert.equal(
    hash(fs.readFileSync(path.join(artifact, "cargo.stdout.bin"))),
    receipt.process.stdout.sha256,
  );
  const nativeDir = path.join(source, "npm/native"),
    imagePath = path.join(nativeDir, "vize-vitrine.linux-x64-gnu.node");
  assert.equal(fs.readdirSync(nativeDir).filter((name) => name.endsWith(".node")).length, 0);
  fs.copyFileSync(path.join(artifact, "formatter-observe.node"), imagePath);
  const require = createRequire(path.join(nativeDir, "package.json"));
  const native: unknown = require(path.join(nativeDir, "index.js"));
  record(native);
  assert.equal(typeof native.compileJsx, "function");
  assert.equal(typeof native.getNativeBuildToken, "function");
  const compile = native.compileJsx,
    buildToken = native.getNativeBuildToken;
  assert.ok(typeof compile === "function");
  assert.ok(typeof buildToken === "function");
  assert.equal(buildToken(), plan.receipt.token);
  const loaded = Object.keys(require.cache).filter((file) => file.endsWith(".node"));
  assert.equal(loaded.length, 1);
  assert.equal(fs.realpathSync(loaded[0]!), fs.realpathSync(imagePath));
  assert.equal(hash(fs.readFileSync(loaded[0]!)), plan.receipt.imageSha256);
  write("runtime-identity.json", {
    physicalRef: plan.physicalRef,
    sourceTree: plan.sourceTree,
    originalRef: plan.originalRef,
    loaded: loaded[0],
    sha256: hash(image),
    token: buildToken(),
    wrapperSha256: hash(fs.readFileSync(path.join(nativeDir, "index.js"))),
    node: process.version,
    producerProfile: receipt.emitted,
    noRustBuild: true,
  });
  const packets: unknown[] = [];
  for (const input of inputs)
    for (const jsxCompat of ["native", "babel"])
      for (const sourceMap of [false, true]) {
        const options = { lang: "jsx", jsxMode: "vdom", jsxCompat, sourceMap };
        let actual: unknown;
        try {
          actual = compile(input.source, options);
        } catch (error) {
          actual = { exception: String(error) };
        }
        record(actual);
        let syntax: unknown = null;
        if (typeof actual.code === "string") {
          const checked = spawnSync(process.execPath, ["--check", "--input-type=module"], {
            input: actual.code,
            timeout: 10_000,
            killSignal: "SIGTERM",
          });
          syntax = retainSyntax(
            evidence,
            input.id + "-" + jsxCompat + "-" + String(sourceMap),
            checked,
          );
          if (checked.error || checked.signal !== null || ![0, 1].includes(checked.status ?? -1))
            failures.push(
              input.id + "/" + jsxCompat + "/" + String(sourceMap) + ": syntax transport failure",
            );
          if (
            input.id === "already-supported-scalar" &&
            (!Array.isArray(actual.errors) || actual.errors.length !== 0 || checked.status !== 0)
          )
            failures.push(`${input.id}/${jsxCompat}/${sourceMap}: basic positive control failed`);
        } else failures.push(`${input.id}/${jsxCompat}/${sourceMap}: no complete result`);
        packets.push({
          ...input,
          sourceSha256: hash(input.source),
          options,
          actual,
          ownKeys: Object.keys(actual),
          syntax,
        });
        write("packets.json", packets);
      }
  assert.equal(packets.length, 20);
  const sourceAfter = {
    head: git("rev-parse", "HEAD"),
    tree: git("rev-parse", "HEAD^{tree}"),
    status: git("status", "--porcelain=v1"),
  };
  assert.deepEqual(sourceAfter, sourceBefore);
  write("source-after.json", sourceAfter);
  write("result.json", {
    packets: packets.length,
    sources: inputs.length,
    compatibilityModes: 2,
    mapModes: 2,
    failures,
    noRustBuild: true,
    runtimeSemanticsExecuted: false,
    kind: "original source admission packets and JavaScript syntax only; no performance, shipping or merge credit",
  });
  assert.deepEqual(failures, []);
} catch (error) {
  write("fatal.json", { error: String(error), failures });
  process.exitCode = 1;
}
