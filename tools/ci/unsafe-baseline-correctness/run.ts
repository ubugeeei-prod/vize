import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import {
  sha,
  read,
  fileManifest,
  capturePkl,
  recheckPkl,
  verifyCli,
  coverageImage,
} from "./custody.ts";

const source = process.env.UNSAFE_BASELINE_SOURCE;
const mode = process.env.UNSAFE_BASELINE_MODE;
const root = process.cwd();
assert.ok(
  source === "9be6799ade47abf2a2e43de2dd540c8b44f8f92d" ||
    source === "2ff622f13cb3d10624aee6c3e0556cc20834db8c",
);
assert.ok(mode === "vue" || mode === "coverage");
const out = path.join(root, "baseline-correctness", mode);
fs.mkdirSync(out, { recursive: true });
const json = (name: string, value: unknown) =>
  fs.writeFileSync(path.join(out, name), JSON.stringify(value, null, 2) + "\n");
assert.equal(read("git", ["rev-parse", "HEAD"]), source);
const driverRoot = path.resolve(import.meta.dirname, "../../..");
assert.equal(read("git", ["-C", driverRoot, "rev-parse", "HEAD"]), process.env.GITHUB_SHA);
assert.equal(read("git", ["-C", driverRoot, "status", "--porcelain", "--untracked-files=no"]), "");
assert.equal(read("git", ["status", "--porcelain", "--untracked-files=no"]), "");
assert.equal(process.version, "v24.14.0");
assert.ok(read("rustc", ["--version"]).startsWith("rustc 1.100.1 "));
assert.equal(process.env.UPDATE_SNAPSHOTS, undefined);
const protectedPaths = read("git", [
  "ls-files",
  "-z",
  "Cargo.toml",
  "Cargo.lock",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "package.json",
  ".cargo",
  "crates",
  "davinci",
  "upstream",
  "tests/_fixtures",
  "tests/_helpers",
  "tests/snapshots",
  "tests/tooling",
  "tests/differential",
  "tests/fixtures",
  "tests/expected",
  "tests/package.json",
  "tests/vize_test_runner",
  "tools/ci/commands/github",
  ".github/actions/check-vue-parity",
  ".github/actions/setup-wild-http-recovery",
  ".github/actions/setup-rust-sticky-cache",
])
  .split("\0")
  .filter(Boolean);
