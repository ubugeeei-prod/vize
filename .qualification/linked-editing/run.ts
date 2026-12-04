import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { asRecord, asString, parseJson } from "../../tools/support/json-value.ts";
import { capture } from "./capture.ts";
import { assess, readSample, type Sample } from "./assessment.ts";
import { buildRole, type BuildRole } from "./source-build.ts";
import {
  assertSameSource,
  guardedOutput,
  hash,
  observeSource,
  type SourceOptions,
} from "./source-identity.ts";
import { directory, disposition, input, loadPlan, save, type Role } from "./plan.ts";
import { loadUntimed } from "./untimed.ts";
import { observeDriver } from "./driver-custody.ts";
import {
  context,
  dependencies,
  greenSource,
  linker,
  sourceRevision,
  stage,
} from "./work-support.ts";

async function main() {
  const ctx = context(),
    plan = loadPlan(),
    corpus = loadUntimed();
  assert.equal(process.env.BASE_SHA, plan.base);
  assert.equal(process.env.HEAD_SHA, plan.head);
  const command = (label: string, argv: string[], cwd = ctx.driverRoot) =>
    guardedOutput({
      sourceRoot: cwd,
      evidence: path.join(ctx.root, "commands"),
      label,
      deadline: ctx.deadline,
      env: ctx.env,
      argv,
    });
  const options = (
    label: string,
    evidence = path.join(ctx.root, "source"),
    revision = plan.base,
  ): SourceOptions => ({
    sourceRoot: ctx.sourceRoot,
    evidence,
    label,
    revision,
    deadline: ctx.deadline,
    env: ctx.env,
  });
  fs.mkdirSync(path.join(ctx.root, "commands"), { recursive: true });
  const driverIdentity = {
    sha: (await command("driver-sha", ["git", "rev-parse", "HEAD"])).toString().trim(),
    tree: (await command("driver-tree", ["git", "rev-parse", "HEAD^{tree}"])).toString().trim(),
    protocolHash: plan.protocolHash,
    corpusHash: corpus.corpusHash,
  };
  assert.equal(driverIdentity.sha, process.env.DRIVER_SHA);
  save(path.join(ctx.root, "driver.json"), driverIdentity);
  const caller = (label: string) =>
    observeDriver({
      sourceRoot: ctx.driverRoot,
      evidence: path.join(ctx.root, "driver-custody"),
      label,
      revision: driverIdentity.sha,
      deadline: ctx.deadline,
      env: ctx.env,
    });
  await caller("work-before");
  await greenSource(
    options("head-admission"),
    plan.candidateCheckRun,
    "0e983bc4080be598825072332f45ccafcdd896e5",
    plan.head,
    plan.headTree,
  );
  const baseTree = await sourceRevision(options("base-tree"));
  await greenSource(options("base-admission"), 47230083882, plan.base, plan.base, baseTree);
  const compositionBytes = input("source-composition.json"),
    composition = asRecord(parseJson(compositionBytes.toString("utf8")));
  assert.equal(hash(compositionBytes), asRecord(plan.protocol.sourcePair).sourceCompositionSha256);
  assert.equal(composition.measuredBase, plan.base);
  assert.equal(composition.candidate, plan.head);
  assert.equal(composition.candidateTree, plan.headTree);
  assert.deepEqual(composition.parents, [plan.base, composition.authored]);
  assert.equal(composition.exactPatchEqual, true);
  assert.equal(composition.samePathStatus, true);
  const originalDelta = await command(
    "original-reviewed-delta",
    [
      "git",
      "diff",
      "--binary",
      "--full-index",
      asString(composition.authoredBase),
      asString(composition.authored),
    ],
    ctx.sourceRoot,
  );
  const actualDelta = await command(
    "actual-measured-delta",
    ["git", "diff", "--binary", "--full-index", plan.base, plan.head],
    ctx.sourceRoot,
  );
  assert.deepEqual(actualDelta, originalDelta);
  assert.equal(hash(actualDelta), composition.candidatePatchSha256);
  const parents = (
    await command(
      "actual-preview-parents",
      ["git", "show", "-s", "--format=%P", plan.head],
      ctx.sourceRoot,
    )
  )
    .toString()
    .trim()
    .split(" ");
  assert.deepEqual(parents, composition.parents);
  const controls = new TextDecoder("utf-8", { fatal: true }).decode(
    await command("capture-controls", [
      process.execPath,
      "--test",
      "--test-reporter=tap",
      path.join(directory, "capture.test.ts"),
      path.join(directory, "controls.test.ts"),
    ]),
  );
  for (const line of [
    "# tests 21",
    "# pass 21",
    "# fail 0",
    "# cancelled 0",
    "# skipped 0",
    "# todo 0",
  ])
    assert(controls.split("\n").includes(line), `missing actual control aggregate: ${line}`);
  const tools = await linker(options("before"));
  const targetParent = path.join(process.env.RUNNER_TEMP!, "linked-v4-targets");
  assert(!fs.existsSync(targetParent));
  fs.mkdirSync(targetParent);
  const builds = new Map<Role, BuildRole>();
  for (const role of ["base", "head"] as const) {
    const revision = role === "base" ? plan.base : plan.head,
      buildEvidence = path.join(ctx.root, `build-${role}`);
    fs.mkdirSync(buildEvidence);
    await command(`${role}-checkout`, ["git", "checkout", "--detach", revision], ctx.sourceRoot);
    const build = await buildRole({
      ...options(role, buildEvidence, revision),
      role,
      targetDir: path.join(targetParent, role),
      ...(role === "head" ? { tree: plan.headTree } : { tree: baseTree }),
    });
    builds.set(role, build);
  }
  assert.deepEqual(builds.get("base")!.toolchain, builds.get("head")!.toolchain);
  assert.deepEqual(
    dependencies(builds.get("base")!),
    dependencies(builds.get("head")!),
    "same normal dependency profile/features required",
  );
  assert.deepEqual(await linker(options("after-build")), tools);
  const workspace = path.join(ctx.root, "workspace");
  fs.mkdirSync(workspace);
  let priorDrained = true;
  const execute = async (
    kind: "untimed" | "timed",
    name: string,
    role: Role,
    data: Record<string, unknown>,
    before?: Buffer,
  ) => {
    assert(priorDrained);
    assert(
      Date.now() + 125000 <= ctx.deadline,
      "insufficient complete registered session envelope; remaining rows stay unrun",
    );
    const build = builds.get(role)!,
      root = path.join(ctx.root, kind, name);
    fs.mkdirSync(root, { recursive: true });
    await stage(
      options(`${kind}-${name}-stage`, path.join(root, "custody"), build.revision),
      build,
    );
    const beforeSource = await observeSource(
      options(`${kind}-${name}-before`, path.join(root, "custody"), build.revision),
    );
    assertSameSource(build.source, beforeSource);
    fs.rmSync(workspace, { recursive: true });
    fs.mkdirSync(workspace);
    if (before) fs.writeFileSync(path.join(workspace, "App.vue"), before);
    const output = path.join(root, kind === "timed" ? "observer" : "observation");
    fs.mkdirSync(output);
    await caller(`${kind}-${name}-before`);
    const started = Date.now(),
      config = {
        ...data,
        sourceRoot: ctx.sourceRoot,
        workspace,
        output,
        workDeadline: started + 90000,
      };
    save(path.join(root, "config.json"), config);
    const env = {
      ...ctx.env,
      VIZE_LSP_REQUIRE_SOURCE_BUILD: "1",
      VIZE_LSP_BUILD_RECIPE: "cargo build --release -p vize",
      VIZE_LSP_BIN: path.join(ctx.sourceRoot, "target/ci/vize"),
      ...(kind === "timed" ? { VIZE_LSP_CURRENT_BASELINE: output } : {}),
    };
    assert(
      Date.now() + 125000 <= ctx.deadline,
      "complete registered envelope must still fit immediately before launch",
    );
    priorDrained = false;
    let result: Awaited<ReturnType<typeof capture>> | undefined,
      primary: unknown,
      secondary: unknown;
    try {
      result = await capture({
        evidence: path.join(root, "command"),
        label: "session",
        argv: [
          process.execPath,
          path.join(directory, kind === "timed" ? "session.ts" : "untimed.ts"),
          path.join(root, "config.json"),
        ],
        cwd: ctx.driverRoot,
        env,
        deadline: Math.min(ctx.deadline, started + 125000),
      });
      priorDrained = result.drained;
      save(path.join(root, "capture.json"), result);
    } catch (error) {
      primary = error;
    } finally {
      try {
        const after = await observeSource(
          options(`${kind}-${name}-after`, path.join(root, "custody"), build.revision),
        );
        assertSameSource(beforeSource, after);
        assert.equal(beforeSource.physicalSha256, after.physicalSha256);
        assert.equal(
          hash(fs.readFileSync(path.join(ctx.sourceRoot, "target/ci/vize"))),
          build.elf.sha256,
        );
        assert.equal(hash(fs.readFileSync(build.elf.path)), build.elf.sha256);
      } catch (error) {
        secondary = error;
      }
      try {
        await caller(`${kind}-${name}-after`);
      } catch (error) {
        secondary =
          secondary === undefined
            ? error
            : new AggregateError([secondary, error], "product and caller poststate refusals");
      }
      save(path.join(root, "poststate.json"), {
        attempted: true,
        priorDrained,
        primary:
          primary instanceof Error ? primary.stack : primary === undefined ? null : String(primary),
        secondary:
          secondary instanceof Error
            ? secondary.stack
            : secondary === undefined
              ? null
              : String(secondary),
      });
    }
    if (primary) throw primary;
    if (secondary) throw secondary;
    assert(result);
    return { root, result, build };
  };
  const untimed: unknown[] = [];
  for (const item of corpus.cases)
    for (const value of item.roles as unknown[]) {
      const role = asString(value);
      assert(role === "base" || role === "head");
      const id = asString(item.id),
        name = `${role}-${id}`;
      const observed = await execute("untimed", name, role, {
        caseId: id,
        role,
        corpusHash: corpus.corpusHash,
      });
      const outcome = asRecord(
        parseJson(fs.readFileSync(path.join(observed.root, "observation/outcome.json"), "utf8")),
      );
      untimed.push({ id, role, capture: observed.result, outcome });
      save(path.join(ctx.root, `untimed-${untimed.length}.json`), untimed.at(-1));
      assert.equal(observed.result.passed, true);
      assert.deepEqual(outcome.errors, []);
      assert.equal(outcome.exitedGracefully, true);
    }
  assert.equal(untimed.length, 42);
  save(path.join(ctx.root, "untimed-complete.json"), {
    corpusHash: corpus.corpusHash,
    executions: untimed.length,
    clientRpcCount: 255,
    linkedQueryCount: 171,
  });
  const samples: Sample[] = [],
    failures: unknown[] = [];
  for (const row of plan.rows) {
    const selected = disposition(row),
      fixture = plan.fixtures.get(selected.fixture)!,
      name = String(row.globalRow).padStart(4, "0");
    try {
      const observed = await execute(
        "timed",
        name,
        selected.role,
        { globalRow: row.globalRow, protocolHash: plan.protocolHash },
        fixture.before,
      );
      assert.equal(observed.result.passed, true);
      const sample = readSample({
        root: observed.root,
        row,
        fixture,
        protocolHash: plan.protocolHash,
        revision: observed.build.revision,
        elfSha256: observed.build.elf.sha256,
        initialize: plan.initialize,
      });
      samples.push(sample);
      save(path.join(observed.root, "sample.json"), sample);
    } catch (error) {
      failures.push({
        row,
        error: error instanceof Error ? (error.stack ?? error.message) : String(error),
      });
      if (!priorDrained || Date.now() + 125000 > ctx.deadline) break;
    }
  }
  assert.deepEqual(await linker(options("final")), tools);
  await caller("work-final");
  const result =
    failures.length === 0 && samples.length === 160
      ? assess(plan.rows, samples)
      : {
          upperBoundsPass: false,
          performanceQualified: false,
          rootReviewRequired: true,
          state: "HOLD_INCOMPLETE_OR_FAILED",
          failures,
          observedRows: samples.map((sample) => sample.row.globalRow),
          unacceptedRows: plan.rows.filter(
            (row) => !samples.some((sample) => sample.row.globalRow === row.globalRow),
          ),
        };
  save(path.join(ctx.root, "assessment.json"), {
    driverIdentity,
    sourcePair: { base: plan.base, head: plan.head },
    untimedExecutions: untimed.length,
    ...result,
    retainedHolds: plan.protocol.preservedHolds,
  });
  save(path.join(ctx.root, "work-complete.json"), {
    allRowsAccounted: true,
    acceptedRows: samples.length,
    failures,
    finishedMs: Date.now(),
    deadline: ctx.deadline,
    priorDrained,
    performanceQualified: false,
  });
  assert.equal(
    result.upperBoundsPass,
    true,
    "registered conditional median gate is not met; complete evidence remains HOLD",
  );
}

