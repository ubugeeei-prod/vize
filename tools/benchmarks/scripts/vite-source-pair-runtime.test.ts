import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseUsage, liveGroup } from "./vite-source-pair-runtime.ts";
import {
  canonicalPaths,
  hash,
  object,
  number,
  read,
  tree,
  verifyInstalled,
  verifyPathCustody,
  write,
  type Prepared,
} from "./vite-source-pair-data.ts";

test("GNU CPU and RSS use exact seconds and KiB units", () => {
  assert.deepEqual(
    parseUsage(
      " User time (seconds): 1.25\n System time (seconds): 0.75\n Maximum resident set size (kbytes): 2048\n",
    ),
    { cpuSeconds: 2, rssBytes: 2 * 1024 * 1024 },
  );
  assert.throws(() =>
    parseUsage(
      "User time (seconds): 1\nSystem time (seconds): 0\nMaximum resident set size (bytes): 2048\n",
    ),
  );
  assert.throws(() =>
    parseUsage(
      "User time (seconds): NaN\nSystem time (seconds): 0\nMaximum resident set size (kbytes): 1\n",
    ),
  );
});
async function exited(child: ChildProcess): Promise<unknown[]> {
  const timeout = setTimeout(() => child.kill("SIGKILL"), 5000);
  try {
    return await once(child, "close");
  } finally {
    clearTimeout(timeout);
  }
}
for (const mode of ["measurement", "prepare"])
  for (const signal of ["SIGTERM", "SIGHUP"] as const) {
    test(`${mode} ${signal} reaps its actual grandchild and retains failed raw receipts`, async () => {
      const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vite-pair-control-"));
      const worker = fileURLToPath(
        new URL("./vite-source-pair-runtime-control.ts", import.meta.url),
      );
      const sentinel = spawn(process.execPath, [worker, "leaf"], {
        detached: true,
        stdio: "ignore",
      });
      const child = spawn(process.execPath, [worker, mode, directory], {
        stdio: "ignore",
        detached: true,
        env: {
          ...process.env,
          BATCH: "127",
          NAPI_RS_NATIVE_LIBRARY_PATH: "/wrong.node",
          NAPI_RS_FORCE_WASI: "true",
          DUMP: "/wrong",
        },
      });
      let group: number | undefined;
      try {
        const file = path.join(directory, "pids.json"),
          until = Date.now() + 4000;
        while (!fs.existsSync(file) && Date.now() < until) {
          assert.equal(child.exitCode, null);
          await delay(10);
        }
        const pids = object(read(file));
        group = number(pids.group);
        assert.equal(pids.pid, group);
        for (const field of ["batch", "override", "wasi", "dump"]) assert.equal(pids[field], null);
        assert.ok(liveGroup(group));
        assert.ok(sentinel.pid !== undefined && liveGroup(sentinel.pid));
        const finish = exited(child);
        child.kill(signal);
        assert.equal((await finish)[0], signal === "SIGTERM" ? 143 : 129);
        const receipt = path.join(
          directory,
          "receipts",
          ...(mode === "prepare"
            ? ["prepare-processes", "0000-signal-control.process.json"]
            : ["signal-control.process.json"]),
        );
        const row = object(read(receipt));
        assert.equal(row.allOwnChildrenExited, true);
        assert.equal(row.ownedGroup, group);
        assert.equal(row.commandExitCode, null);
        assert.equal(
          row.exitSignal,
          "SIGTERM",
          "terminal receipt must await the child's actual close",
        );
        assert.equal(liveGroup(group), false);
        assert.ok(sentinel.pid !== undefined && liveGroup(sentinel.pid));
        assert.ok(fs.existsSync(receipt.replace(".process.json", ".stdout.log")));
        if (mode === "prepare")
          assert.equal(
            object(read(path.join(directory, "receipts/prepare-status.json"))).complete,
            false,
          );
      } finally {
        if (child.exitCode === null) {
          const finish = exited(child);
          child.kill("SIGKILL");
          await finish;
        }
        if (group !== undefined && liveGroup(group)) process.kill(-group, "SIGKILL");
        const finish = exited(sentinel);
        sentinel.kill("SIGTERM");
        await finish;
        fs.rmSync(directory, { recursive: true, force: true });
      }
    });
  }
test("actual execution fixture and Native glue mutations fail closed", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vite-pair-custody-")),
    native = path.join(root, "native");
  fs.mkdirSync(native);
  fs.writeFileSync(path.join(root, "package-lock.json"), "{}");
  fs.writeFileSync(path.join(root, "qualified-dev-bench.ts"), "original");
  fs.writeFileSync(path.join(native, "index.js"), "loader");
  const p: Prepared = {
    source: {},
    variants: {},
    consumer: root,
    native: { token: "", binding: "", binaryHash: "" },
    harness: {},
    fixture: {},
    consumerLock: hash(path.join(root, "package-lock.json")),
    hmrOracleOwners: {},
    execution: { "qualified-dev-bench.ts": hash(path.join(root, "qualified-dev-bench.ts")) },
    nativeInstalled: { directory: native, files: tree(native) },
    oracle: { directory: native, files: tree(native) },
    tarballs: {},
  };
  try {
    verifyInstalled(p);
    fs.writeFileSync(path.join(root, "qualified-dev-bench.ts"), "mutated");
    assert.throws(() => verifyInstalled(p), /qualified-dev-bench.ts/);
    fs.writeFileSync(path.join(root, "qualified-dev-bench.ts"), "original");
    fs.writeFileSync(path.join(native, "index.js"), "mutated");
    assert.throws(() => verifyInstalled(p), /Native loader/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
test("raw Native path vectors must reconstruct the pinned canonical bytes", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vite-pair-path-")),
    stem = path.join(root, "counts");
  const raw = [
    [JSON.stringify(["/root", "./B.vue", "/root/app.ts"]), "/root/B.vue"],
    [JSON.stringify(["/root", "./A.vue", "/root/app.ts"]), "/root/A.vue"],
  ];
  try {
    write(stem + ".paths.json", raw);
    fs.writeFileSync(stem + ".paths.canonical.json", JSON.stringify(canonicalPaths(raw)) + "\n");
    const counts = {
      rawPathSha256: hash(stem + ".paths.json"),
      pathSha256: hash(stem + ".paths.canonical.json"),
      pathRows: 2,
    };
    verifyPathCustody(stem, counts);
    raw[0][1] = "/root/WRONG.vue";
    write(stem + ".paths.json", raw);
    // Even a separately repinned raw hash cannot authorize stale canonical bytes.
    assert.throws(
      () => verifyPathCustody(stem, { ...counts, rawPathSha256: hash(stem + ".paths.json") }),
      /reconstruct canonical/,
    );
    fs.writeFileSync(stem + ".paths.canonical.json", JSON.stringify(canonicalPaths(raw)) + "\n");
    assert.throws(() => verifyPathCustody(stem, counts));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
