/** Tiny raw-custody controller fixtures; rescued markers never qualify a native binary. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { test } from "node:test";
import { archiveRescue } from "../../tools/benchmarks/scripts/tsrx-observation/archive-rescue.ts";
import { beginRetainedObservationCache } from "../../tools/benchmarks/scripts/tsrx-observation/cache-lifecycle.ts";
import {
  ARCHIVE_BUDGET_ENV,
  BUDGET_LEDGER_ENV,
  JOB_BUDGET_ENV,
  WORK_BUDGET_ENV,
} from "../../tools/benchmarks/scripts/tsrx-observation/work-budget.ts";

function fixture() {
  const temporary = fs.mkdtempSync(join(tmpdir(), "tsrx-archive-control-"));
  const workspace = fs.realpathSync(temporary),
    evidence = join(workspace, "tsrx-cli-evidence");
  fs.mkdirSync(evidence);
  const now = Date.now(),
    roots: string[] = [];
  const values = {
    [WORK_BUDGET_ENV]: String(now - 1),
    [ARCHIVE_BUDGET_ENV]: String(now + 60_000),
    [JOB_BUDGET_ENV]: String(now + 240_000),
    [BUDGET_LEDGER_ENV]: join(workspace, "budget.json"),
  };
  const original = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  Object.assign(process.env, values);
  fs.writeFileSync(values[BUDGET_LEDGER_ENV]!, JSON.stringify({ anchorMs: now, qualified: false }));
  return {
    workspace,
    evidence,
    roots,
    archive: join(workspace, "evidence.tgz"),
    lease() {
      const value = beginRetainedObservationCache(workspace, evidence);
      roots.push(value.cache.root);
      return value;
    },
    cleanup() {
      for (const [key, value] of Object.entries(original))
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      for (const root of roots) fs.rmSync(root, { recursive: true, force: true });
      fs.rmSync(workspace, { recursive: true, force: true });
    },
  };
}
function extract(archive: string, destination: string, root: string): string {
  fs.mkdirSync(destination);
  const result = spawnSync("tar", ["-xzf", archive, "-C", destination], {
    timeout: 5000,
    maxBuffer: 1024 * 1024,
  });
  assert.equal(result.status, 0);
  return join(destination, basename(root));
}
function assertRegularTree(directory: string): void {
  for (const name of fs.readdirSync(directory)) {
    const path = join(directory, name),
      info = fs.lstatSync(path);
    assert.equal(info.isSymbolicLink(), false);
    if (info.isDirectory()) assertRegularTree(path);
    else assert(info.isFile());
  }
}
test("raw cache rescue preserves symlink membership and never removes the failed original root", async () => {
  const f = fixture();
  try {
    const lease = f.lease();
    fs.writeFileSync(join(lease.cache.env.VIZE_CANON_CACHE_ROOT, "raw.bin"), Buffer.from([255, 0]));
    const external = join(f.workspace, "external-provider");
    fs.mkdirSync(external);
    fs.writeFileSync(join(external, "external-bytes"), "outside cache membership");
    fs.symlinkSync(external, join(lease.cache.env.XDG_CACHE_HOME, "alias"));
    lease.preserve(new Error("bad packet"));
    const result = await archiveRescue({ workspace: f.workspace, archive: f.archive });
    assert.equal(result.packaged, true);
    assert.deepEqual(result.errors, []);
    const copies = fs
      .readdirSync(join(result.owner, "cache-roots"))
      .filter((name) => !name.endsWith(".json"));
    assert.equal(copies.length, 1);
    const archive = join(result.owner, "cache-roots", copies[0]!);
    const copy = extract(archive, join(f.workspace, "extracted"), lease.cache.root);
    assert.deepEqual(fs.readFileSync(join(copy, "canon/raw.bin")), Buffer.from([255, 0]));
    assert.equal(fs.readlinkSync(join(copy, "xdg/alias")), external);
    assertRegularTree(result.owner);
    const origin = JSON.parse(fs.readFileSync(archive + ".origin.json", "utf8"));
    assert.equal(
      origin.sha256,
      createHash("sha256").update(fs.readFileSync(archive)).digest("hex"),
    );
    assert.equal(origin.complete, true);
    assert(fs.existsSync(lease.cache.root));
  } finally {
    f.cleanup();
  }
});
test("one malformed ledger still rescues validated sibling roots and packages the original error", async () => {
  const f = fixture();
  try {
    f.lease();
    const valid = f.lease();
    fs.writeFileSync(join(valid.cache.env.TMPDIR, "sibling"), "retained");
    const directory = join(f.evidence, "cache-lifecycle");
    const names = fs.readdirSync(directory).filter((name) => name.endsWith(".json"));
    const corrupt = names.find(
      (name) =>
        JSON.parse(fs.readFileSync(join(directory, name), "utf8")).root !== valid.cache.root,
    );
    assert(corrupt);
    fs.writeFileSync(join(directory, corrupt), "{");
    const result = await archiveRescue({ workspace: f.workspace, archive: f.archive });
    assert.equal(result.packaged, true);
    assert.equal(result.errors[0]?.operation, "discover-cache-roots");
    assert.equal(
      fs.readdirSync(join(result.owner, "cache-roots")).filter((name) => !name.endsWith(".json"))
        .length,
      1,
    );
    for (const root of f.roots) assert(fs.existsSync(root));
    assert.equal(fs.readFileSync(join(directory, corrupt), "utf8"), "{");
  } finally {
    f.cleanup();
  }
});
test("a failed canonical-copy destination cannot lose its original status or canonical image", async () => {
  const f = fixture();
  try {
    const executable = join(f.workspace, "targets/profile/examples/controller-marker");
    fs.mkdirSync(join(f.workspace, "targets/profile/examples"), { recursive: true });
    fs.writeFileSync(executable, "unqualified marker");
    const retainedBinary = join(f.evidence, "failed-copy");
    fs.mkdirSync(retainedBinary);
    const outcome = join(f.evidence, "build-outcome.json");
    const original = '{"status":0,"qualified":false}\n';
    fs.writeFileSync(outcome, original);
    fs.writeFileSync(
      outcome + ".expected-executable.json",
      JSON.stringify({ executable, retainedBinary }),
    );
    const result = await archiveRescue({ workspace: f.workspace, archive: f.archive });
    assert.equal(result.packaged, true);
    assert.deepEqual(result.errors, []);
    const copies = fs
      .readdirSync(join(result.owner, "canonical-images"))
      .filter((name) => !name.endsWith(".json"));
    assert.equal(copies.length, 1);
    assert.equal(
      fs.readFileSync(join(result.owner, "canonical-images", copies[0]!), "utf8"),
      "unqualified marker",
    );
    assert.equal(fs.readFileSync(outcome, "utf8"), original);
    assert.equal(fs.readFileSync(executable, "utf8"), "unqualified marker");
  } finally {
    f.cleanup();
  }
});
test("a preexisting archive is never overwritten, while original roots stay physical", async () => {
  const f = fixture();
  try {
    const lease = f.lease();
    fs.writeFileSync(f.archive, "prior archive bytes");
    const result = await archiveRescue({ workspace: f.workspace, archive: f.archive });
    assert.equal(result.packaged, false);
    assert.equal(result.errors.at(-1)?.operation, "package-evidence");
    assert.equal(fs.readFileSync(f.archive, "utf8"), "prior archive bytes");
    assert(fs.existsSync(lease.cache.root));
  } finally {
    f.cleanup();
  }
});

test("a failed first cache-root archive cannot prevent a sibling rescue", async (t) => {
  const f = fixture(),
    mkdir = fs.mkdirSync;
  try {
    f.lease();
    f.lease();
    const ordered = [...f.roots].sort();
    for (const root of ordered) fs.writeFileSync(join(root, "tmp/marker"), root);
    const parent = join(f.workspace, "tsrx-archive-evidence/cache-roots");
    const blocked = join(parent, createHash("sha256").update(ordered[0]!).digest("hex") + ".tgz");
    const mock = t.mock.method(fs, "mkdirSync", (...args: Parameters<typeof fs.mkdirSync>) => {
      const value = mkdir(...args);
      if (args[0] === parent && !fs.existsSync(blocked)) mkdir(blocked);
      return value;
    });
    const result = await archiveRescue({ workspace: f.workspace, archive: f.archive });
    mock.mock.restore();
    assert.equal(result.packaged, true);
    assert.equal(result.errors[0]?.operation, "retain-cache-root");
    assert.equal(result.errors[0]?.path, ordered[0]);
    const sibling = join(parent, createHash("sha256").update(ordered[1]!).digest("hex") + ".tgz");
    const extracted = extract(sibling, join(f.workspace, "extracted-sibling"), ordered[1]!);
    assert.equal(fs.readFileSync(join(extracted, "tmp/marker"), "utf8"), ordered[1]);
    for (const root of ordered) assert(fs.existsSync(root));
  } finally {
    f.cleanup();
  }
});

test("a real final tar failure leaves regular per-root archives and original status available to upload", async (t) => {
  const f = fixture(),
    write = fs.writeFileSync;
  try {
    const lease = f.lease();
    fs.writeFileSync(join(lease.cache.env.TMPDIR, "marker"), "retained before final tar");
    const status = join(f.evidence, "original-status.json"),
      bytes = '{"status":7,"qualified":false}\n';
    fs.writeFileSync(status, bytes);
    let injected = false;
    const mock = t.mock.method(
      fs,
      "writeFileSync",
      (...args: Parameters<typeof fs.writeFileSync>) => {
        if (!injected && typeof args[1] === "string" && args[1].startsWith("{")) {
          const row = JSON.parse(args[1]);
          if (
            Array.isArray(row.command) &&
            row.command[0] === "tar" &&
            row.command[2] === f.archive
          ) {
            injected = true;
            fs.mkdirSync(f.archive);
          }
        }
        return write(...args);
      },
    );
    syncBuiltinESMExports();
    const result = await archiveRescue({ workspace: f.workspace, archive: f.archive });
    mock.mock.restore();
    syncBuiltinESMExports();
    assert.equal(injected, true);
    assert.equal(result.packaged, false);
    assert.equal(result.errors.at(-1)?.operation, "package-evidence");
    const copies = fs
      .readdirSync(join(result.owner, "cache-roots"))
      .filter((name) => name.endsWith(".tgz"));
    assert.equal(copies.length, 1);
    assert(fs.statSync(join(result.owner, "cache-roots", copies[0]!)).isFile());
    assertRegularTree(result.owner);
    assert.equal(fs.readFileSync(status, "utf8"), bytes);
    assert(fs.existsSync(lease.cache.root));
  } finally {
    f.cleanup();
  }
});

test("an exhausted archive window leaves original roots and records an incomplete package", async () => {
  const f = fixture();
  try {
    const lease = f.lease();
    const now = Date.now();
    process.env[WORK_BUDGET_ENV] = String(now - 60_000);
    process.env[ARCHIVE_BUDGET_ENV] = String(now - 1);
    const result = await archiveRescue({ workspace: f.workspace, archive: f.archive });
    assert.equal(result.packaged, false);
    assert(result.errors.some((row) => row.operation === "retain-cache-root"));
    assert.equal(result.errors.at(-1)?.operation, "package-evidence");
    assert(fs.existsSync(lease.cache.root));
    assert.equal(fs.existsSync(f.archive), false);
  } finally {
    f.cleanup();
  }
});
