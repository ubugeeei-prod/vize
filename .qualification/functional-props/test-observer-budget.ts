/** Component-only JSON/ledger/POSIX tar controls; never bootstrap, Rust, Corsa or qualification authority. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { finalizeArchive } from "../../.github/actions/qualify-normal-observer/archive.ts";
import {
  actionRoot,
  digest,
  fixedRoots,
  markCreated,
  plain,
  readBudget,
} from "../../.github/actions/qualify-normal-observer/budget.ts";
import type { ObserverBudget } from "../../.github/actions/qualify-normal-observer/budget.ts";
import {
  captureCommand,
  requireTransport,
} from "../../.github/actions/qualify-normal-observer/command.ts";
import { array, object, readJson } from "./protocol.ts";
import { retainReadableFallback } from "../../.github/actions/qualify-normal-observer/readable-fallback.ts";

const expectedRef = "1".repeat(40),
  driverSha = "2".repeat(40);
const readable = "component-only readable source bytes\n";
interface Context {
  root: string;
  budget: ObserverBudget;
  budgetFile: string;
  ledgerFile: string;
  keep: boolean;
}
function write(file: string, value: unknown): void {
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
}
async function control(label: string, run: (ctx: Context) => void | Promise<void>): Promise<void> {
  const retained = process.env.NORMAL_OBSERVER_CONTROL_ROOT;
  if (retained) fs.mkdirSync(retained, { recursive: true });
  const root = fs.realpathSync(
    fs.mkdtempSync(path.join(retained ?? os.tmpdir(), `budget-${label}-`)),
  );
  const values: Record<string, string> = {
    RUNNER_TEMP: root,
    BENCH_PROFILE: "ci-opt",
    GITHUB_RUN_ID: "component-only-budget-control",
    GITHUB_RUN_ATTEMPT: "1",
    NORMAL_QUALIFICATION_DRIVER_SHA: driverSha,
    GITHUB_OUTPUT: path.join(root, "component-github-output.raw"),
  };
  const saved = new Map([...Object.keys(values), "PATH"].map((name) => [name, process.env[name]]));
  let ctx: Context | null = null,
    completed = false;
  try {
    for (const [name, value] of Object.entries(values)) process.env[name] = value;
    const roots = fixedRoots(),
      now = Date.now() - 1000;
    fs.mkdirSync(roots.budget);
    fs.mkdirSync(roots.build);
    const budget: ObserverBudget = {
      schema: 1,
      startedAtMs: now,
      workDeadlineMs: now + 47 * 60000,
      captureDeadlineMs: now + 49 * 60000,
      archiveDeadlineMs: now + 52 * 60000,
      uploadDeadlineMs: now + 57 * 60000,
      run: values.GITHUB_RUN_ID!,
      attempt: "1",
      profile: "ci-opt",
      driverSha,
      actionRef: expectedRef,
      actionRepository: "ubugeeei-prod/vize",
      ownerFiles: Object.fromEntries(
        fs
          .readdirSync(actionRoot)
          .sort()
          .map((name) => [name, digest(plain(path.join(actionRoot, name)))]),
      ),
      // Deliberate fixture metadata, never an initializeBudget or actual executable-custody claim.
      node: {
        version: "v24.14.0",
        executable: process.execPath,
        sha256: digest(Buffer.from("component-only-node-record")),
      },
      roots,
    };
    ctx = {
      root,
      budget,
      budgetFile: path.join(roots.budget, "budget.json"),
      ledgerFile: path.join(roots.budget, "creation-ledger.json"),
      keep: Boolean(retained),
    };
    write(ctx.budgetFile, budget);
    write(ctx.ledgerFile, {
      build: { path: roots.build, created: true },
      preflight: { path: roots.preflight, created: false },
      policy: { path: roots.policy, created: false },
    });
    fs.writeFileSync(path.join(roots.build, "readable.txt"), readable);
    write(path.join(root, "component-only.json"), {
      fixture: label,
      fakeJob: values.GITHUB_RUN_ID,
      bootstrap: false,
      native: false,
      normalPreflight: false,
      performance: false,
    });
    await run(ctx);
    write(path.join(root, "component-result.json"), { passed: true, componentOnly: true });
    completed = true;
  } catch (error: unknown) {
    write(path.join(root, "component-result.json"), {
      passed: false,
      componentOnly: true,
      error: String(error),
      originalRootsPreserved: true,
    });
    throw error;
  } finally {
    for (const [name, value] of saved) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    // Unexpected failures and expected physical archive refusals retain all raw evidence.
    if (completed && ctx !== null && !ctx.keep) fs.rmSync(root, { recursive: true });
  }
}
function verifyReadableFallback(value: unknown, destination: string, ctx: Context): void {
  const manifest = object(value),
    relative = path.basename(ctx.budget.roots.build) + "/readable.txt";
  assert.equal(manifest.complete, false);
  assert.equal(manifest.qualification, false);
  assert.equal(manifest.partial, true);
  assert.equal(manifest.destination, destination);
  assert.equal(manifest.originalRootsPreserved, true);
  const retained = array(manifest.files)
    .map(object)
    .find((row) => row.path === relative);
  assert.ok(retained);
  const bytes = fs.readFileSync(path.join(destination, relative));
  assert.equal(bytes.toString(), readable);
  assert.equal(retained.bytes, bytes.length);
  assert.equal(retained.sha256, digest(bytes));
  assert.equal(retained.complete, true);
  assert.equal(retained.fsynced, true);
}
async function archiveRefusal(ctx: Context): Promise<Record<string, unknown>> {
  ctx.keep = true;
  await assert.rejects(finalizeArchive(expectedRef));
  const failure = object(readJson(path.join(ctx.budget.roots.upload, "archive-failure.json")));
  assert.equal(failure.complete, false);
  assert.equal(failure.qualification, false);
  assert.equal(failure.originalRootsPreserved, true);
  assert.equal(
    fs.readFileSync(path.join(ctx.budget.roots.build, "readable.txt"), "utf8"),
    readable,
  );
  assert.ok(fs.existsSync(ctx.budgetFile));
  verifyReadableFallback(
    readJson(path.join(ctx.budget.roots.upload, "readable-fallback.json")),
    path.join(ctx.budget.roots.upload, "readable-fallback"),
    ctx,
  );
  return failure;
}
async function inspectReadablePartial(ctx: Context): Promise<void> {
  const archive = path.join(ctx.budget.roots.upload, "normal-cli-ci-opt.tgz");
  assert.ok(fs.statSync(archive).size > 0, "actual partial tar bytes retained");
  const result = await captureCommand({
    command: [
      "tar",
      "--extract",
      "--gzip",
      "--to-stdout",
      "--file",
      archive,
      path.basename(ctx.budget.roots.build) + "/readable.txt",
    ],
    cwd: ctx.root,
    env: Object.fromEntries(
      ["HOME", "PATH"]
        .filter((key) => process.env[key] !== undefined)
        .map((key) => [key, process.env[key]]),
    ),
    rawDirectory: path.join(ctx.budget.roots.upload, "component-partial-inspection"),
    budget: ctx.budget,
    phase: "archive",
    maximumPayloadMs: 3000,
  });
  requireTransport(result);
  assert.equal(result.direct.status, 0);
  assert.equal(fs.readFileSync(result.stdoutFile, "utf8"), readable);
}

test("component budget rejects foreign run profile source owner and every altered deadline", async () => {
  await control("identity", (ctx) => {
    assert.deepEqual(readBudget(expectedRef), ctx.budget);
    assert.throws(() => readBudget("3".repeat(40)));
    const mutations: ((row: ObserverBudget) => void)[] = [
      (row) => {
        row.run = "foreign-run";
      },
      (row) => {
        row.attempt = "2";
      },
      (row) => {
        row.profile = "release";
      },
      (row) => {
        row.actionRef = "3".repeat(40);
      },
      (row) => {
        row.driverSha = "3".repeat(40);
      },
      (row) => {
        row.actionRepository = "foreign/repo";
      },
      (row) => {
        row.roots.build += "-foreign";
      },
      (row) => {
        row.ownerFiles = {};
      },
      (row) => {
        row.node.version = "v25.0.0";
      },
      (row) => {
        row.node.executable = "relative-node";
      },
      (row) => {
        row.node.sha256 = "invalid";
      },
      (row) => {
        row.startedAtMs = Date.now() + 100000;
      },
      (row) => {
        row.workDeadlineMs++;
      },
      (row) => {
        row.captureDeadlineMs++;
      },
      (row) => {
        row.archiveDeadlineMs++;
      },
      (row) => {
        row.uploadDeadlineMs++;
      },
    ];
    for (const mutate of mutations) {
      const changed = structuredClone(ctx.budget);
      mutate(changed);
      write(ctx.budgetFile, changed);
      assert.throws(() => readBudget(expectedRef));
    }
    write(ctx.budgetFile, ctx.budget);
    assert.deepEqual(readBudget(expectedRef), ctx.budget);
    const expired = retainReadableFallback(
      [ctx.budget.roots.build],
      ctx.root,
      path.join(ctx.root, "expired-copy"),
      Date.now() - 1,
    );
    write(path.join(ctx.root, "expired-fallback.json"), expired);
    assert.equal(expired.deadlineExhausted, true);
    assert.equal(expired.complete, false);
    assert.equal(expired.files.length, 0);
    assert.equal(fs.existsSync(expired.destination), false);
  });
});

test("component creation ledger requires exact selected path type and one fresh transition", async () => {
  await control("ledger", (ctx) => {
    const roots = ctx.budget.roots,
      initial = readJson(ctx.ledgerFile);
    assert.throws(() => markCreated(expectedRef, "preflight"));
    fs.mkdirSync(roots.preflight);
    markCreated(expectedRef, "preflight");
    assert.equal(object(object(readJson(ctx.ledgerFile)).preflight).created, true);
    assert.throws(() => markCreated(expectedRef, "preflight"));
    fs.writeFileSync(roots.policy, "component-policy\n");
    markCreated(expectedRef, "policy");
    assert.equal(object(object(readJson(ctx.ledgerFile)).policy).created, true);
    for (const changed of [
      { ...object(initial), preflight: { path: roots.preflight + "-foreign", created: false } },
      { ...object(initial), preflight: { path: roots.preflight, created: "false" } },
    ]) {
      write(ctx.ledgerFile, changed);
      assert.throws(() => markCreated(expectedRef, "preflight"));
    }
    write(ctx.ledgerFile, initial);
    fs.rmSync(roots.preflight, { recursive: true });
    fs.writeFileSync(roots.preflight, "wrong physical type");
    assert.throws(() => markCreated(expectedRef, "preflight"));
    fs.rmSync(roots.preflight);
    fs.symlinkSync(roots.build, roots.preflight, "dir");
    assert.throws(() => markCreated(expectedRef, "preflight"));
    const destination = path.join(ctx.root, "bounded-copy");
    const recovered = retainReadableFallback(
      [path.dirname(ctx.root), roots.preflight, roots.build],
      ctx.root,
      destination,
      Date.now() + 10000,
    );
    write(path.join(ctx.root, "bounded-fallback.json"), recovered);
    verifyReadableFallback(recovered, destination, ctx);
    assert.equal(recovered.files.length, 1);
    assert.ok(
      recovered.attempts.some((row) => row.operation === "symlink" && row.outcome === "refused"),
    );
    assert.ok(
      recovered.attempts.some(
        (row) =>
          row.path === path.dirname(ctx.root) &&
          row.operation === "root" &&
          row.outcome === "refused",
      ),
    );
    const overlapping = retainReadableFallback(
      [roots.build],
      ctx.root,
      path.join(roots.build, "forbidden-copy"),
      Date.now() + 10000,
    );
    write(path.join(ctx.root, "overlap-fallback.json"), overlapping);
    assert.equal(overlapping.files.length, 0);
    assert.equal(fs.existsSync(overlapping.destination), false);
  });
});

test(
  "physical strict tar keeps complete bytes original roots and explicit never-created omissions",
  { timeout: 10000 },
  async () => {
    await control("archive-success", async (ctx) => {
      await finalizeArchive(expectedRef);
      const roots = ctx.budget.roots,
        status = object(readJson(path.join(roots.upload, "archive-status.json")));
      assert.equal(status.complete, true);
      assert.equal(status.strictTar, true);
      assert.equal(status.inputStable, true);
      assert.equal(status.originalRootsPreserved, true);
      assert.equal(status.performanceQualification, false);
      assert.equal(status.normalPreflightQualification, false);
      assert.deepEqual(
        array(status.absentNeverCreated).map((row) => object(row).label),
        ["preflight", "policy"],
      );
      const archive = path.join(roots.upload, "normal-cli-ci-opt.tgz");
      assert.equal(status.sha256, digest(fs.readFileSync(archive)));
      assert.equal(status.bytes, fs.statSync(archive).size);
      assert.equal(fs.readFileSync(path.join(roots.build, "readable.txt"), "utf8"), readable);
      assert.ok(fs.existsSync(ctx.budgetFile));
      assert.equal(fs.existsSync(roots.preflight), false);
      assert.equal(fs.existsSync(roots.policy), false);
      for (const label of ["archive-create", "archive-list"]) {
        const directory = path.join(roots.upload, label);
        assert.equal(object(readJson(path.join(directory, "direct-status.json"))).status, 0);
        assert.equal(
          object(object(readJson(path.join(directory, "group-status.json"))).finalization)
            .confirmed,
          true,
        );
        assert.equal(fs.readFileSync(path.join(directory, "stderr.raw")).length, 0);
        assert.equal(
          array(object(readJson(path.join(directory, "intent.json"))).command).includes(
            "--ignore-failed-read",
          ),
          false,
        );
      }
    });
  },
);

test(
  "missing created root is refused by real tar while readable partial data and failures survive",
  { timeout: 10000 },
  async () => {
    await control("missing-created", async (ctx) => {
      const ledger = object(readJson(ctx.ledgerFile));
      object(ledger.preflight).created = true;
      write(ctx.ledgerFile, ledger);
      await archiveRefusal(ctx);
      const upload = ctx.budget.roots.upload;
      assert.notEqual(
        object(readJson(path.join(upload, "archive-create/direct-status.json"))).status,
        0,
      );
      assert.ok(
        array(object(readJson(path.join(upload, "archive-inputs.json"))).issues).length > 0,
      );
      assert.equal(fs.existsSync(path.join(upload, "archive-status.json")), false);
      await inspectReadablePartial(ctx);
    });
  },
);

test("corrupt or foreign archive ledger refuses before admission and retains readable original data", async () => {
  for (const kind of ["invalid-json", "extra-key", "foreign-path"])
    await control(kind, async (ctx) => {
      if (kind === "invalid-json") fs.writeFileSync(ctx.ledgerFile, "{not JSON");
      else {
        const ledger = object(readJson(ctx.ledgerFile));
        if (kind === "extra-key") ledger.foreign = { path: "foreign", created: false };
        else object(ledger.policy).path = ctx.budget.roots.policy + "-foreign";
        write(ctx.ledgerFile, ledger);
      }
      await archiveRefusal(ctx);
      assert.equal(fs.existsSync(path.join(ctx.budget.roots.upload, "archive-status.json")), false);
    });
});

test(
  "physical read denial refuses strict custody without hiding later readable archive members",
  { timeout: 10000 },
  async () => {
    await control("read-denial", async (ctx) => {
      assert.notEqual(
        process.getuid?.(),
        0,
        "actual permission denial requires an unprivileged component runner",
      );
      const blocked = path.join(ctx.budget.roots.build, "a-unreadable.txt");
      fs.writeFileSync(blocked, "retained unreadable source\n");
      fs.chmodSync(blocked, 0);
      try {
        assert.throws(
          () => fs.readFileSync(blocked),
          (error: unknown) =>
            error instanceof Error &&
            "code" in error &&
            ["EACCES", "EPERM"].includes(String(error.code)),
        );
        await archiveRefusal(ctx);
        assert.notEqual(
          object(readJson(path.join(ctx.budget.roots.upload, "archive-create/direct-status.json")))
            .status,
          0,
        );
        assert.ok(
          array(
            object(readJson(path.join(ctx.budget.roots.upload, "archive-inputs.json"))).issues,
          ).some((issue) => typeof issue === "string" && issue.includes(blocked)),
        );
        const fallback = object(
          readJson(path.join(ctx.budget.roots.upload, "readable-fallback.json")),
        );
        assert.ok(
          array(fallback.attempts)
            .map(object)
            .some((row) => row.path === blocked && row.outcome === "refused"),
        );
        assert.equal(
          fs.existsSync(
            path.join(
              ctx.budget.roots.upload,
              "readable-fallback",
              path.basename(ctx.budget.roots.build),
              "a-unreadable.txt",
            ),
          ),
          false,
        );
      } finally {
        fs.chmodSync(blocked, 0o600);
      }
      assert.equal(fs.readFileSync(blocked, "utf8"), "retained unreadable source\n");
    });
  },
);

test(
  "missing tar retains raw launch status failure metadata and all original readable roots",
  { timeout: 10000 },
  async () => {
    await control("missing-tar", async (ctx) => {
      const emptyPath = path.join(ctx.root, "empty-path");
      fs.mkdirSync(emptyPath);
      process.env.PATH = emptyPath;
      await archiveRefusal(ctx);
      const directory = path.join(ctx.budget.roots.upload, "archive-create");
      const direct = object(readJson(path.join(directory, "direct-status.json")));
      assert.equal(direct.status, -2);
      assert.equal(direct.pid, null);
      assert.equal(direct.signal, null);
      assert.match(String(direct.nativeError), /ENOENT/u);
      assert.ok(
        fs.existsSync(path.join(directory, "stdout.raw")) &&
          fs.existsSync(path.join(directory, "stderr.raw")),
      );
      assert.equal(fs.existsSync(path.join(ctx.budget.roots.upload, "archive-status.json")), false);
    });
  },
);
