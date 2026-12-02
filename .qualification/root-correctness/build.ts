import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  BASE,
  HEAD,
  ROOT,
  EVIDENCE,
  RECIPE,
  captured,
  sourceRoot,
  clean,
  git,
  save,
  sha,
  record,
} from "./common.ts";

assert.equal(process.platform, "linux");
assert.equal(process.env.CARGO_BUILD_JOBS, "2");
assert.equal(process.env.RUST_TEST_THREADS, "2");
assert.equal(process.env.RUSTUP_TOOLCHAIN, "1.100.0");
assert.equal(process.env.RUSTFLAGS, undefined);
assert.equal(process.env.CARGO_ENCODED_RUSTFLAGS, undefined);
assert.equal(process.env.VIZE_RELEASE_VERSION, undefined);
assert.equal(process.env.VIZE_BUILD_PROFILE, undefined);
const target = path.join(process.env.RUNNER_TEMP ?? ROOT, "project-root-correctness-target");
assert.ok(!fs.existsSync(target), "one new correctness-only Cargo target");
const env = { ...process.env, CARGO_TARGET_DIR: target, CARGO_INCREMENTAL: "0" };
save(path.join(EVIDENCE, "build-plan.json"), {
  sources: { base: BASE, head: HEAD },
  recipe: RECIPE,
  actualArgs: ["build", "--locked", "--profile", "ci", "-p", "vize"],
  transport: "one shared fresh Cargo target, byte-exact separate source-local CLI copies",
  jobs: 2,
  rustTestThreads: 2,
  performanceQualification: false,
});

for (const [role, revision] of [
  ["base", BASE],
  ["head", HEAD],
] as const) {
  const source = sourceRoot(role);
  clean(source, revision);
  await captured(
    "cargo",
    ["build", "--locked", "--profile", "ci", "-p", "vize"],
    source,
    `${role}-normal-build`,
    env,
  );
  const built = path.join(target, "ci/vize");
  const bytes = fs.readFileSync(built);
  const local = path.join(source, "target/ci/vize");
  const retained = path.join(EVIDENCE, "binaries", `${role}-vize`);
  fs.mkdirSync(path.dirname(local), { recursive: true });
  fs.mkdirSync(path.dirname(retained), { recursive: true });
  fs.writeFileSync(local, bytes, { mode: 0o555 });
  fs.writeFileSync(retained, bytes, { mode: 0o555 });
  save(path.join(EVIDENCE, "binaries", `${role}-copy.json`), {
    revision,
    tree: git(source, "rev-parse", "HEAD^{tree}"),
    built,
    local,
    retained,
    bytes: bytes.length,
    sha256: sha(bytes),
    recipe: RECIPE,
  });
  // Keep the actual original receipt producer and source-bound launch contract.
  const module: unknown = await import(
    pathToFileURL(path.join(source, "tests/differential/build-receipt.ts")).href
  );
  record(module);
  assert.ok(typeof module.writeBuildReceipt === "function");
  const receiptPath: unknown = Reflect.apply(module.writeBuildReceipt, undefined, [source]);
  assert.equal(typeof receiptPath, "string");
  assert.equal(sha(fs.readFileSync(local)), sha(bytes));
  fs.copyFileSync(
    `${local}.differential-build.json`,
    path.join(EVIDENCE, "binaries", `${role}-build-receipt.json`),
  );
  clean(source, revision);
  console.log(
    JSON.stringify({
      milestone: "normal CLI retained before tests",
      role,
      revision,
      sha256: sha(bytes),
      bytes: bytes.length,
    }),
  );
}

const cohorts = [
  ["vize_carton", "config::project::discovery::tests::", 3],
  ["vize_carton", "config::project::tests::", 3],
  ["vize", "commands::check::runner::resolve::config::tests::", 3],
  ["vize_canon", "the_nearest_tsconfig_at_or_under_the_project_root_keys_the_session", 1],
  ["vize_maestro", "server::state::config::project::tests::", 3],
  ["vize_maestro", "server::state::project_contexts::", null],
] as const;
const projectContextCounts = new Map<string, number>();
for (const [role, revision] of [
  ["base", BASE],
  ["head", HEAD],
] as const) {
  const source = sourceRoot(role);
  for (const [index, [crate, filter, count]] of cohorts.entries()) {
    const label = `${role}-rust-${index}`;
    await captured(
      "cargo",
      ["test", "--locked", "--profile", "ci", "-p", crate, "--lib", filter, "--", "--nocapture"],
      source,
      label,
      env,
    );
    const output = fs.readFileSync(path.join(EVIDENCE, "commands", label, "stdout.bin"), "utf8");
    if (count !== null)
      assert.ok(output.includes(`test result: ok. ${count} passed; 0 failed; 0 ignored;`), label);
    else {
      const result = /test result: ok\. (\d+) passed; 0 failed; 0 ignored;/.exec(output);
      assert.ok(result && Number(result[1]) > 100, "full project-context cohort, no ignored cases");
      projectContextCounts.set(role, Number(result[1]));
      if (role === "head")
        for (const test of [
          "original_cached_and_uncached_packets_survive_unannounced_marker_lifecycle",
          "original_packets_keep_alias_spelling_and_dangling_marker_names",
          "original_packets_keep_parentless_outside_missing_and_nondirectory_inputs",
        ])
          assert.ok(output.includes(`${test} ... ok`), test);
    }
    console.log(
      JSON.stringify({ milestone: "Rust correctness cohort passed", role, crate, filter }),
    );
  }
  if (role === "head") {
    await captured(
      "cargo",
      [
        "test",
        "--locked",
        "--profile",
        "ci",
        "-p",
        "vize_carton",
        "--lib",
        "config::project::boundary::tests::",
        "--",
        "--nocapture",
      ],
      source,
      "head-boundary-laws",
      env,
    );
    const output = fs.readFileSync(
      path.join(EVIDENCE, "commands/head-boundary-laws/stdout.bin"),
      "utf8",
    );
    assert.ok(output.includes("test result: ok. 3 passed; 0 failed; 0 ignored;"));
  }
  clean(source, revision);
}
const originalContextCount = projectContextCounts.get("base");
assert.ok(originalContextCount !== undefined);
assert.equal(
  projectContextCounts.get("head"),
  originalContextCount + 3,
  "all original project-context tests plus the three authored host lifecycle tests",
);
save(path.join(EVIDENCE, "rust-complete.json"), {
  sources: { base: BASE, head: HEAD },
  cohorts,
  boundaryLaws: 3,
  projectContextCounts: Object.fromEntries(projectContextCounts),
  actualNormalBinariesRetainedBeforeTests: true,
  performanceQualification: false,
});
