import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
const paths = ["evidence", "control-evidence"].filter(existsSync);
assert(paths.length > 0);
const result = spawnSync("tar", ["-czf", "product-diagnostic.tgz", ...paths], { encoding: "utf8" });
assert.equal(result.error, undefined);
assert.equal(result.signal, null);
assert.equal(result.status, 0, result.stderr);
