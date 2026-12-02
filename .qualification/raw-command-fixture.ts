/** Static typed byte/timeout fixture; never a compiler or product stand-in. */
import assert from "node:assert/strict";
const mode = process.argv[2];
assert(mode === "exit" || mode === "timeout");
process.stdout.write(Buffer.from([0xff, 0, 0xfe, 10]));
process.stderr.write(Buffer.from([0xfd, 10]));
if (mode === "timeout") setTimeout(() => {}, 30_000);
else process.exitCode = 7;
