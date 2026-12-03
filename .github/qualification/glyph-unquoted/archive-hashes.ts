/** Archive-only custody work; never a source of positive performance credit. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream, existsSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { string } from "./evidence.ts";
const output = resolve(string(process.env.FORMATTER_OUTPUT, "output"));
assert.equal(
  output,
  resolve(string(process.env.RUNNER_TEMP, "runner temp"), "glyph-unquoted-observation"),
);
const directory = join(output, "controller-supervision");
if (existsSync(directory)) {
  const streams = [];
  for (const name of ["controller.stdout.raw", "controller.stderr.raw"] as const) {
    const path = join(directory, name),
      before = statSync(path, { bigint: true });
    const hash = createHash("sha256");
    for await (const raw of createReadStream(path)) {
      const chunk: unknown = raw;
      if (!Buffer.isBuffer(chunk)) throw new Error("archive requires original raw Buffer chunks");
      hash.update(chunk);
    }
    const after = statSync(path, { bigint: true });
    assert.equal(after.size, before.size);
    assert.equal(after.mtimeNs, before.mtimeNs);
    streams.push({ name, bytes: String(after.size), sha256: hash.digest("hex") });
  }
  writeFileSync(
    join(directory, "controller-streams.json"),
    JSON.stringify({ archiveOnly: true, streams }) + "\n",
    { flag: "wx" },
  );
}
