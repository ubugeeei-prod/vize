// Read the original source loader once. No Cargo, native invocation or oracle replacement.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
const [root, destination] = process.argv.slice(2);
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
for (const method of ["spawn","spawnSync","exec","execSync","execFile","execFileSync","fork"]) {
  childProcess[method] = () => { throw new Error("Read-only original loader attempted a subprocess: "+method); };
}
syncBuiltinESMExports(); // planner-only process; never applies to the original execution process
const { loadLinterManifest } = await import(pathToFileURL(path.join(root,"tests/differential/linter-api.ts")));
const loaded = loadLinterManifest(path.join(root,"tests/_fixtures/differential/linter/manifest.json"),root);
assert.equal(loaded.cases.length,904);
const rows = loaded.cases.map((fixture) => ({
  id:fixture.id, argv:fixture.argv, inputBase64:fixture.input.toString("base64"), inputSha256:sha(fixture.input),
  expectedBase64:fixture.expected.toString("base64"), expectedSha256:sha(fixture.expected)
}));
assert.equal(new Set(rows.map((row) => row.id)).size,904);
const fd = fs.openSync(destination,"wx");
try { fs.writeFileSync(fd,JSON.stringify(rows,null,2)+"\n"); fs.fsyncSync(fd); }
finally { fs.closeSync(fd); }
