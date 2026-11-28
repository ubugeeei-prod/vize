import assert from "node:assert/strict";
import { lstatSync, readlinkSync, realpathSync } from "node:fs";
import path from "node:path";

/** Only the symlink this harness created may be untracked after provider setup. */
export function assertOwnedProviderClean(status: string, source: string, modules: string): void {
  assert.ok(
    status === "" || status === "?? node_modules\n",
    "tracked source or unowned untracked membership changed",
  );
  const link = path.join(source, "node_modules");
  assert.ok(lstatSync(link).isSymbolicLink(), "owned root node_modules must remain a symlink");
  assert.equal(readlinkSync(link), modules, "owned provider symlink literal target changed");
  assert.equal(
    realpathSync(modules),
    modules,
    "locked provider root must retain its canonical physical path",
  );
  assert.equal(realpathSync(link), modules, "owned provider symlink physical target changed");
}
