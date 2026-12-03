/** Linux-only actual Node probes; no product, backend or compiler invocation. */
import assert from "node:assert/strict";
import childProcess, { spawn, execFileSync } from "node:child_process";
import fs, {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { captureProcess } from "../.product-diagnostics/capture-process.ts";

const self = fileURLToPath(import.meta.url);
const probe = process.argv.find((arg) => arg.startsWith("--absolute-probe="))?.split("=")[1];
const pause = (milliseconds: number) =>
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
function paths(root: string) {
  return {
    cwd: root,
    env: process.env,
    stdout: join(root, "raw.stdout"),
    stderr: join(root, "raw.stderr"),
  };
}
async function temporary(run: (root: string) => Promise<void> | void) {
  const root = mkdtempSync(join(tmpdir(), "absolute-capture-control-"));
  try {
    await run(root);
  } finally {
    const evidence = process.env.PRODUCT_CONTROL_EVIDENCE;
    if (evidence) {
      const destination = join(evidence, "absolute-deadline");
      mkdirSync(destination, { recursive: true });
      cpSync(root, join(destination, basename(root)), { recursive: true, errorOnExist: true });
    }
    rmSync(root, { recursive: true, force: true });
  }
}
if (probe === "clean") {
  process.stdout.write("ACTUAL-CLEAN-CHILD\n");
} else if (probe === "resident") {
  process.stdout.write("ACTUAL-RESIDENT-CHILD\n");
  setInterval(() => process.stdout.write("resident\n"), 25);
} else if (probe === "residual") {
  spawn(process.execPath, [self, "--absolute-probe=resident"], { stdio: "inherit" }).unref();
  process.stdout.write("ACTUAL-PARENT-EXIT\n");
} else if (probe === "fd-delay") {
  const root = process.argv[3];
  assert(root);
  const original = fs.openSync;
  fs.openSync = ((...args: Parameters<typeof fs.openSync>) => {
    const fd = original(...args);
    if (String(args[0]).endsWith("raw.stdout")) pause(500);
    return fd;
  }) as typeof fs.openSync;
  syncBuiltinESMExports();
  const absoluteDeadlineMs = Date.now() + 250;
  try {
    await assert.rejects(
      captureProcess(process.execPath, [self, "--absolute-probe=clean"], {
        ...paths(root),
        timeout: 10_000,
        absoluteDeadlineMs,
      }),
      /absolute capture deadline/u,
    );
  } finally {
    fs.openSync = original;
    syncBuiltinESMExports();
  }
  assert(existsSync(join(root, "raw.stdout")));
  assert.equal(readFileSync(join(root, "raw.stdout")).length, 0);
  assert(!existsSync(join(root, "raw.stderr")));
  writeFileSync(
    join(root, "fd-refusal.json"),
    JSON.stringify({ absoluteDeadlineMs, childAdmitted: false }),
  );
} else if (probe === "spawn-delay") {
  const root = process.argv[3];
  assert(root);
  const original = childProcess.spawn;
  childProcess.spawn = ((...args: Parameters<typeof childProcess.spawn>) => {
    pause(500);
    return original(...args);
  }) as typeof childProcess.spawn;
  syncBuiltinESMExports();
  const absoluteDeadlineMs = Date.now() + 250;
  try {
    const result = await captureProcess(process.execPath, [self, "--absolute-probe=clean"], {
      ...paths(root),
      timeout: 10_000,
      absoluteDeadlineMs,
    });
    assert.equal(result.absoluteDeadlineMs, absoluteDeadlineMs);
    assert.equal(result.effectiveDeadlineMs, absoluteDeadlineMs);
    assert(typeof result.timerOriginMs === "number" && result.timerOriginMs >= absoluteDeadlineMs);
    assert.equal(result.timeoutMs, 0);
    assert(result.error !== null);
    assert(result.cleanup.killAttempted || result.directClosed);
    writeFileSync(join(root, "spawn-refusal.json"), JSON.stringify(result));
  } finally {
    childProcess.spawn = original;
    syncBuiltinESMExports();
  }
} else {
  const linux = { skip: process.platform !== "linux" };
  test(
    "absolute capture refuses an expired first clock before raw descriptors and child admission",
    linux,
    async () =>
      temporary(async (root) => {
        await assert.rejects(
          captureProcess(process.execPath, [self, "--absolute-probe=clean"], {
            ...paths(root),
            timeout: 10_000,
            absoluteDeadlineMs: Date.now() - 1,
          }),
          /absolute capture deadline/u,
        );
        assert(!existsSync(join(root, "raw.stdout")));
        assert(!existsSync(join(root, "raw.stderr")));
      }),
  );
  test(
    "absolute capture cannot renew the first clock after a real delayed launch intent",
    linux,
    async () =>
      temporary(async (root) => {
        const absoluteDeadlineMs = Date.now() + 100;
        writeFileSync(join(root, "intent.json"), JSON.stringify({ absoluteDeadlineMs }));
        pause(250);
        await assert.rejects(
          captureProcess(process.execPath, [self, "--absolute-probe=clean"], {
            ...paths(root),
            timeout: 10_000,
            absoluteDeadlineMs,
          }),
          /absolute capture deadline/u,
        );
        assert(!existsSync(join(root, "raw.stdout")));
      }),
  );
  test(
    "absolute capture rechecks the first clock after an actual raw descriptor delay",
    linux,
    () =>
      temporary((root) => {
        execFileSync(process.execPath, [self, "--absolute-probe=fd-delay", root], {
          timeout: 5_000,
          stdio: "pipe",
        });
        const receipt = JSON.parse(readFileSync(join(root, "fd-refusal.json"), "utf8"));
        assert.equal(receipt.childAdmitted, false);
        assert.equal(readFileSync(join(root, "raw.stdout")).length, 0);
      }),
  );
  test("absolute capture never renews a deadline crossed inside actual spawn", linux, () =>
    temporary((root) => {
      execFileSync(process.execPath, [self, "--absolute-probe=spawn-delay", root], {
        timeout: 5_000,
        stdio: "pipe",
      });
      const receipt = JSON.parse(readFileSync(join(root, "spawn-refusal.json"), "utf8"));
      assert.equal(receipt.timeoutMs, 0);
      assert.equal(receipt.effectiveDeadlineMs, receipt.absoluteDeadlineMs);
      assert(receipt.error !== null);
    }),
  );
  test(
    "absolute capture retains clean success and refuses forced or residual owned group completion",
    linux,
    async () => {
      for (const mode of ["clean", "resident", "residual"] as const)
        await temporary(async (root) => {
          const absoluteDeadlineMs = Date.now() + 5_000;
          const result = await captureProcess(
            process.execPath,
            [self, `--absolute-probe=${mode}`],
            {
              ...paths(root),
              timeout: 20_000,
              absoluteDeadlineMs,
            },
          );
          assert.equal(result.absoluteDeadlineMs, absoluteDeadlineMs);
          assert(typeof result.timerOriginMs === "number");
          assert.equal(result.effectiveDeadlineMs, absoluteDeadlineMs);
          assert.equal(result.timeoutMs, absoluteDeadlineMs - result.timerOriginMs);
          assert.equal(result.executionTimeoutMs + result.cleanupReserveMs, result.timeoutMs);
          const raw = readFileSync(join(root, "raw.stdout"), "utf8");
          if (mode === "clean") {
            assert.equal(result.status, 0);
            assert.equal(result.signal, null);
            assert.equal(result.error, null);
            assert(result.directClosed && result.cleanup.confirmed);
            assert.equal(result.cleanup.killAttempted, false);
            assert.equal(raw, "ACTUAL-CLEAN-CHILD\n");
          } else {
            assert(result.error !== null);
            assert(result.cleanup.killAttempted);
            assert(
              raw.includes(mode === "resident" ? "ACTUAL-RESIDENT-CHILD" : "ACTUAL-PARENT-EXIT"),
            );
            if (mode === "residual") assert.equal(result.cleanup.residualAtClose, true);
            assert(!(result.status === 0 && result.error === null && result.cleanup.confirmed));
          }
          writeFileSync(join(root, "receipt.json"), JSON.stringify(result));
        });
    },
  );
}