const manifest = () => fileManifest(protectedPaths);
const before = manifest();
json("input-files.json", before);
json("gitlinks-before.json", {
  index: read("git", ["ls-files", "--stage", "tests/_fixtures/_git"]),
  status: read("git", ["submodule", "status", "--recursive"]),
});
fs.cpSync(import.meta.dirname, path.join(out, "producer"), { recursive: true });
const receipts: unknown[] = [];
const environment = {
  source,
  producer: process.env.GITHUB_SHA,
  mode,
  node: process.version,
  rustc: read("rustc", ["--version", "--verbose"]),
  cargo: read("cargo", ["--version"]),
  flags: {
    RUSTFLAGS: process.env.RUSTFLAGS,
    RUSTUP_TOOLCHAIN: process.env.RUSTUP_TOOLCHAIN,
    RAYON_NUM_THREADS: process.env.RAYON_NUM_THREADS,
    GOMAXPROCS: process.env.GOMAXPROCS,
    NODE_OPTIONS: process.env.NODE_OPTIONS,
  },
  observer: {
    file: import.meta.filename,
    sha256: sha(fs.readFileSync(import.meta.filename)),
    correctness_only: true,
  },
};
json("environment.json", environment);
function run(label: string, command: string, args: string[], env = process.env) {
  const stdout = fs.openSync(path.join(out, `${label}.stdout`), "wx");
  const stderr = fs.openSync(path.join(out, `${label}.stderr`), "wx");
  let result;
  try {
    result = spawnSync(command, args, { cwd: root, env, stdio: ["ignore", stdout, stderr] });
  } finally {
    fs.closeSync(stdout);
    fs.closeSync(stderr);
  }
  const receipt = {
    label,
    command,
    args,
    status: result.status,
    signal: result.signal,
    error: result.error?.message ?? null,
    stdout_sha256: sha(fs.readFileSync(path.join(out, `${label}.stdout`))),
    stderr_sha256: sha(fs.readFileSync(path.join(out, `${label}.stderr`))),
  };
  receipts.push(receipt);
  json("commands.json", receipts);
  console.log(JSON.stringify(receipt));
  return result.status === 0 && result.signal === null && result.error === undefined;
}
let passed = true;
try {
  if (mode === "coverage") {
    capturePkl(root, protectedPaths, out);
    passed =
      run("coverage-original", "node", ["tools/ci/commands/github/write-coverage-summary.ts"]) &&
      passed;
    passed =
      run("coverage-full-diffs", "cargo", [
        "run",
        "--profile",
        "ci",
        "-p",
        "vize_test_runner",
        "--bin",
        "coverage",
        "--",
        "-vv",
      ]) && passed;
    passed =
      run("coverage-custody-controls", "node", [
        "--test",
        "--test-concurrency=1",
        "tests/tooling/github-coverage-summary.test.ts",
      ]) && passed;
    json("coverage-image.json", coverageImage(root, source));
  } else {
    passed =
      run("hydrate", "bash", [
        ".github/actions/check-vue-parity/scripts/hydrate-fixtures-and-install-js-dependencies.sh",
      ]) && passed;
    passed =
      run("build", "bash", [".github/actions/check-vue-parity/scripts/build-vize-cli.sh"]) &&
      passed;
    const binary = path.join(root, "target/ci/vize");
    assert.ok(fs.statSync(binary).isFile());
    const identity = await verifyCli(root, source);
    json("actual-cli.json", identity);
    const require = createRequire(path.join(root, "tests/package.json"));
    const providers = ["vue", "vue-tsc", "typescript", "@vue/compiler-sfc", "vue-router"].map(
      (name) => {
        const file = require.resolve(`${name}/package.json`);
        const bytes = fs.readFileSync(file);
        return {
          name,
          path: fs.realpathSync(file),
          sha256: sha(bytes),
          package: JSON.parse(bytes.toString("utf8")) as unknown,
        };
      },
    );
    const native = path.join(root, "node_modules/@typescript/typescript-linux-x64/lib/tsc");
    const nativePackage = JSON.parse(
      fs.readFileSync(path.join(path.dirname(native), "../package.json"), "utf8"),
    ) as { version: string };
    assert.equal(nativePackage.version, "7.0.2");
    json("providers.json", {
      providers,
      native: {
        path: fs.realpathSync(native),
        sha256: sha(fs.readFileSync(native)),
        version: nativePackage.version,
      },
      gitlinks: read("git", ["submodule", "status", "--recursive"]),
    });
    const capture = path.join(out, "child-results");
    const preload = path.join(import.meta.dirname, "capture-child.ts");
    passed =
      run("capture-controls", "node", [
        "--test",
        path.join(import.meta.dirname, "capture-child.test.ts"),
      ]) && passed;
    const env = {
      ...process.env,
      VIZE_BIN: binary,
      VIZE_TEST_BIN: binary,
      VIZE_LSP_BIN: binary,
      VIZE_LSP_REQUIRE_SOURCE_BUILD: "1",
      VIZE_LSP_BUILD_RECIPE: "cargo build --profile ci -p vize --features legacy",
      UNSAFE_BASELINE_CHILD_CAPTURE: capture,
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import=${preload}`,
    };
    json("supervisor-environment.json", {
      VIZE_BIN: binary,
      VIZE_TEST_BIN: binary,
      VIZE_LSP_BIN: binary,
      VIZE_LSP_REQUIRE_SOURCE_BUILD: env.VIZE_LSP_REQUIRE_SOURCE_BUILD,
      VIZE_LSP_BUILD_RECIPE: env.VIZE_LSP_BUILD_RECIPE,
      NODE_OPTIONS: env.NODE_OPTIONS,
      preload_sha256: sha(fs.readFileSync(preload)),
      no_timing_credit: true,
    });
    passed =
      run(
        "all-forty-fixtures",
        "vp",
        ["run", "--no-cache", "--filter", "./tests", "test:check:fixtures"],
        env,
      ) && passed;
    const topology = JSON.parse(
      fs.readFileSync("target/vize-tests/metrics/check-fixtures-topology/topology.json", "utf8"),
    ) as { phases: unknown[]; finishedAtIso: unknown };
    assert.equal(topology.phases.length, 40, "complete unfiltered manifest");
    assert.notEqual(topology.finishedAtIso, null);
    assert.equal(
      sha(fs.readFileSync(binary)),
      identity.binarySha256,
      "same actual CLI after all fixtures",
    );
    assert.doesNotMatch(
      fs.readFileSync(path.join(out, "all-forty-fixtures.stdout"), "utf8") +
        fs.readFileSync(path.join(out, "all-forty-fixtures.stderr"), "utf8"),
      /UNSAFE_BASELINE_CAPTURE_FAILURE/u,
      "observer failures cannot become product attribution",
    );
  }
} catch (error) {
  passed = false;
  json("failure.json", {
    source,
    mode,
    error: error instanceof Error ? error.message : String(error),
  });
  throw error;
} finally {
  if (mode === "coverage") passed = recheckPkl(root, protectedPaths, out) && passed;
  // Materialized snapshot fixtures may intentionally change during their tests.
  // Product/harness/lock bytes must remain the exact checked-out source.
  const after = manifest();
  json("after-files.json", after);
  const changes = Object.keys(before).filter((file) => before[file] !== after[file]);
  json("changed-files.json", changes);
  const status = read("git", [
    "status",
    "--porcelain",
    "--untracked-files=no",
    "--ignore-submodules=untracked",
  ]);
  json("tracked-status-after.json", status);
  assert.ok(
    status
      .split("\n")
      .filter(Boolean)
      .every((line) => line.slice(3).startsWith("tests/_fixtures/_projects/")),
    "no unrelated tracked source changes",
  );
  const gitlinks = read("git", ["submodule", "status", "--recursive"]);
  const dirty = read("git", [
    "submodule",
    "foreach",
    "--quiet",
    "--recursive",
    "git status --porcelain --untracked-files=no",
  ]);
  json("gitlinks-after.json", { status: gitlinks, tracked_dirty: dirty });
  assert.ok(
    gitlinks.split("\n").every((line) => !line.startsWith("+") && !line.startsWith("U")),
    "original gitlink revisions",
  );
  assert.equal(dirty, "", "unchanged tracked submodule corpus");
  assert.equal(read("git", ["rev-parse", "HEAD"]), source);
  assert.equal(
    read("git", ["-C", driverRoot, "status", "--porcelain", "--untracked-files=no"]),
    "",
  );
  if (process.env.GITHUB_STEP_SUMMARY && fs.existsSync(process.env.GITHUB_STEP_SUMMARY))
    fs.copyFileSync(process.env.GITHUB_STEP_SUMMARY, path.join(out, "step-summary.md"));
  assert.ok(
    changes.every((file) => file.startsWith("tests/_fixtures/_projects/")),
    "no product, harness, lock or frozen oracle edits",
  );
  json("result.json", {
    source,
    producer: process.env.GITHUB_SHA,
    mode,
    passed,
    state: passed ? "passed" : "failed",
    attribution: "compare complete observed failures; hidden later assertions remain untested",
  });
}
if (!passed) process.exitCode = 1;