try {
  await main();
} catch (error) {
  const root = process.env.VIZE_LINKED_ROOT;
  if (root && path.isAbsolute(root) && fs.existsSync(root))
    save(path.join(root, "work-failure.json"), {
      state: "HOLD_INCOMPLETE_OR_FAILED",
      error: error instanceof Error ? (error.stack ?? error.message) : String(error),
      finishedMs: Date.now(),
      performanceQualified: false,
      rootReviewRequired: true,
      remainingRegisteredRowsMustNotBeRedrawn: true,
      registeredRows: Array.from({ length: 160 }, (_, index) => {
        const globalRow = index + 1,
          directory = path.join(root, "timed", String(globalRow).padStart(4, "0")),
          command = path.join(directory, "command/session.");
        let state = fs.existsSync(path.join(directory, "config.json"))
          ? "configured-unlaunched"
          : "not-configured";
        if (fs.existsSync(`${command}argv0`)) state = "launch-intent-outcome-unknown";
        if (fs.existsSync(`${command}exit.json`)) {
          try {
            const exit = asRecord(parseJson(fs.readFileSync(`${command}exit.json`, "utf8")));
            state =
              exit.state === "not-started" &&
              fs.readFileSync(`${command}status`, "utf8") === "NOT_STARTED\n"
                ? "not-started-by-capture"
                : typeof exit.pid === "number" && Number.isSafeInteger(exit.pid) && exit.pid > 0
                  ? "launched-raw-outcome"
                  : "outcome-without-recorded-launch-pid";
          } catch {
            state = "unreadable-launch-evidence";
          }
        }
        if (fs.existsSync(path.join(directory, "sample.json"))) state = "sample-record-present";
        return { globalRow, state };
      }),
    });
  throw error;
}
