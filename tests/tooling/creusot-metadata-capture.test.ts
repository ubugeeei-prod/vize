import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import {
  captureCommand,
  captureMetadata,
} from "../../tools/ci/commands/creusot-metadata-capture.ts";
const temp = realpathSync(mkdtempSync(join(tmpdir(), "vize-creusot-fd-capture-")));
after(() => rmSync(temp, { recursive: true, force: true }));
function record(value: unknown): Record<string, unknown> {
  assert(value !== null && typeof value === "object" && !Array.isArray(value));
  return Object.fromEntries(Object.entries(value));
}
void test("actual command raw bytes and status precede failed decoding or assertions", () => {
  const directory = join(temp, "raw-control");
  mkdirSync(directory);
  assert.throws(() =>
    captureMetadata(
      [
        process.execPath,
        "-e",
        "process.stdout.write(Buffer.from([255]));process.stderr.write('raw-error');process.exit(7)",
      ],
      directory,
    ),
  );
  const file = readdirSync(directory).find((name) => name.endsWith(".status.json"));
  assert(file);
  const status: unknown = JSON.parse(readFileSync(join(directory, file), "utf8"));
  const row = record(status);
  assert.equal(row.exitCode, 7);
  assert.equal(row.signal, null);
  assert(typeof row.stdout === "string" && typeof row.stderr === "string");
  assert.deepEqual(readFileSync(row.stdout), Buffer.from([255]));
  assert.equal(readFileSync(row.stderr, "utf8"), "raw-error");
});

void test("successful malformed JSON still retains raw bytes before parsing", () => {
  const directory = join(temp, "json-control");
  mkdirSync(directory);
  const bytes = captureMetadata(
    [process.execPath, "-e", "process.stdout.write('{');process.stderr.write('warning')"],
    directory,
  );
  assert.throws(() => JSON.parse(bytes.toString("utf8")));
  const file = readdirSync(directory).find((name) => name.endsWith(".status.json"));
  assert(file);
  const row = record(JSON.parse(readFileSync(join(directory, file), "utf8")));
  assert.equal(row.exitCode, 0);
  assert.equal(row.signal, null);
  assert.equal(row.error, null);
  assert(typeof row.stdout === "string" && typeof row.stderr === "string");
  assert.equal(readFileSync(row.stdout, "utf8"), "{");
  assert.equal(readFileSync(row.stderr, "utf8"), "warning");
});
void test("binary capture streams direct input/output FDs without text decoding or buffer limits", () => {
  const directory = join(temp, "binary");
  mkdirSync(directory);
  const inputPath = join(directory, "binary-input");
  const outputPath = join(directory, "binary-output");
  const bytes = Buffer.alloc(3 * 1024 * 1024, 255);
  bytes[17] = 0;
  writeFileSync(inputPath, bytes);
  const saved = captureCommand(
    [
      process.execPath,
      "-e",
      "const fs=require('node:fs'), b=Buffer.alloc(65536); for(let n;(n=fs.readSync(0,b,0,b.length,null));) fs.writeSync(1,b,0,n)",
    ],
    directory,
    { inputPath, outputPath },
  );
  assert.deepEqual(readFileSync(saved.stdout), bytes);
  const row = record(JSON.parse(readFileSync(saved.status, "utf8")));
  assert.equal(row.exitCode, 0);
  assert.equal(row.input, inputPath);
  assert.equal(row.stdout, outputPath);
});
