import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CHECK_VUE_MODES, checkProjects, checkSelectors } from "./check-five-case.ts";
import type { CheckCapture } from "./check-five-case-worker.ts";
import { compilerPlatform, type CompilerReceiptContext } from "./compiler-five-case-receipts.ts";
import { fileSha256 } from "./compiler-five-case-validation.ts";
import { verifyNativeLibc } from "./native-libc.ts";
import { buildV1SupportMatrix } from "./support-matrix.ts";
import {
  buildV1FiveCaseShardPlan,
  digestV1FiveCaseValue as digest,
  sealV1FiveCaseReceipt,
  sealV1FiveCaseReceiptBundle,
  V1_FIVE_CASE_RECEIPT_SCHEMA,
  V1_FIVE_CASE_RECEIPT_BUNDLE_SCHEMA,
  validateV1FiveCaseReceiptBundles,
} from "./five-case-receipts.ts";

const fixtureDirectory = "tests/fixtures/qualification/v1-check-five-case";

function checkPacket(capture: CheckCapture, id: string) {
  const rows = capture.projects.flatMap((p) =>
    p.cases.filter((row) => row.id === id).map((row) => ({ row, control: p.control })),
  );
  assert.equal(rows.length, 1);
  const { row, control } = rows[0]!;
  const files = row.report.files;
  return {
    diagnosticsSha256: digest({ files, control: control.report }),
    authoredRangesSha256: digest(
      files.map(({ file, diagnostics }, index) => ({
        file,
        text: row.files[index]!.text,
        positions: diagnostics.map((d) => /^error:\d+:\d+/u.exec(d)![0]),
      })),
    ),
    editsSha256: digest(row.edits),
    generatedOutputSha256: digest({ report: row.report, progress: row.progress }),
    orderingSha256: digest({
      files: files.map((f) => f.file),
      programs: row.report.programs.map((p) => p.files),
      diagnostics: files.map((f) => f.diagnostics),
    }),
    exitBehaviorSha256: digest({ status: row.status, control: control.status }),
  };
}

export function checkBundles(
  context: CompilerReceiptContext,
  binary: string,
  attempts: CheckCapture[],
) {
  assert.equal(attempts.length, 2);
  const platform = compilerPlatform(context);
  const version = context.runtimeBun ?? context.runtimeNode?.slice(1).split(".")[0];
  assert.ok(version, "missing observed host runtime");
  assert.ok(context.runtimeBun ? version === "1.3.14" : version === "22" || version === "24");
  assert.match(context.buildToken, /^[0-9a-f]{32}$/u);
  const expected = checkProjects();
  for (const capture of attempts) {
    assert.equal(capture.bun, context.runtimeBun);
    assert.equal(capture.node, context.runtimeBun ? "v24.3.0" : context.runtimeNode);
    assert.equal(capture.os, platform.os);
    assert.equal(capture.architecture, platform.architecture);
    verifyNativeLibc(platform, capture);
    assert.equal(capture.binary, binary);
    assert.equal(capture.sha256, context.binarySha256);
    assert.equal(capture.token, context.buildToken);
    assert.deepEqual(capture.projects, expected);
  }
  const matrix = buildV1SupportMatrix();
  const selectors = checkSelectors();
  const fixtureSha256 = digest(expected);
  const identity = {
    mode: "release" as const,
    sourceSha: context.candidate,
    candidateSha: context.candidate,
    runId: context.run,
    runAttempt: context.runAttempt,
  };
  const bundles = buildV1FiveCaseShardPlan(matrix, "release", 8).shards.flatMap((shard) => {
    const owner = { ...identity, shardIndex: shard.index, shardTotal: shard.total };
    const receipts = selectors
      .filter((row) => shard.selectorIds.includes(row.id))
      .map((selector) => {
        const runtime = {
          name: context.runtimeBun ? "bun" : "node",
          version,
          ...platform,
          vue: selector.vue,
        };
        return sealV1FiveCaseReceipt({
          ...owner,
          schema: V1_FIVE_CASE_RECEIPT_SCHEMA,
          id: "vize-check:" + selector.id,
          selectorId: selector.id,
          selectorSha256: selector.selectorSha256,
          combinationId: selector.combinationId,
          case: selector.case,
          job: context.job,
          outcome: "passed",
          reason: null,
          fixtureSha256,
          dependencySha256: context.dependencySha256,
          runtime,
          runtimeSha256: digest(runtime),
          sourceBinarySha256: attempts[0]!.sha256,
          candidateBinarySha256: attempts[1]!.sha256,
          sourcePacket: checkPacket(attempts[0]!, selector.id),
          candidatePacket: checkPacket(attempts[1]!, selector.id),
        });
      });
    return receipts.length
      ? [
          sealV1FiveCaseReceiptBundle({
            ...owner,
            schema: V1_FIVE_CASE_RECEIPT_BUNDLE_SCHEMA,
            id: "vize-check:shard-" + shard.index,
            receipts,
          }),
        ]
      : [];
  });
  validateV1FiveCaseReceiptBundles(matrix, bundles);
  return bundles;
}

