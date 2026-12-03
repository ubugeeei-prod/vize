/** Static typed transport fixture. Never a Rust/backend stand-in. */
import assert from "node:assert/strict";
const mode = process.argv[2];
assert(mode === "timeout" || mode === "ok");
process.stdout.write("persisted stdout before completion\n");
process.stderr.write("persisted stderr before completion\n");
if (mode === "timeout") setTimeout(() => {}, 30_000);
