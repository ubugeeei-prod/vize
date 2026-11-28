import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
const source = JSON.parse(
  readFileSync(`${process.env.VIZE_ESLINT_EVIDENCE}/consumer.json`, "utf8"),
);
const packed = JSON.parse(
  readFileSync(`${process.env.VIZE_ESLINT_EVIDENCE}/packed-consumer.json`, "utf8"),
);
assert.equal(packed.nativeBuildToken, source.nativeBuildToken);
assert.deepEqual(packed.nativeImages, source.nativeImages);

// Exercise the actual installed consumer with the real source addon. A changed
// resolver program must fail before any resolver result can acquire authority.
const consumer = process.env.VIZE_ESLINT_PACKED_CONSUMER;
assert.ok(consumer);
const evidence = process.env.VIZE_ESLINT_EVIDENCE;
assert.ok(evidence);
const program = path.join(consumer, "resolve-bridge-provider.mjs");
const original = readFileSync(program);
const modified = Buffer.concat([original, Buffer.from("\n")]);
const refusalPath = path.join(evidence, "resolver-program-refusal.json");
try {
  writeFileSync(program, modified);
  const actual = spawnSync(process.execPath, ["--experimental-strip-types", "consumer.ts"], {
    cwd: consumer,
    env: { ...process.env, VIZE_ESLINT_PROVIDER_EVIDENCE: refusalPath },
    encoding: "utf8",
    timeout: 20_000,
  });
  writeFileSync(
    path.join(evidence, "resolver-program-refusal-command.json"),
    JSON.stringify(
      {
        status: actual.status,
        stdout: actual.stdout,
        stderr: actual.stderr,
        error: actual.error?.message,
      },
      null,
      2,
    ) + "\n",
  );
  assert.ifError(actual.error);
  assert.equal(actual.status, 1);
  assert.equal(actual.stdout, "");
  const refusal = JSON.parse(readFileSync(refusalPath, "utf8"));
  assert.equal(refusal.error.name, "AssertionError");
  assert.match(refusal.error.message, /^the resolver program must match the captured source/u);
  assert.equal(refusal.resolver.status, null);
  assert.equal(refusal.adapter, null);
  assert.equal(refusal.direct, null);
  const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
  assert.equal(refusal.resolver.program.sha256, hash(modified));
  assert.equal(refusal.resolver.program.expectedSha256, hash(original));
  assert.equal(refusal.resolver.program.sourceBase64, modified.toString("base64"));
} finally {
  writeFileSync(program, original);
  assert.deepEqual(readFileSync(program), original);
}
