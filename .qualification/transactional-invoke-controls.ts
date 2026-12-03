/** Integration controls use only Node actors; never a retained Vize ELF. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { observationEnvironment } from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";
import { invoke } from "./transactional-invoke.ts";
import { Budget, Lifetime } from "./shipping-budget.ts";
import {
  TransactionalCacheError,
  preserveActiveTransactionalOwners,
} from "./transactional-cache.ts";
import { object } from "./schema.ts";
const root = path.resolve(process.argv[2] ?? "evidence/integration-controls");
fs.mkdirSync(root, { recursive: true });
const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "vize-invocation-control-"));
const env = observationEnvironment(1);
const results: unknown[] = [];
const read = (file: string): unknown => JSON.parse(fs.readFileSync(file, "utf8"));
async function control(
  name: string,
  code: string,
  options: { durationMs?: number; preserveSuccess?: boolean; validate?(): void } = {},
) {
  const owner = new Lifetime(
    Budget.control(options.durationMs ?? 20000),
    path.join(root, name, "lifetime"),
  );
  try {
    return await invoke({
      binary: process.execPath,
      args: ["--input-type=module", "-e", code],
      cwd,
      env,
      owner: path.join(root, name, "raw"),
      mode: "direct-native",
      lifetime: owner,
      preserveSuccess: options.preserveSuccess,
      validate: options.validate,
    });
  } finally {
    owner.dispose();
  }
}
try {
  const success = await control("success", "process.stdout.write('{}')");
  const clean = read(success.receipt);
  assert(object(clean) && object(clean.cache) && typeof clean.cache.root === "string");
  assert.equal(fs.existsSync(clean.cache.root), false);
  results.push({ name: "successful-complete-custody-cleanup" });
  for (const [name, code, expectedStatus] of [
    [
      "receipt-error",
      `import fs from'node:fs';import path from'node:path';fs.writeFileSync(path.join(process.env.VIZE_CANON_CACHE_ROOT,'a.receipt.tsbuildinfo'),'\\{bad');fs.writeFileSync(path.join(process.env.VIZE_CANON_CACHE_ROOT,'z.tsbuildinfo'),'later canon');fs.writeFileSync(path.join(process.env.XDG_CACHE_HOME,'later.tsbuildinfo'),'later xdg');fs.writeFileSync(path.join(process.env.TMPDIR,'later.tsbuildinfo'),'later tmp');process.stdout.write(Buffer.from([255,0]));process.exit(1)`,
      1,
    ],
    [
      "exit7",
      `import fs from'node:fs';import path from'node:path';fs.writeFileSync(path.join(process.env.XDG_CACHE_HOME,'later.bin'),'exit7 actual cache');process.stdout.write(Buffer.from([255,0]));process.exit(7)`,
      7,
    ],
  ] as const) {
    let failure: unknown;
    try {
      await control(name, code);
    } catch (error) {
      failure = error;
    }
    assert(failure instanceof TransactionalCacheError);
    const report = failure.report;
    assert.equal(fs.existsSync(report.root), true);
    const raw = path.join(root, name, "raw");
    const native = read(path.join(raw, "native-outcome.json"));
    assert(object(native) && object(native.child));
    assert.deepEqual(native.child, { status: expectedStatus, signal: null, error: null });
    assert.deepEqual(fs.readFileSync(path.join(raw, "stdout.bin")), Buffer.from([255, 0]));
    if (name === "receipt-error")
      for (const content of ["later canon", "later xdg", "later tmp"])
        assert(
          report.files.some(
            (file) =>
              file.state === "copied-verified" &&
              file.copy &&
              fs.readFileSync(file.copy, "utf8") === content,
          ),
        );
    results.push({
      name,
      native: native.child,
      actualRoot: report.root,
      originalRunError: report.originalRunError,
      captureErrors: report.captureErrors,
    });
  }
  const packetFailure = new Error("controlled external packet mismatch before cache removal");
  let rejected: unknown;
  try {
    await control("packet-mismatch", "process.stdout.write('{}')", {
      validate() {
        throw packetFailure;
      },
    });
  } catch (error) {
    rejected = error;
  }
  assert(rejected instanceof TransactionalCacheError);
  assert.equal(rejected.cause, packetFailure);
  assert(fs.existsSync(rejected.report.root));
  results.push({ name: "packet-validation-before-cleanup", actualRoot: rejected.report.root });
  const pending = await control("pending-semantic", "process.stdout.write('{}')", {
    preserveSuccess: true,
  });
  const pendingReceipt = read(pending.receipt);
  assert(
    object(pendingReceipt) &&
      object(pendingReceipt.cache) &&
      typeof pendingReceipt.cache.root === "string",
  );
  assert(fs.existsSync(pendingReceipt.cache.root));
  await preserveActiveTransactionalOwners(new Error("controlled later semantic-oracle refusal"));
  assert(fs.existsSync(pendingReceipt.cache.root));
  results.push({
    name: "later-semantic-refusal-preserves-actual-owner",
    actualRoot: pendingReceipt.cache.root,
  });
  let timed: unknown;
  try {
    await control(
      "partial-timeout",
      `import fs from'node:fs';import path from'node:path';fs.writeFileSync(path.join(process.env.XDG_CACHE_HOME,'partial.bin'),'before timeout');process.stdout.write(Buffer.from([255,0]));setInterval(()=>{},1000)`,
      { durationMs: 600 },
    );
  } catch (error) {
    timed = error;
  }
  assert(timed instanceof TransactionalCacheError);
  assert(fs.existsSync(timed.report.root));
  assert.deepEqual(
    fs.readFileSync(path.join(root, "partial-timeout/raw/stdout.bin")),
    Buffer.from([255, 0]),
  );
  const timeout = read(path.join(root, "partial-timeout/raw/native-outcome.json"));
  assert(object(timeout) && timeout.groupQuiescent === true && typeof timeout.forced === "string");
  results.push({
    name: "joined-partial-timeout-retains-native-raw-and-cache",
    actualRoot: timed.report.root,
  });
  assert.equal(results.length, 6);
  fs.writeFileSync(
    path.join(root, "complete.json"),
    JSON.stringify(
      { cases: results.length, results, productInvocations: 0, rustBuilds: 0, nativeNodeActors: 6 },
      null,
      2,
    ) + "\n",
  );
  console.log(
    JSON.stringify({
      cases: results.length,
      productInvocations: 0,
      rustBuilds: 0,
      nativeNodeActors: 6,
    }),
  );
} finally {
  fs.rmSync(cwd, { recursive: true, force: true });
}
