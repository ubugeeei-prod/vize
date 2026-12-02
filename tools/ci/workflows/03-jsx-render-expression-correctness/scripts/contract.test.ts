import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { Commands, type CommandResult } from "./commands.ts";
import {
  hash,
  errorDetails,
  rawUtf8,
  listedTests,
  historicalCfgUnexecuted,
  read,
  repairDiffArgs,
  rustResults,
  rustCases,
  sourceRef,
  verifyRepairStep,
  workDeadline,
  type RustCase,
} from "./contract.ts";

const spec: RustCase = {
  id: "focused",
  package: "vize_l2",
  selector: ["--test", "render_expr"],
  exact: 1,
  required: ["real_case"],
};
const successful =
  "test real_case ... ok\n\ntest result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s\n";
function retainControl(row: CommandResult) {
  const capture = process.env.JSX_CORRECTNESS_CONTROL_CAPTURE;
  if (!capture) return;
  fs.mkdirSync(capture, { recursive: true });
  fs.cpSync(path.dirname(row.stdout), path.join(capture, row.id), {
    recursive: true,
    errorOnExist: true,
    force: false,
  });
}
test("aggregate packet failures retain every nested per-route assertion cause", () => {
  let assertion: unknown;
  try {
    assert.deepEqual({ code: "changed" }, { code: "original" });
  } catch (error) {
    assertion = error;
  }
  const detail = errorDetails(
    new AggregateError(
      [
        new Error("route0/native/map=false", { cause: assertion }),
        new Error("route19/babel/map=true", { cause: new Error("public key order changed") }),
      ],
      "two routes differ",
    ),
  );
  const persisted = JSON.parse(JSON.stringify(detail));
  assert.equal(persisted.errors.length, 2);
  assert.match(persisted.errors[0].message, /route0\/native/);
  assert.match(persisted.errors[0].cause.message, /changed/);
  assert.match(persisted.errors[0].cause.message, /original/);
  assert.match(persisted.errors[1].message, /route19\/babel/);
  assert.match(persisted.errors[1].cause.message, /public key order changed/);
});
test("case census requires every selected name and refuses zero, filtered, truncated or new ignored results", () => {
  assert.deepEqual(listedTests("real_case: test\n\n1 test, 0 benchmarks\n"), ["real_case"]);
  assert.deepEqual(rustResults(successful, ["real_case"], spec, process.cwd()), [
    { name: "real_case", outcome: "ok", reason: null },
  ]);
  for (const text of [
    "",
    successful.replace("0 filtered out", "1 filtered out"),
    successful.replace("test real_case ... ok\n", ""),
    successful.replace("test real_case ... ok", "test other ... ok"),
    successful
      .replace("test real_case ... ok", "test real_case ... ignored, new reason")
      .replace("1 passed; 0 failed; 0 ignored", "0 passed; 0 failed; 1 ignored"),
  ])
    assert.throws(() => rustResults(text, ["real_case"], spec, process.cwd()));
  assert.throws(() => listedTests("0 tests, 0 benchmarks\n"));
});
test("failed commands retain exact argv, both raw streams and nonzero outcome without retry", async () => {
  const evidence = fs.mkdtempSync(path.join(os.tmpdir(), "jsx-correctness-command-"));
  try {
    const deadline = process.hrtime.bigint() + 10_000_000_000n;
    const runner = new Commands(evidence, process.env, () => deadline);
    const argv = [
      process.execPath,
      "-e",
      "process.stdout.write('actual stdout');process.stderr.write('actual stderr');process.exitCode=3",
    ];
    const row = await runner.run("constructed-failure", argv, process.cwd());
    retainControl(row);
    assert.equal(row.status, 3);
    assert.equal(row.error, null);
    assert.equal(row.signal, null);
    assert.equal(fs.readFileSync(row.stdout, "utf8"), "actual stdout");
    assert.equal(fs.readFileSync(row.stderr, "utf8"), "actual stderr");
    assert.deepEqual(read(path.join(evidence, "commands.json")), [{ ...row, argv }]);
    assert.equal(runner.rows.length, 1);
  } finally {
    fs.rmSync(evidence, { recursive: true, force: true });
  }
});
test("first-step budget fixes80minutes work plus10minutes archive inside the original90minutes", () => {
  const started = process.hrtime.bigint() - 1_000_000n;
  const value = {
    schema: "vize.jsx-correctness.budget/v1",
    observer: "fixed-observer",
    startedNs: started.toString(),
    workDeadlineNs: (started + 80n * 60n * 1_000_000_000n).toString(),
    archiveDeadlineNs: (started + 90n * 60n * 1_000_000_000n).toString(),
  };
  assert.equal(workDeadline(value, "fixed-observer"), BigInt(value.workDeadlineNs));
  for (const changed of [
    { observer: "other-observer" },
    { workDeadlineNs: (BigInt(value.workDeadlineNs) + 1n).toString() },
    { archiveDeadlineNs: (BigInt(value.archiveDeadlineNs) + 1n).toString() },
  ])
    assert.throws(() => workDeadline({ ...value, ...changed }, "fixed-observer"));
});
test("late commands refuse launch and retain terminal empty streams and source phases", async () => {
  const evidence = fs.mkdtempSync(path.join(os.tmpdir(), "jsx-late-command-"));
  try {
    const marker = path.join(evidence, "must-not-exist");
    const phases: string[] = [];
    const deadline = process.hrtime.bigint() - 1n;
    const runner = new Commands(
      evidence,
      process.env,
      () => deadline,
      (_, phase) => phases.push(phase),
    );
    const row = await runner.run(
      "late",
      [
        process.execPath,
        "-e",
        "require('node:fs').writeFileSync(process.argv[1], 'launched')",
        marker,
      ],
      process.cwd(),
    );
    retainControl(row);
    assert.equal(row.launchRefused, true);
    assert.equal(row.finalized, true);
    assert.equal(row.process, null);
    assert.equal(row.status, null);
    assert.match(row.error!, /deadline expired before launch/);
    assert.equal(fs.existsSync(marker), false);
    assert.deepEqual(phases, ["before", "after"]);
    assert.equal(fs.readFileSync(row.stdout).length, 0);
    assert.equal(fs.readFileSync(row.stderr).length, 0);
    assert.equal((read(path.join(evidence, "commands.json")) as unknown[]).length, 1);
  } finally {
    fs.rmSync(evidence, { recursive: true, force: true });
  }
});
test("bounded owned-group timeout and exit0orphans always refuse qualification", async () => {
  const evidence = fs.mkdtempSync(path.join(os.tmpdir(), "jsx-owned-group-"));
  try {
    for (const [id, program] of [
      [
        "timeout",
        "process.stdout.write('raw timeout');process.stderr.write('raw stderr');setInterval(()=>{},1000)",
      ],
      [
        "exit0orphan",
        "const {spawn}=require('node:child_process');process.stdout.write('raw parent');const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'inherit'});child.unref()",
      ],
    ]) {
      const deadline = process.hrtime.bigint() + 2_000_000_000n;
      const runner = new Commands(evidence, process.env, () => deadline);
      const row = await runner.run(id!, [process.execPath, "-e", program!], process.cwd());
      retainControl(row);
      assert.equal(row.finalized, true);
      assert.equal(row.launchRefused, false);
      assert.ok(row.error, "neither timeout nor residual descendants may pass");
      assert.ok(row.process);
      assert.equal(row.process.cleanup.killAttempted, true);
      assert.ok(row.process.timeoutMs <= 2_000);
      assert.equal(
        row.process.executionTimeoutMs + row.process.cleanupReserveMs,
        row.process.timeoutMs,
      );
      assert.ok(fs.readFileSync(row.stdout, "utf8").startsWith("raw "));
      const persisted = read(path.join(evidence, "commands", id!, "command.json")) as typeof row;
      assert.deepEqual(persisted, row);
      if (id === "exit0orphan") {
        assert.equal(row.status, 0);
        assert.equal(row.process.cleanup.residualAtClose, true);
      }
    }
  } finally {
    fs.rmSync(evidence, { recursive: true, force: true });
  }
});
test("raw bytes and terminal status persist before fatalUTF8 decoding", async () => {
  const evidence = fs.mkdtempSync(path.join(os.tmpdir(), "jsx-invalid-utf8-"));
  try {
    const deadline = process.hrtime.bigint() + 10_000_000_000n;
    const runner = new Commands(evidence, process.env, () => deadline);
    const row = await runner.run(
      "invalid-utf8",
      [
        process.execPath,
        "-e",
        "process.stdout.write(Buffer.from([255]));process.stderr.write('retained stderr')",
      ],
      process.cwd(),
    );
    retainControl(row);
    assert.equal(row.status, 0);
    assert.equal(row.error, null);
    assert.equal(row.process!.cleanup.confirmed, true);
    assert.deepEqual(fs.readFileSync(row.stdout), Buffer.from([255]));
    assert.equal(fs.readFileSync(row.stderr, "utf8"), "retained stderr");
    assert.equal(
      (read(path.join(evidence, "commands", "invalid-utf8", "command.json")) as typeof row)
        .finalized,
      true,
    );
    assert.throws(() => rawUtf8(row.stdout), TypeError);
  } finally {
    fs.rmSync(evidence, { recursive: true, force: true });
  }
});
test("causal repair custody is independent of Git abbreviation and rejects changed paths, hashes and inverse trees", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "jsx-repair-control-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root });
  try {
    git("init", "--quiet");
    git("config", "user.name", "Repair control");
    git("config", "user.email", "repair-control@example.invalid");
    fs.writeFileSync(path.join(root, "source.txt"), "original source\n");
    git("add", "source.txt");
    git("commit", "--quiet", "-m", "test: original source");
    const baselineRef = git("rev-parse", "HEAD").toString().trim();
    const baselineTree = git("rev-parse", "HEAD^{tree}").toString().trim();
    fs.writeFileSync(path.join(root, "source.txt"), "reviewed source\n");
    git("add", "source.txt");
    git("commit", "--quiet", "-m", "fix: reviewed source");
    const candidateRef = git("rev-parse", "HEAD").toString().trim();
    const candidateTree = git("rev-parse", "HEAD^{tree}").toString().trim();
    const row = {
      baselineRef,
      baselineTree,
      candidateRef,
      candidateTree,
      changedPaths: ["source.txt"],
      scope: "constructed source-only control",
      patchArgs: repairDiffArgs,
      forwardPatchSha256: hash(git(...repairDiffArgs, baselineRef, candidateRef, "--")),
      inversePatchSha256: hash(git(...repairDiffArgs, candidateRef, baselineRef, "--")),
    };
    const originalStatus = git("status", "--porcelain=v1").toString();
    for (const abbreviation of ["7", "40", "auto"]) {
      git("config", "core.abbrev", abbreviation);
      const actual = verifyRepairStep(row, root);
      assert.equal(actual.appliedInverseTree, baselineTree);
      assert.equal(actual.appliedForwardTree, candidateTree);
    }
    for (const changed of [
      { changedPaths: ["unreviewed.txt"] },
      { forwardPatchSha256: "0".repeat(64) },
      { inversePatchSha256: "0".repeat(64) },
      { baselineTree: candidateTree },
      { candidateTree: baselineTree },
      { baselineRef: candidateRef },
    ])
      assert.throws(() => verifyRepairStep({ ...row, ...changed }, root));
    assert.equal(git("status", "--porcelain=v1").toString(), originalStatus);
    assert.equal(git("rev-parse", "HEAD").toString().trim(), candidateRef);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
test("authenticated CFG inventory keeps13positive names and only3original UNEXECUTED cases", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "jsx-cfg-inventory-"));
  try {
    for (const file of new Set(Object.values(historicalCfgUnexecuted).map((row) => row.file))) {
      const current = path.join(process.cwd(), file);
      const bytes = fs.existsSync(current)
        ? fs.readFileSync(current)
        : execFileSync("git", ["show", `HEAD:${file}`], { cwd: process.cwd() });
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      fs.writeFileSync(path.join(root, file), bytes);
    }
    const listBytes = fs.readFileSync(new URL("../historical-cfg/listed.txt", import.meta.url));
    const resultBytes = fs.readFileSync(new URL("../historical-cfg/results.txt", import.meta.url));
    assert.equal(
      hash(listBytes),
      "88cb722a5f479e8ed0fc2800c46b0a73fb76532eca87ca6d773113d205a19327",
    );
    assert.equal(
      hash(resultBytes),
      "c37fa68052ff9db153b99ae6f96066af89d677e49d8b1bd92efe3cbed41bd0cd",
    );
    const listed = listedTests(listBytes.toString("utf8"));
    const text = resultBytes.toString("utf8");
    const spec = rustCases.find((row) => row.id === "cfg-oracle")!;
    const rows = rustResults(text, listed, spec, root);
    assert.equal(rows.filter((row) => row.outcome === "ok").length, 13);
    assert.equal(rows.filter((row) => row.outcome === "ignored").length, 3);
    const positive = rows.find((row) => row.outcome === "ok")!.name;
    for (const changed of [
      text.replace(
        `test ${positive} ... ok`,
        `test ${positive} ... ignored, NUL-delimited list of original Vue files`,
      ),
      text.replace(`test ${positive} ... ok\n`, ""),
      text.replace(`test ${positive} ... ok`, "test unreviewed ... ok"),
      text.replace("ignored, NUL-delimited list of original Vue files", "ignored, changed reason"),
      text.replace(
        "test composed::original_templates ... ignored, NUL-delimited list of original Vue files",
        "test composed::original_templates ... ok",
      ),
      text.replace("0 filtered out", "1 filtered out"),
    ])
      assert.throws(() => rustResults(changed, listed, spec, root));
    assert.throws(() => rustResults(text, listed.slice(1), spec, root));
    assert.throws(() => rustResults(text, listed, { ...spec, selector: ["--lib"] }, root));
    const file = path.join(root, historicalCfgUnexecuted["composed::original_templates"].file);
    fs.appendFileSync(file, "\n");
    assert.throws(() => rustResults(text, listed, spec, root));
    assert.equal(sourceRef, "d8440544139f004a86b546d6c86c96e1b2a6e188");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