/** One project per Vue mode, installed from its own frozen lockfile. */
function installWorkspace(root: string, workspace: string) {
  const windowsNpm = path.join(path.dirname(process.execPath), "node_modules/npm/bin/npm-cli.js");
  const npm = process.platform === "win32" ? [process.execPath, windowsNpm] : ["npm"];
  for (const vue of Object.keys(CHECK_VUE_MODES)) {
    const project = path.join(workspace, "vue-" + vue);
    mkdirSync(project);
    for (const file of ["package.json", "package-lock.json"])
      copyFileSync(path.join(root, fixtureDirectory, "vue-" + vue, file), path.join(project, file));
    execFileSync(npm[0]!, [...npm.slice(1), "ci", "--ignore-scripts", "--no-audit", "--no-fund"], {
      cwd: project,
      stdio: "inherit",
    });
  }
}

/**
 * Runs the packaged launcher, `npm/cli/bin/vize check`, on the native image that
 * the qualification job already built: the launcher runs the CLI inside it.
 */
export function produceCheck(
  shared: CompilerReceiptContext,
  root: string,
  binary: string,
  raw: string,
  bundles: string,
  executable: string,
) {
  const launcher = path.join(root, "npm/cli/bin/vize");
  const locks = Object.keys(CHECK_VUE_MODES).map(
    (vue) => `${fixtureDirectory}/vue-${vue}/package-lock.json`,
  );
  const context = {
    ...shared,
    dependencySha256: digest({
      shared: shared.dependencySha256,
      locks: Object.fromEntries(locks.map((file) => [file, fileSha256(path.join(root, file))])),
    }),
  };
  const attempts = ["source", "candidate"].map((lane) => {
    const directory = path.join(raw, "check-" + lane);
    mkdirSync(directory);
    const output = path.join(directory, "check.json");
    const workspace = realpathSync(mkdtempSync(path.join(tmpdir(), "vize-check-")));
    try {
      installWorkspace(root, workspace);
      const { status, signal, error, stdout, stderr } = spawnSync(
        executable,
        [
          path.join(root, "tools/support/compat/v1/check-five-case-worker.ts"),
          launcher,
          workspace,
          output,
        ],
        { cwd: root, encoding: "utf8", timeout: 300_000 },
      );
      const result = { status, signal, error: error?.message ?? null, stdout, stderr };
      writeFileSync(path.join(directory, "process.json"), JSON.stringify(result, null, 2));
      assert.deepEqual(result, { status: 0, signal: null, error: null, stdout: "", stderr: "" });
      return JSON.parse(readFileSync(output, "utf8")) as CheckCapture;
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  });
  const verified = checkBundles(context, binary, attempts);
  for (const bundle of verified)
    writeFileSync(
      path.join(bundles, "vize-check-" + bundle.shardIndex + ".json"),
      JSON.stringify(bundle, null, 2),
      { flag: "wx" },
    );
  console.log(
    `Verified ${checkSelectors().length} vize check selectors through the packaged launcher in two independent processes`,
  );
  return { context, bundles: verified };
}
