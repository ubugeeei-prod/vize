/** Fault fixture for receipt transport only; never native CLI qualification. */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.env.VIZE_CANON_CACHE_ROOT;
assert(root);
const mode = process.argv[2];
if (mode === "signal") process.kill(process.pid, "SIGTERM");
mkdirSync(join(root, "nested"));
writeFileSync(join(root, "nested", "control.tsbuildinfo"), Buffer.from([0, 255, 10]));
writeFileSync(
  join(root, "nested", "control.receipt.tsbuildinfo"),
  JSON.stringify({ key: mode === "bad-key" ? "" : "fake-control-key" }) + "\n",
);
process.stdout.write(Buffer.from([0, 255, 10]));
process.stderr.write("first\n  second\nfirst\n");
process.exitCode = 1;
