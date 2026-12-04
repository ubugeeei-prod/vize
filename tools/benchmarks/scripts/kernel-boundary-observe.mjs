import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path, { posix } from "node:path";
import { pathToFileURL } from "node:url";

// Diagnostic campaign only. Every refusal remains a refusal; repetitions are
// retained observations, never retries that replace an unsuccessful capture.
const BASE = "70d043ca33307ce285157ed39a3f9ddc9bd62e4f";
const HEAD = "0ee5f3261e52731974c72257cd541fe80e0d5d2f";
const TEST = "tests/tooling/davinci-canonical-corpus-native-walk.test.mjs";
const ORIGINAL = "tests/tooling/fixtures/canonical_corpus_collector_original.rs";
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const root = process.cwd();
const output = path.join(root, "kernel-boundary-observations");
fs.mkdirSync(output, { recursive: true });
const json = (file, value) =>
  fs.writeFileSync(path.join(output, file), JSON.stringify(value) + "\n", { flag: "wx" });
function execute(command, args, cwd, name) {
  const result = spawnSync(command, args, { cwd, encoding: null, maxBuffer: 64 << 20 });
  for (const key of ["stdout", "stderr"])
    fs.writeFileSync(path.join(output, `${name}.${key}`), result[key] ?? Buffer.alloc(0), {
      flag: "wx",
    });
  json(`${name}.process.json`, {
    command,
    args,
    cwd,
    status: result.status,
    signal: result.signal,
    error: result.error?.message,
  });
  return result;
}
function git(cwd, args) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}
function errorObject(error) {
  return {
    name: error.name,
    message: error.message,
    code: error.code,
    errno: error.errno,
    syscall: error.syscall,
    path: error.path,
    actual: error.actual,
    expected: error.expected,
    stack: error.stack,
  };
}
json("host.json", {
  platform: process.platform,
  arch: process.arch,
  node: process.version,
  versions: process.versions,
  release: os.release(),
  cpus: os.cpus(),
  cwd: root,
  tmpdir: os.tmpdir(),
  realTmpdir: fs.realpathSync(os.tmpdir()),
  env: Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      /^(GITHUB_(RUN_ID|RUN_ATTEMPT|WORKFLOW_SHA)|RUNNER_(OS|ARCH|NAME|TEMP)|RUSTUP_TOOLCHAIN|TMPDIR)$/u.test(
        key,
      ),
    ),
  ),
  mountinfo: fs.readFileSync("/proc/self/mountinfo", "utf8"),
});
execute("rustc", ["-vV"], root, "rustc");
const summaries = [];
json("campaign.json", {
  kind: "diagnostic-only",
  base: BASE,
  head: HEAD,
  driver: git(path.join(root, "driver"), ["rev-parse", "HEAD"]),
  scriptSha256: hash(fs.readFileSync(new URL(import.meta.url))),
  rootsPerSide: 12,
});
for (const [side, revision] of [
  ["base", BASE],
  ["head", HEAD],
]) {
  const source = path.join(root, side);
  assert.equal(git(source, ["rev-parse", "HEAD"]), revision);
  assert.equal(git(source, ["status", "--porcelain", "--untracked-files=all"]), "");
  const testBytes = fs.readFileSync(path.join(source, TEST));
  const originalBytes = fs.readFileSync(path.join(source, ORIGINAL));
  const nativeModule = "tools/support/compat/github/canonical-corpus-native-walk.ts";
  const logicalModule = "tools/support/compat/github/canonical-corpus-logical-walk.ts";
  const files = [TEST, ORIGINAL, nativeModule, logicalModule].map((file) => ({
    file,
    sha256: hash(fs.readFileSync(path.join(source, file))),
    blob: git(source, ["rev-parse", `${revision}:${file}`]),
  }));
  json(`${side}-source.json`, { revision, tree: git(source, ["rev-parse", "HEAD^{tree}"]), files });
  for (const file of [TEST, ORIGINAL, nativeModule, logicalModule])
    fs.writeFileSync(
      path.join(output, `${side}-${path.basename(file)}.source`),
      fs.readFileSync(path.join(source, file)),
      { flag: "wx" },
    );
  const unchanged = execute(
    "strace",
    [
      "-ff",
      "-ttt",
      "-s",
      "4096",
      "-e",
      "trace=file",
      "-o",
      path.join(output, `${side}-test.strace`),
      process.execPath,
      "--test",
      TEST,
    ],
    source,
    `${side}-unchanged-test`,
  );
  const native = await import(pathToFileURL(path.join(source, nativeModule)));
  const logical = await import(pathToFileURL(path.join(source, logicalModule)));
  const inventory = await import(
    pathToFileURL(path.join(source, "tools/support/compat/github/canonical-corpus-inventory.mjs"))
  );
  const fixtureBodies = testBytes
    .toString("utf8")
    .match(/function fixture\(root\) \{[\s\S]*?\n\}\n(?=\nawait test)/gu);
  assert.equal(fixtureBodies?.length, 1, "exact owning fixture constructor");
  const fixture = Function(
    "gitObjectId",
    "cycleOwner",
    "posix",
    "mkdirSync",
    "join",
    "symlinkSync",
    "writeFileSync",
    `${fixtureBodies[0]}; return fixture;`,
  )(
    inventory.gitObjectId,
    logical.cycleOwner,
    posix,
    fs.mkdirSync,
    path.join,
    fs.symlinkSync,
    fs.writeFileSync,
  );
  const { body, harness } = native.collectorHarness(originalBytes);
  assert.equal(Buffer.byteLength(body), 778);
  const build = fs.mkdtempSync(path.join(os.tmpdir(), `canonical-${side}-build-`));
  fs.writeFileSync(path.join(build, "original.rs"), harness);
  const compile = execute(
    "rustc",
    ["--edition=2024", path.join(build, "original.rs"), "-o", path.join(build, "original")],
    source,
    `${side}-compile`,
  );
  assert.equal(compile.status, 0);
  for (let observation = 0; observation < 12; observation += 1) {
    const name = `${side}-${String(observation).padStart(2, "0")}`;
    const temporary = fs.mkdtempSync(path.join(os.tmpdir(), `canonical-${name}-`));
    const fixtureRoot = path.join(temporary, "shape");
    fs.mkdirSync(fixtureRoot);
    try {
      const { nodes, children } = fixture(fixtureRoot);
      const original = execute(
        path.join(build, "original"),
        [fixtureRoot],
        source,
        `${name}-native`,
      );
      assert.equal(original.status, 0);
      let raw;
      let captured;
      let failure;
      try {
        captured = native.collectNativePhysical(fixtureRoot, nodes, children, (value) => {
          raw = value;
          json(`${name}-raw.json`, value);
        });
        assert.deepEqual(
          native.parseNativeVector(original.stdout),
          captured.files.map(([file]) => file),
        );
      } catch (error) {
        failure = errorObject(error);
      }
      // Follow-up probes remain separate diagnostics and cannot rewrite raw.
      const probes = (raw?.rejected ?? []).flatMap((entry) => {
        const full = path.join(fixtureRoot, entry.path);
        return Array.from({ length: 3 }, (_, probe) => {
          try {
            const stat = fs.statSync(full);
            return {
              entry,
              probe,
              directory: stat.isDirectory(),
              file: stat.isFile(),
              size: stat.size,
            };
          } catch (error) {
            return { entry, probe, error: errorObject(error) };
          }
        });
      });
      const summary = {
        side,
        revision,
        observation,
        temporary,
        fixtureRoot,
        realRoot: fs.realpathSync(fixtureRoot),
        originalVectorSha256: hash(original.stdout),
        files: captured?.files.length,
        boundary: captured?.boundary,
        failure,
        probes,
      };
      json(`${name}-result.json`, summary);
      summaries.push(summary);
    } finally {
      fs.rmSync(temporary, { recursive: true });
    }
  }
  fs.rmSync(build, { recursive: true });
  summaries.push({ side, unchangedTestStatus: unchanged.status });
}
json("summary.json", summaries);
console.log(
  JSON.stringify(
    summaries.map(({ side, observation, files, boundary, failure, unchangedTestStatus }) => ({
      side,
      observation,
      files,
      boundary: boundary && {
        firstRejected: boundary.firstRejected,
        rejected: boundary.rejected.length,
      },
      failure: failure?.message,
      unchangedTestStatus,
    })),
  ),
);
