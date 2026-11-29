// A fresh host sample: every cache root starts empty and each run leaves one file.
import assert from "node:assert/strict";
import fs from "node:fs";
import module from "node:module";
import path from "node:path";

const [statistics] = process.argv.slice(2);
assert.equal(process.env.NODE_COMPILE_CACHE, undefined);
assert.equal(process.env.NODE_DISABLE_COMPILE_CACHE, "1");
assert.equal(module.enableCompileCache().status, module.constants.compileCacheStatus.DISABLED);
assert.equal(process.env.VIZE_CONFIG_CACHE, "0");
assert.equal(process.env.TMPDIR, process.env.TMP);
assert.equal(process.env.TMPDIR, process.env.TEMP);
for (const key of ["VIZE_CANON_CACHE_ROOT", "XDG_CACHE_HOME", "TMPDIR"]) {
  assert.deepEqual(fs.readdirSync(process.env[key]), []);
  fs.writeFileSync(path.join(process.env[key], "cache-used"), "one process");
}
process.stdout.write(statistics);
