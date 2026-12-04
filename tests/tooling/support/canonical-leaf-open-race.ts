import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { captureLeafRefusal } from "../../../tools/support/compat/github/canonical-corpus-leaf-refusal.ts";

const replacement = process.argv[2];
assert(replacement === "fifo" || replacement === "symlink", "Expected a leaf replacement kind");
const root = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), "canonical-leaf-swap-")));
const leaf = join(root, "leaf");
const bytes = Buffer.from("committed whole bytes");
try {
  fs.writeFileSync(leaf, bytes);
  const stat = fs.lstatSync(leaf);
  const census: Parameters<typeof captureLeafRefusal>[4] = [
    {
      path: "leaf",
      mode: stat.mode,
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      ctimeMs: stat.ctimeMs,
    },
  ];
  const resolved: Parameters<typeof captureLeafRefusal>[2] = {
    path: "leaf",
    mode: "100644",
    allowed: true,
    followed: 1,
    id: createHash("sha1")
      .update("blob " + bytes.length)
      .update(Buffer.from([0]))
      .update(bytes)
      .digest("hex"),
  };
  const observed: Parameters<typeof captureLeafRefusal>[3] = { path: "alias/leaf", followed: 1 };
  const open = fs.openSync;
  let swapped = false;
  fs.openSync = (...args: Parameters<typeof fs.openSync>) => {
    if (args[0] === leaf) {
      fs.unlinkSync(leaf);
      if (replacement === "fifo") execFileSync("mkfifo", [leaf]);
      else {
        fs.writeFileSync(join(root, "other"), bytes);
        fs.symlinkSync("other", leaf);
      }
      swapped = true;
    }
    return open(...args);
  };
  syncBuiltinESMExports();
  assert.throws(
    () => captureLeafRefusal(root, leaf, resolved, observed, census),
    replacement === "fifo" ? /changed while opening/ : { code: "ELOOP" },
  );
  assert.equal(swapped, true);
  assert.equal(observed.leafRefusal, undefined);
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
