// Named synthetic producer for Node-only custody controls. Never executes an ELF.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
const [payload] = process.argv.slice(2);
const fixture = JSON.parse(readFileSync(payload, "utf8"));
assert([0, 101].includes(fixture.status));
mkdirSync(path.dirname(fixture.file), { recursive: true });
writeFileSync(fixture.file, Buffer.from(fixture.bytes, "base64"));
process.stdout.write(fixture.stdout);
process.stderr.write(fixture.stderr);
process.exitCode = fixture.status;
