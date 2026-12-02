/** One fixed-source correctness campaign. No timings, retries, repairs or updates. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Commands } from "./commands.ts";
import {
  array,
  hash,
  historicalCfgUnexecuted,
  listedTests,
  loadRustInventory,
  locks,
  read,
  rawUtf8,
  record,
  rustCases,
  rustResults,
  rustInventorySha256,
  sourceControls,
  sourceRef,
  sourceTree,
  sourceTestCount,
  verifySourceRepair,
  workDeadline,
  write,
} from "./contract.ts";

const scripts = path.dirname(fileURLToPath(import.meta.url));
const source = path.resolve(process.env.CORRECTNESS_SOURCE_CHECKOUT ?? "correctness-source");
const runnerTemp = process.env.RUNNER_TEMP;
assert.ok(runnerTemp, "actual isolated Actions temporary directory required");
const evidence = path.join(runnerTemp, "jsx-render-expression-correctness");
const target = path.join(runnerTemp, "jsx-render-expression-correctness-target");
fs.mkdirSync(evidence, { recursive: true });
const environment: NodeJS.ProcessEnv = {
  ...process.env,
  CARGO_TARGET_DIR: target,
  CARGO_INCREMENTAL: "0",
  CARGO_TERM_COLOR: "never",
  INSTA_UPDATE: "no",
};
delete environment.INSTA_FORCE_PASS;
delete environment.NAPI_RS_NATIVE_LIBRARY_PATH;
delete environment.NAPI_RS_FORCE_WASI;
environment.PATH = [
  path.join(source, "npm/native/node_modules/.bin"),
  path.join(source, "node_modules/.bin"),
  process.env.PATH ?? "",
].join(path.delimiter);
let deadline: bigint | undefined;
const commands = new Commands(
  evidence,
  environment,
  () => {
    assert.ok(deadline !== undefined, "first-step budget must be authenticated before work");
    return deadline;
  },
  (id, phase) => {
    const state = snapshot();
    write(path.join(evidence, "source-phases", `${id}.${phase}.json`), state);
    assert.equal(state.head, sourceRef);
    assert.equal(state.tree, sourceTree);
    assert.deepEqual(state.locks, locks);
    for (const line of state.status.split("\n").filter(Boolean))
      assert.ok(
        [" M npm/native/index.js", " M npm/native/index.d.ts"].includes(line),
        `source changed in ${id}/${phase}: ${line}`,
      );
  },
);
const failures: { id: string; error: string }[] = [];
const counts: Record<string, number> = {};
const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: source, maxBuffer: 128 * 1024 * 1024 });
const snapshot = () => ({
  head: git("rev-parse", "HEAD").toString().trim(),
  tree: git("rev-parse", "HEAD^{tree}").toString().trim(),
  locks: Object.fromEntries(
    Object.keys(locks).map((file) => [file, hash(fs.readFileSync(path.join(source, file)))]),
  ),
  status: git("status", "--porcelain=v1", "--untracked-files=normal").toString(),
  diffBase64: git("diff", "--binary", "HEAD").toString("base64"),
});
async function check(id: string, action: () => void | Promise<void>) {
  try {
    await action();
  } catch (error) {
    failures.push({ id, error: String(error) });
    write(path.join(evidence, "failures.json"), failures);
  }
}
function successful(row: Awaited<ReturnType<Commands["run"]>>) {
  assert.equal(row.status, 0, row.id);
  assert.equal(row.signal, null);
  assert.equal(row.error, null);
  assert.equal(row.finalized, true);
  assert.equal(row.launchRefused, false);
  assert.ok(row.process);
  assert.equal(row.process.directClosed, true);
  assert.equal(row.process.cleanup.residualAtClose, false);
  assert.equal(row.process.cleanup.confirmed, true);
  assert.equal(row.process.cleanup.error, null);
}
async function rust(spec: (typeof rustCases)[number]) {
  const argv = [
    "cargo",
    "test",
    "--locked",
    "--profile",
    "ci",
    "-p",
    spec.package,
    ...spec.selector,
    ...(spec.features ? ["--features", spec.features] : []),
  ];
  const env: Record<string, string> = {};
  if (spec.id === "frontend-render") env.TMPDIR = path.join(evidence, "render-tmp");
  if (spec.id === "historical-oracle") {
    env.VIZE_JSX_VAPOR_COMPAT_CAPTURE = path.join(evidence, "historical-modules.json");
    env.VIZE_JSX_VAPOR_COMPAT_TRACE_CAPTURE = path.join(evidence, "historical-traces.json");
  }
  if (spec.id === "compiler-corpus") env.VIZE_JSX_ENTRY_CAPTURE = path.join(evidence, "compiler");
  for (const directory of [path.join(evidence, "render-tmp"), path.join(evidence, "compiler")])
    fs.mkdirSync(directory, { recursive: true });
  const listed = await commands.run(`${spec.id}-list`, [...argv, "--", "--list"], source, env);
  let names: string[] = [];
  await check(`${spec.id}-selected-names`, () => {
    successful(listed);
    names = listedTests(rawUtf8(listed.stdout));
    write(path.join(evidence, "test-names", `${spec.id}.listed.json`), names);
  });
  const result = await commands.run(
    spec.id,
    [...argv, "--", "--format", "pretty", "--test-threads=4"],
    source,
    env,
  );
  await check(`${spec.id}-results`, () => {
    const text = rawUtf8(result.stdout);
    const rows = rustResults(text, names, spec, source);
    write(path.join(evidence, "test-names", `${spec.id}.results.json`), rows);
    successful(result);
    const positives = rows.filter((row) => row.outcome === "ok");
    const unexecuted = rows.filter((row) => row.outcome === "ignored");
    counts.rustPositiveTests = (counts.rustPositiveTests ?? 0) + positives.length;
    counts.historicalUnexecuted = (counts.historicalUnexecuted ?? 0) + unexecuted.length;
    write(path.join(evidence, "test-names", `${spec.id}.coverage.json`), {
      executedPositiveNames: positives.map((row) => row.name),
      historicalUnexecuted: unexecuted,
      unexecutedTestsGrantNoPositiveOrPerformanceCredit: true,
    });
  });
}

try {
  const initialBudget = read(path.join(evidence, "first-step-budget.json"));
  assert.ok(process.env.GITHUB_SHA);
  deadline = workDeadline(initialBudget, process.env.GITHUB_SHA);
  write(path.join(evidence, "authenticated-work-budget.json"), initialBudget);
  const before = snapshot();
  write(path.join(evidence, "source-before.json"), before);
  assert.equal(before.head, sourceRef);
  assert.equal(before.tree, sourceTree);
  assert.deepEqual(before.locks, locks);
  assert.equal(before.status, "");
  assert.equal(process.version, "v24.14.0");
  assert.ok(execFileSync("rustc", ["--version"]).toString().startsWith("rustc 1.100.0 "));
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(process.platform, "linux");
  assert.ok(!fs.existsSync(target), "Cargo target must be absent before this campaign");
  fs.mkdirSync(target);
  assert.deepEqual(fs.readdirSync(target), []);
  const planPath = path.join(scripts, "../plan.json");
  assert.equal(hash(fs.readFileSync(planPath)), process.env.CORRECTNESS_PLAN_SHA256);
  const plan = read(planPath);
  record(plan);
  record(plan.scripts);
  assert.equal(plan.sourceRef, sourceRef);
  assert.equal(plan.sourceTree, sourceTree);
  assert.deepEqual(plan.locks, locks);
  assert.deepEqual(plan.rustCases, rustCases);
  assert.deepEqual(plan.historicalCfgUnexecuted, historicalCfgUnexecuted);
  assert.deepEqual(plan.sourceControls, sourceControls);
  assert.equal(plan.rustInventorySha256, rustInventorySha256);
  loadRustInventory();
  fs.copyFileSync(
    path.join(scripts, "../rust-inventory.json"),
    path.join(evidence, "rust-inventory.json"),
  );
  record(plan.expected);
  assert.equal(plan.expected.sourceTests, sourceTestCount);
  assert.equal(plan.expected.nativeOriginalAdmissionRoutes, 20);
  for (const [file, expected] of Object.entries(plan.scripts))
    assert.equal(hash(fs.readFileSync(path.join(scripts, file))), expected);
  write(path.join(evidence, "source-repair.json"), verifySourceRepair(plan.sourceRepair, source));
  write(path.join(evidence, "plan.json"), plan);
  write(path.join(evidence, "observer.json"), {
    head: execFileSync("git", ["rev-parse", "HEAD"], { cwd: path.join(scripts, "../../../../..") })
      .toString()
      .trim(),
    planSha256: hash(fs.readFileSync(planPath)),
    node: process.version,
    rustc: execFileSync("rustc", ["-Vv"]).toString(),
    cargo: execFileSync("cargo", ["-V"]).toString(),
    targetInitiallyEmpty: true,
  });
  const install = await commands.run(
    "locked-dependencies",
    ["vp", "install", "--frozen-lockfile"],
    source,
  );
  await check("locked-dependencies", () => successful(install));
  await check("source-controls", async () => {
    const row = await commands.run(
      "source-controls",
      [
        process.execPath,
        "--test",
        "--test-concurrency=1",
        "--test-reporter=tap",
        ...sourceControls,
      ],
      source,
    );
    successful(row);
    const text = rawUtf8(row.stdout);
    assert.match(text, new RegExp(`^# tests ${sourceTestCount}$`, "m"));
    assert.match(text, new RegExp(`^# pass ${sourceTestCount}$`, "m"));
    counts.sourceTests = sourceTestCount;
    for (const field of ["fail", "cancelled", "skipped", "todo"])
      assert.match(text, new RegExp(`^# ${field} 0$`, "m"));
  });
  await check("source-types", async () =>
    successful(
      await commands.run(
        "source-types",
        [
          process.execPath,
          path.join(scripts, "typecheck.ts"),
          source,
          path.join(evidence, "source-tsconfig.json"),
        ],
        source,
      ),
    ),
  );
  await check("byte-custody", async () => {
    const row = await commands.run(
      "byte-custody",
      [process.execPath, "tools/ci/commands/byte-custody.ts", "--check"],
      source,
    );
    successful(row);
    assert.match(
      rawUtf8(row.stdout),
      /byte custody: 844 pinned sources \(487 enforced\), 0 problem\(s\), 0 stale row\(s\)/,
    );
  });
  const nativeDir = path.join(source, "npm/native");
  await check("normal-full-native-build", async () => {
    assert.deepEqual(
      fs.readdirSync(nativeDir).filter((name) => name.endsWith(".node")),
      [],
    );
    successful(
      await commands.run(
        "native-capture-request",
        [process.execPath, "scripts/build-ci.mjs", "--request-ci-capture"],
        nativeDir,
      ),
    );
    successful(
      await commands.run(
        "native-full-build",
        [process.execPath, "scripts/build-ci.mjs"],
        nativeDir,
      ),
    );
  });
  for (const spec of rustCases) await rust(spec);
  await check("positive-rust-inventory", () => {
    assert.equal(counts.rustPositiveTests, 1560);
    assert.equal(counts.historicalUnexecuted, 6);
  });
  await check("native-artifact-custody", async () => {
    const file = path.join(nativeDir, ".artifacts/native/formatter-history/build-receipt.json");
    const receipt = read(file);
    record(receipt);
    const validator = await import(
      pathToFileURL(path.join(nativeDir, "scripts/formatter-history-ci-build.mjs")).href
    );
    validator.validateCiBuild(nativeDir, receipt);
    record(receipt.emitted);
    record(receipt.emitted.cargo);
    array(receipt.emitted.cargo.features);
    for (const feature of ["napi", "legacy", "glyph"])
      assert.ok(receipt.emitted.cargo.features.includes(feature));
    assert.equal(receipt.emitted.cargo.fresh, false);
    record(receipt.generated);
    assert.ok(typeof receipt.generated.name === "string");
    record(receipt.process);
    record(receipt.process.stdout);
    assert.ok(typeof receipt.process.stdout.base64 === "string");
    const tokens: string[] = [];
    for (const line of Buffer.from(receipt.process.stdout.base64, "base64")
      .toString()
      .split("\n")) {
      let message: unknown;
      try {
        message = JSON.parse(line);
      } catch {
        continue;
      }
      record(message);
      if (message.reason !== "build-script-executed" || !Array.isArray(message.env)) continue;
      for (const pair of message.env)
        if (Array.isArray(pair) && pair[0] === "VIZE_NATIVE_BUILD_TOKEN") {
          assert.ok(typeof pair[1] === "string");
          tokens.push(pair[1]);
        }
    }
    assert.equal(tokens.length, 1);
    assert.match(tokens[0]!, /^[0-9a-f]{32}$/);
    const expectedPath = path.join(evidence, "native-expected.json");
    write(expectedPath, {
      nodePath: path.join(nativeDir, receipt.generated.name),
      sha256: receipt.generated.sha256,
      token: tokens[0],
    });
    successful(
      await commands.run(
        "fresh-normal-wrapper",
        [process.execPath, path.join(scripts, "napi-probe.ts"), source, evidence, expectedPath],
        source,
      ),
    );
    const admission = read(path.join(evidence, "napi-original-admission-comparison.json"));
    record(admission);
    assert.equal(admission.routes, 20);
    assert.equal(admission.exact, 14);
    assert.equal(admission.fatalSuppressed, 4);
    assert.equal(admission.promoted, 2);
    assert.equal(admission.runtimeSemanticsExecuted, false);
    counts.nativeOriginalAdmissionRoutes = 20;
  });
  await check("render-packet-counts", async () => {
    const renderDirs = fs
      .readdirSync(path.join(evidence, "render-tmp"))
      .filter((name) => /^vize-render-expressions-\d+$/.test(name));
    assert.equal(renderDirs.length, 1);
    const directory = path.join(evidence, "render-tmp", renderDirs[0]!);
    const modules = read(path.join(directory, "modules.json"));
    array(modules);
    counts.renderRoutes = modules.length;
    assert.equal(modules.length, 44);
    const corpus = read(
      path.join(source, "crates/vize_atelier_jsx/tests/render_expressions/corpus.json"),
    );
    record(corpus);
    array(corpus.cases);
    counts.sourceModules = corpus.cases.length;
    assert.equal(corpus.cases.length, 22);
    assert.deepEqual(
      modules.map((row) => {
        record(row);
        return [row.id, row.mapped];
      }),
      corpus.cases.flatMap((row) => {
        record(row);
        return [
          [row.id, false],
          [row.id, true],
        ];
      }),
    );
    const trace = read(path.join(directory, "trace.json"));
    record(trace);
    array(trace.cases);
    assert.equal(trace.cases.length, 44);
    for (const [index, row] of trace.cases.entries())
      await check(`render-route-${index}`, () => {
        record(row);
        assert.equal(row.error, null);
        record(row.expected);
        record(row.actual);
        array(row.expected.phases);
        array(row.actual.phases);
        assert.equal(row.expected.phases.length, 5);
        assert.equal(row.actual.phases.length, 5);
        assert.deepEqual(row.actual, row.expected);
      });
  });
  await check("historical-packet-counts", () => {
    const historical = read(path.join(evidence, "historical-modules.json"));
    record(historical);
    array(historical.compiled);
    counts.historicalRoutes = historical.compiled.length;
    assert.equal(historical.compiled.length, 167);
    record(historical.corpus);
    array(historical.corpus.cases);
    const ids = historical.compiled.map((row) => {
      record(row);
      return row.id;
    });
    assert.deepEqual(
      ids,
      historical.corpus.cases.map((row) => {
        record(row);
        return row.id;
      }),
    );
    assert.equal(new Set(ids).size, 167);
    const historicalTrace = read(path.join(evidence, "historical-traces.json"));
    record(historicalTrace);
    record(historicalTrace.cases);
    assert.equal(Object.keys(historicalTrace.cases).length, 167);
    assert.equal(historicalTrace.failures, 0);
    assert.deepEqual(Object.keys(historicalTrace.cases).sort(), ids.slice().sort());
  });
  await check("compiler-packet-counts", () => {
    const manifest = read(path.join(source, "tests/_fixtures/differential/compiler/manifest.json"));
    record(manifest);
    array(manifest.jsxEntryCases);
    assert.equal(manifest.jsxEntryCases.length, 9);
    let count = 0;
    for (const row of manifest.jsxEntryCases) {
      record(row);
      record(row.inputs);
      assert.ok(typeof row.inputs.root === "string");
      const modules = read(
        path.join(evidence, "compiler", row.inputs.root, "modules.expected.json"),
      );
      array(modules);
      assert.equal(modules.length, 4);
      count += modules.length;
    }
    assert.equal(count, 36);
    counts.compilerEntries = manifest.jsxEntryCases.length;
    counts.compilerModules = count;
  });
  await check("command-population", () => {
    const required = [
      "locked-dependencies",
      "source-controls",
      "source-types",
      "byte-custody",
      "native-capture-request",
      "native-full-build",
      "fresh-normal-wrapper",
      ...rustCases.flatMap(({ id }) => [`${id}-list`, id]),
    ];
    assert.deepEqual(commands.rows.map(({ id }) => id).sort(), required.sort());
  });
} catch (error) {
  failures.push({ id: "campaign", error: String(error) });
} finally {
  await check("source-after", () => {
    const after = snapshot();
    write(path.join(evidence, "source-after.json"), after);
    assert.equal(after.head, sourceRef);
    assert.equal(after.tree, sourceTree);
    assert.deepEqual(after.locks, locks);
    const changed = git("diff", "--name-only", "HEAD")
      .toString()
      .trim()
      .split("\n")
      .filter(Boolean);
    for (const file of changed)
      assert.ok(
        ["npm/native/index.js", "npm/native/index.d.ts"].includes(file),
        `authored source changed: ${file}`,
      );
    for (const line of after.status.split("\n").filter(Boolean))
      assert.ok(
        [" M npm/native/index.js", " M npm/native/index.d.ts"].includes(line),
        `unexpected source status: ${line}`,
      );
  });
  const nativeCapture = path.join(source, "npm/native/.artifacts/native/formatter-history");
  await check("retain-native-attempt", () => {
    if (fs.existsSync(nativeCapture))
      fs.cpSync(nativeCapture, path.join(evidence, "native-build"), { recursive: true });
  });
  write(path.join(evidence, "counts.json"), {
    observed: counts,
    expected: {
      sourceTests: sourceTestCount,
      sourceModules: 22,
      renderRoutes: 44,
      historicalRoutes: 167,
      compilerEntries: 9,
      compilerModules: 36,
      nativeOriginalAdmissionRoutes: 20,
      rustPositiveTests: 1560,
      historicalUnexecuted: 6,
    },
  });
  write(path.join(evidence, "result.json"), {
    failures,
    commandCount: commands.rows.length,
    commands: commands.rows.map(({ id, status }) => ({ id, status })),
    kind: "correctness-only; no performance, admission or merge credit",
  });
  process.exitCode = failures.length === 0 ? 0 : 1;
}
