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
import {
  createRoleTargets,
  assertEmptyRoleTarget,
  retainAttemptedCli,
  attestNormalCli,
  assertRetainedCli,
  removeCompletedBaseTarget,
  attestTestLauncher,
} from "./build-custody.ts";

assert.equal(process.platform, "linux");
assert.equal(process.env.CARGO_BUILD_JOBS, "2");
assert.equal(process.env.RUST_TEST_THREADS, "2");
assert.equal(process.env.RUSTUP_TOOLCHAIN, "1.100.0");
for (const key of [
  "RUSTFLAGS",
  "CARGO_ENCODED_RUSTFLAGS",
  "VIZE_RELEASE_VERSION",
  "VIZE_BUILD_PROFILE",
  "RUSTC",
  "RUSTC_WRAPPER",
  "RUSTC_WORKSPACE_WRAPPER",
  "CARGO_TARGET_DIR",
])
  assert.equal(process.env[key], undefined, `normal correctness compiler environment ${key}`);
const targets = createRoleTargets(
  path.join(process.env.RUNNER_TEMP ?? ROOT, "project-root-correctness-targets"),
);
const args = ["build", "--locked", "--profile", "ci", "-p", "vize", "--message-format=json"];
save(path.join(EVIDENCE, "build-plan.json"), {
  sources: { base: BASE, head: HEAD },
  recipe: RECIPE,
  actualArgs: args,
  targets,
  transport:
    "independently new/empty per-role targets; BASE normal CLI and cohorts before HEAD; original source-local CLI copies",
  observerOnlyDelta:
    "Cargo JSON messages; actual fresh=false/role source/default feature/executable custody before tests",
  baseBulkLifecycle:
    "delete only owned BASE bulk after complete role custody/tests and verified retained copies; HEAD still independently empty",
  jobs: 2,
  rustTestThreads: 2,
  performanceQualification: false,
});
function snapshot(source: string, revision: string): unknown {
  clean(source, revision);
  return {
    revision,
    tree: git(source, "rev-parse", "HEAD^{tree}"),
    physical: fs.realpathSync(source),
    files: Object.fromEntries(
      [
        "Cargo.toml",
        "crates/vize/Cargo.toml",
        "crates/vize/src/main.rs",
        ".cargo/config.toml",
        "rust-toolchain.toml",
      ].map((file) => [file, sha(fs.readFileSync(path.join(source, file)))]),
    ),
  };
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
const completedRoles: unknown[] = [];
for (const [role, revision] of [
  ["base", BASE],
  ["head", HEAD],
] as const) {
  const source = sourceRoot(role),
    target = targets[role];
  assertEmptyRoleTarget(targets, role);
  const before = snapshot(source, revision);
  const env = { ...process.env, CARGO_TARGET_DIR: target, CARGO_INCREMENTAL: "0" };
  save(path.join(EVIDENCE, `${role}-target-empty.json`), {
    role,
    revision,
    target,
    physical: fs.realpathSync(target),
    entries: fs.readdirSync(target),
    source: before,
  });
  await captured("rustc", ["-Vv"], source, `${role}-compiler-before`, env);
  let buildOutcome: { ok: true } | { ok: false; error: unknown };
  try {
    await captured("cargo", args, source, `${role}-normal-build`, env);
    buildOutcome = { ok: true };
  } catch (error) {
    buildOutcome = { ok: false, error };
  }
  // First action after Cargo completion: preserve real attempted binary bytes,
  // before interpreting JSON or invoking the original receipt producer.
  let attempted: ReturnType<typeof retainAttemptedCli> | undefined;
  try {
    if (fs.existsSync(path.join(target, "ci/vize")))
      attempted = retainAttemptedCli({ role, revision, source, target, evidence: EVIDENCE });
  } catch (error) {
    if (!buildOutcome.ok)
      throw new AggregateError(
        [buildOutcome.error, error],
        "original Cargo failure and attempted-CLI retention failure",
        { cause: buildOutcome.error },
      );
    throw error;
  }
  if (!buildOutcome.ok) throw buildOutcome.error;
  assert(attempted, "successful normal build produced actual role CLI");
  const custody = attestNormalCli(
    attempted,
    path.join(EVIDENCE, "commands", `${role}-normal-build`, "stdout.bin"),
  );
  save(path.join(EVIDENCE, "binaries", `${role}-cargo-custody.json`), custody);
  // Keep the actual original receipt producer and source-bound launch contract.
  const module: unknown = await import(
    pathToFileURL(path.join(source, "tests/differential/build-receipt.ts")).href
  );
  record(module);
  assert.ok(typeof module.writeBuildReceipt === "function");
  const receiptPath: unknown = Reflect.apply(module.writeBuildReceipt, undefined, [source]);
  assert.equal(typeof receiptPath, "string");
  assertRetainedCli(custody);
  fs.copyFileSync(
    `${custody.local}.differential-build.json`,
    path.join(EVIDENCE, "binaries", `${role}-build-receipt.json`),
  );
  save(path.join(EVIDENCE, "binaries", `${role}-copy.json`), {
    ...custody,
    tree: git(source, "rev-parse", "HEAD^{tree}"),
    recipe: RECIPE,
  });
  clean(source, revision);
  console.log(
    JSON.stringify({
      milestone: "normal CLI retained and Cargo custody verified before tests",
      role,
      revision,
      sha256: custody.sha256,
      bytes: custody.bytes,
    }),
  );
  const testLaunchers: unknown[] = [];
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
    const launcher = attestTestLauncher(
      target,
      path.join(EVIDENCE, "commands", label, "stderr.bin"),
    );
    save(path.join(EVIDENCE, "test-launchers", `${label}.json`), {
      role,
      revision,
      crate,
      filter,
      ...launcher,
    });
    testLaunchers.push({ label, ...launcher });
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
    const launcher = attestTestLauncher(
      target,
      path.join(EVIDENCE, "commands/head-boundary-laws/stderr.bin"),
    );
    save(path.join(EVIDENCE, "test-launchers/head-boundary-laws.json"), {
      role,
      revision,
      ...launcher,
    });
    testLaunchers.push({ label: "head-boundary-laws", ...launcher });
    assert.ok(output.includes("test result: ok. 3 passed; 0 failed; 0 ignored;"));
  }
  const after = snapshot(source, revision);
  assert.deepEqual(
    after,
    before,
    "role source unchanged through its normal build and complete tests",
  );
  await captured("rustc", ["-Vv"], source, `${role}-compiler-after`, env);
  const compilerBefore = fs.readFileSync(
    path.join(EVIDENCE, "commands", `${role}-compiler-before/stdout.bin`),
  );
  const compilerAfter = fs.readFileSync(
    path.join(EVIDENCE, "commands", `${role}-compiler-after/stdout.bin`),
  );
  assert.deepEqual(compilerAfter, compilerBefore);
  assertRetainedCli(custody);
  const completed = {
    role,
    revision,
    sourceBefore: before,
    sourceAfter: after,
    compilerSha256: sha(compilerBefore),
    target,
    cli: custody,
    cohorts: cohorts.map(([crate, filter, count]) => ({ crate, filter, count })),
    projectContextCount: projectContextCounts.get(role),
    testLaunchers,
    boundaryLaws: role === "head" ? 3 : 0,
    sourceAndActualCliVerifiedAfterTests: true,
    performanceQualification: false,
  };
  save(path.join(EVIDENCE, `${role}-role-complete.json`), completed);
  completedRoles.push(completed);
  if (role === "base") {
    removeCompletedBaseTarget(targets, custody);
    save(path.join(EVIDENCE, "base-private-bulk-cleanup.json"), {
      target,
      removed: !fs.existsSync(target),
      retainedLocal: custody.local,
      retainedArtifact: custody.retained,
      sha256: custody.sha256,
      headTarget: targets.head,
      headStillEmpty: fs.readdirSync(targets.head),
      sourceAndReceiptsRetained: true,
    });
  }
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
  completedRoles,
  independentlyFreshRoleTargets: targets,
  actualNormalBinariesRetainedBeforeTests: true,
  performanceQualification: false,
});
