import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { constants, tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fixture, metadataFailure } from "./support/canonical-leaf-fixture.ts";
import {
  cycleOwner,
  resolveLogical,
} from "../../tools/support/compat/github/canonical-corpus-logical-walk.ts";
import { collectNativePhysical } from "../../tools/support/compat/github/canonical-corpus-native-walk.ts";
import type { NativeObservation } from "../../tools/support/compat/github/canonical-corpus-types.ts";

type StatArguments = Parameters<typeof fs.statSync>;
type StatTail = StatArguments extends [unknown, ...infer Rest] ? Rest : never;
type OpenArguments = Parameters<typeof fs.openSync>;

await test("last-prefix ignored leaves stay unread without weakening earlier proof refusals", (context) => {
  const root = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), "canonical-leaf-permission-")));
  try {
    const { nodes, children } = fixture(root);
    let baselineRaw: NativeObservation | undefined;
    const baseline = collectNativePhysical(root, nodes, children, (raw) => {
      baselineRaw = raw;
    });
    const last = baselineRaw!.metadata!.find(
      (row) =>
        row.path.endsWith("/z-metadata") &&
        resolveLogical(nodes, row.path).followed + 1 === baseline.boundary.firstRejected,
    );
    assert(last, "The actual original kernel walk reaches the last owned ignored leaf");
    for (const [logical, physical, needed] of [
      [last.path, "jellyfin-vue/z-metadata", false],
      [`${cycleOwner.path}/copy/.vue`, "jellyfin-vue/src/.vue", true],
    ] as const) {
      const failure = metadataFailure(join(root, logical));
      const denied = Object.assign(new Error("authored unreadable ignored leaf"), {
        code: "EACCES",
        errno: -constants.errno.EACCES,
        syscall: "open",
        path: join(root, physical),
      });
      const stat = fs.statSync;
      const open = fs.openSync;
      let opens = 0;
      const statMock = context.mock.method(
        fs,
        "statSync",
        (path: StatArguments[0], ...args: StatTail) => {
          if (path === failure.path) throw failure;
          return stat(path, ...args);
        },
      );
      const openMock = context.mock.method(fs, "openSync", (...args: OpenArguments) => {
        if (args[0] === denied.path) {
          opens++;
          throw denied;
        }
        return open(...args);
      });
      syncBuiltinESMExports();
      let raw: NativeObservation | undefined;
      const collect = () =>
        collectNativePhysical(root, nodes, children, (value) => {
          raw = value;
        });
      if (needed) assert.throws(collect, (error) => error === denied);
      else {
        const actual = collect();
        assert.deepEqual(actual.files, baseline.files);
        assert.equal(actual.boundary.firstRejected, baseline.boundary.firstRejected);
        assert.equal(actual.boundary.leafRefusals, undefined);
        assert.deepEqual(
          actual.boundary.rejected.filter((row) => row.path !== logical),
          baseline.boundary.rejected.filter((row) => row.path !== logical),
        );
        assert.deepEqual(
          actual.boundary.rejected.find((row) => row.path === logical),
          { path: logical, code: failure.code, followed: baseline.boundary.firstRejected - 1 },
        );
      }
      assert.equal(opens, needed ? 1 : 0);
      assert.deepEqual(
        raw!.files,
        needed ? baseline.files.slice(0, raw!.files.length) : baseline.files,
      );
      assert.equal(raw!.successfulFollows + 1, baseline.boundary.firstRejected);
      const refused = raw!.metadata!.find((row) => row.path === logical)!;
      assert.deepEqual(refused.error, {
        code: failure.code,
        errno: failure.errno,
        syscall: failure.syscall,
        path: failure.path,
        message: failure.message,
      });
      assert.deepEqual(
        refused.leafRefusalError,
        needed
          ? {
              code: denied.code,
              errno: denied.errno,
              syscall: denied.syscall,
              path: denied.path,
              message: denied.message,
            }
          : undefined,
      );
      assert.equal(refused.leafRefusal, undefined);
      openMock.mock.restore();
      statMock.mock.restore();
      syncBuiltinESMExports();
    }
  } finally {
    context.mock.restoreAll();
    syncBuiltinESMExports();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

for (const replacement of ["fifo", "symlink"]) {
  await test(`a real ${replacement} replacement at open cannot block or obtain leaf authority`, () => {
    const helper = new URL(
      "../../tools/support/compat/github/canonical-corpus-leaf-refusal.ts",
      import.meta.url,
    ).href;
    const script = `
      import assert from "node:assert/strict";
      import fs from "node:fs";
      import { execFileSync } from "node:child_process";
      import { createHash } from "node:crypto";
      import { syncBuiltinESMExports } from "node:module";
      import { tmpdir } from "node:os";
      import { join } from "node:path";
      import { captureLeafRefusal } from ${JSON.stringify(helper)};
      const root = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), "canonical-leaf-swap-")));
      const leaf = join(root, "leaf");
      const bytes = Buffer.from("committed whole bytes");
      try {
        fs.writeFileSync(leaf, bytes);
        const stat = fs.lstatSync(leaf);
        const census = [{ path: "leaf", mode: stat.mode, size: stat.size, mtimeMs: stat.mtimeMs, ctimeMs: stat.ctimeMs }];
        const resolved = { path: "leaf", mode: "100644", allowed: true, followed: 1, id: createHash("sha1").update("blob " + bytes.length).update(Buffer.from([0])).update(bytes).digest("hex") };
        const observed = { path: "alias/leaf", followed: 1 };
        const open = fs.openSync;
        let swapped = false;
        fs.openSync = (path, ...args) => {
          if (path === leaf) {
            fs.unlinkSync(leaf);
            if (${JSON.stringify(replacement)} === "fifo") execFileSync("mkfifo", [leaf]);
            else { fs.writeFileSync(join(root, "other"), bytes); fs.symlinkSync("other", leaf); }
            swapped = true;
          }
          return open(path, ...args);
        };
        syncBuiltinESMExports();
        assert.throws(() => captureLeafRefusal(root, leaf, resolved, observed, census),
          ${JSON.stringify(replacement)} === "fifo" ? /changed while opening/ : { code: "ELOOP" });
        assert.equal(swapped, true);
        assert.equal(observed.leafRefusal, undefined);
      } finally { fs.rmSync(root, { recursive: true, force: true }); }
    `;
    const child = spawnSync(process.execPath, ["--input-type=module", "--eval", script], {
      encoding: "utf8",
      timeout: 5_000,
    });
    assert.ifError(child.error);
    assert.equal(child.signal, null, child.stderr);
    assert.equal(child.status, 0, child.stderr);
  });
}
