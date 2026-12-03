/** Real unprivileged read denial and recovery-byte custody only; no qualification credit. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { test } from "node:test";
import { archiveRescue } from "../../tools/benchmarks/scripts/tsrx-observation/archive-rescue.ts";
import { beginRetainedObservationCache } from "../../tools/benchmarks/scripts/tsrx-observation/cache-lifecycle.ts";
import { retainReadableFallback } from "../../tools/benchmarks/scripts/tsrx-observation/readable-fallback.ts";
import {
  ARCHIVE_BUDGET_ENV,
  ARCHIVE_STEP_ENV,
  BUDGET_LEDGER_ENV,
  JOB_BUDGET_ENV,
  WORK_BUDGET_ENV,
} from "../../tools/benchmarks/scripts/tsrx-observation/work-budget.ts";

const hash = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");
function fixture() {
  const retained = process.env.TSRX_ARCHIVE_FALLBACK_EVIDENCE;
  if (retained) fs.mkdirSync(retained, { recursive: true });
  const workspace = fs.realpathSync(
    fs.mkdtempSync(join(retained ?? tmpdir(), "tsrx-archive-read-control-")),
  );
  const evidence = join(workspace, "tsrx-cli-evidence");
  fs.mkdirSync(evidence);
  const now = Date.now(),
    originals = new Map(
      [
        WORK_BUDGET_ENV,
        ARCHIVE_BUDGET_ENV,
        ARCHIVE_STEP_ENV,
        JOB_BUDGET_ENV,
        BUDGET_LEDGER_ENV,
      ].map((key) => [key, process.env[key]]),
    );
  process.env[WORK_BUDGET_ENV] = String(now - 60_000);
  process.env[ARCHIVE_BUDGET_ENV] = String(now + 60_000);
  process.env[JOB_BUDGET_ENV] = String(now + 240_000);
  process.env[BUDGET_LEDGER_ENV] = join(workspace, "budget.json");
  delete process.env[ARCHIVE_STEP_ENV];
  fs.writeFileSync(
    process.env[BUDGET_LEDGER_ENV],
    JSON.stringify({ anchorMs: now, qualified: false }),
  );
  const roots: string[] = [];
  return {
    workspace,
    evidence,
    roots,
    cleanup() {
      for (const [key, value] of originals)
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      if (!retained) {
        for (const root of roots) fs.rmSync(root, { recursive: true, force: true });
        fs.rmSync(workspace, { recursive: true, force: true });
      }
    },
  };
}
function regularOnly(directory: string): void {
  for (const name of fs.readdirSync(directory)) {
    const path = join(directory, name),
      info = fs.lstatSync(path);
    assert.equal(info.isSymbolicLink(), false);
    if (info.isDirectory()) regularOnly(path);
    else assert(info.isFile());
  }
}
test("real unreadable early member leaves later raw stdout/status in the configured supplemental upload tree", async () => {
  assert(
    process.getuid && process.getuid() !== 0,
    "physical read-denial control requires an unprivileged POSIX user",
  );
  const f = fixture();
  try {
    const denied = join(f.evidence, "a-unreadable.bin");
    fs.writeFileSync(denied, "denied early archive member");
    fs.chmodSync(denied, 0);
    assert.throws(() => fs.readFileSync(denied), { code: "EACCES" });
    const stdout = Buffer.from([255, 0, 65]),
      status = '{"status":7,"qualified":false}\n';
    fs.writeFileSync(join(f.evidence, "z-later-stdout.bin"), stdout);
    fs.writeFileSync(join(f.evidence, "z-later-status.json"), status);
    const hidden = Buffer.from([0xff, 0, 0xfe, 72]),
      hiddenPath = ".vize-buildinfo/native-raw.bin";
    fs.mkdirSync(join(f.evidence, ".vize-buildinfo"));
    fs.writeFileSync(join(f.evidence, hiddenPath), hidden);
    const lease = beginRetainedObservationCache(f.workspace, join(f.evidence, "owner"));
    f.roots.push(lease.cache.root);
    fs.writeFileSync(join(lease.cache.env.TMPDIR, "original-marker"), "preserved");
    const archive = join(f.workspace, "evidence.tgz");
    const result = await archiveRescue({ workspace: f.workspace, archive });
    assert.equal(result.packaged, false);
    assert.equal(result.errors.at(-1)?.operation, "package-evidence");
    assert.equal(basename(result.owner), "tsrx-archive-evidence");
    const workflow = fs.readFileSync(
      new URL("../../.github/workflows/pr-performance-observation.yml", import.meta.url),
      "utf8",
    );
    assert.equal(workflow.split("\n            tsrx-archive-evidence\n").length - 1, 2);
    assert.equal(workflow.split("\n          include-hidden-files: true\n").length - 1, 2);
    assert.equal(result.readableFallback, join(result.owner, "readable-fallback.json"));
    const report = JSON.parse(fs.readFileSync(result.readableFallback!, "utf8"));
    assert.equal(report.complete, false);
    assert.equal(report.partial, true);
    assert.equal(report.qualification, false);
    assert.equal(report.originalRootsPreserved, true);
    const recovered = join(result.owner, "readable-fallback", "tsrx-cli-evidence");
    assert.deepEqual(fs.readFileSync(join(recovered, "z-later-stdout.bin")), stdout);
    assert.equal(fs.readFileSync(join(recovered, "z-later-status.json"), "utf8"), status);
    assert.deepEqual(fs.readFileSync(join(recovered, hiddenPath)), hidden);
    for (const name of ["z-later-stdout.bin", "z-later-status.json", hiddenPath]) {
      const row = report.files.find(
        (file: { path: string }) => file.path === "tsrx-cli-evidence/" + name,
      );
      assert(row);
      const bytes = fs.readFileSync(join(recovered, name));
      assert.equal(row.bytes, bytes.length);
      assert.equal(row.sha256, hash(bytes));
      assert.equal(row.complete, true);
      assert.equal(row.fsynced, true);
    }
    assert(
      report.attempts.some(
        (row: { path: string; outcome: string }) =>
          row.path === denied && row.outcome === "refused",
      ),
    );
    assert.equal(fs.existsSync(join(recovered, "a-unreadable.bin")), false);
    assert.deepEqual(fs.readFileSync(join(f.evidence, "z-later-stdout.bin")), stdout);
    assert.equal(fs.readFileSync(join(f.evidence, "z-later-status.json"), "utf8"), status);
    assert.deepEqual(fs.readFileSync(join(f.evidence, hiddenPath)), hidden);
    assert(fs.existsSync(lease.cache.root));
    regularOnly(result.owner);
    const partial = spawnSync("tar", ["-tzf", archive], { timeout: 3000, maxBuffer: 1024 * 1024 });
    fs.writeFileSync(
      join(result.owner, "control-partial-list.stdout.bin"),
      partial.stdout ?? Buffer.alloc(0),
    );
    fs.writeFileSync(
      join(result.owner, "control-partial-list.stderr.bin"),
      partial.stderr ?? Buffer.alloc(0),
    );
    fs.writeFileSync(
      join(result.owner, "control-result.json"),
      JSON.stringify(
        {
          syntheticControllerOnly: true,
          native: false,
          qualification: false,
          packaged: result.packaged,
          strictErrors: result.errors,
          originalRoot: lease.cache.root,
          partialTarListedLaterStatus: (partial.stdout ?? Buffer.alloc(0))
            .toString()
            .includes("z-later-status.json"),
          recoveredStdoutSha256: hash(fs.readFileSync(join(recovered, "z-later-stdout.bin"))),
          recoveredStatusSha256: hash(fs.readFileSync(join(recovered, "z-later-status.json"))),
          recoveredHiddenRawSha256: hash(fs.readFileSync(join(recovered, hiddenPath))),
        },
        null,
        2,
      ) + "\n",
    );
  } finally {
    f.cleanup();
  }
});
test("readable fallback records missing roots and refuses leaf/ancestor links while retaining a later readable sibling", () => {
  const f = fixture();
  try {
    const external = join(f.workspace, "external");
    fs.mkdirSync(external);
    fs.writeFileSync(join(external, "secret"), "external bytes");
    fs.symlinkSync(join(external, "secret"), join(f.evidence, "a-leaf-link"));
    fs.symlinkSync(external, join(f.evidence, "b-ancestor-link"));
    fs.writeFileSync(join(f.evidence, "z-readable"), "retained sibling");
    const destination = join(f.workspace, "recovered");
    const report = retainReadableFallback(
      [join(f.workspace, "missing-first"), f.evidence],
      f.workspace,
      destination,
      Date.now() + 10_000,
    );
    assert.equal(report.complete, false);
    assert.equal(report.partial, true);
    assert.equal(report.qualification, false);
    assert.equal(
      fs.readFileSync(join(destination, "tsrx-cli-evidence/z-readable"), "utf8"),
      "retained sibling",
    );
    assert.equal(
      report.attempts.filter((row) => row.operation === "symlink" && row.outcome === "refused")
        .length,
      2,
    );
    assert.equal(fs.existsSync(join(destination, "tsrx-cli-evidence/a-leaf-link")), false);
    assert.equal(fs.existsSync(join(destination, "tsrx-cli-evidence/b-ancestor-link")), false);
    assert.equal(fs.readFileSync(join(external, "secret"), "utf8"), "external bytes");
    regularOnly(destination);
  } finally {
    f.cleanup();
  }
});
test("expired readable recovery stops before new traversal or copies and preserves originals", () => {
  const f = fixture();
  try {
    fs.writeFileSync(join(f.evidence, "raw-status.json"), '{"status":7}');
    const destination = join(f.workspace, "expired-recovery");
    const report = retainReadableFallback([f.evidence], f.workspace, destination, Date.now() - 1);
    assert.equal(report.deadlineExhausted, true);
    assert.equal(report.complete, false);
    assert.equal(report.partial, true);
    assert.equal(report.qualification, false);
    assert.deepEqual(report.files, []);
    assert.equal(fs.existsSync(destination), false);
    assert.equal(fs.readFileSync(join(f.evidence, "raw-status.json"), "utf8"), '{"status":7}');
  } finally {
    f.cleanup();
  }
});
