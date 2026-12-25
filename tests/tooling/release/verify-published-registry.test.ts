import { readToolingProgram } from "../support/program-path.ts";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { missingFromRegistry } from "../../../.x/support/release/verify_published/main.ts";
import { writeFakeCommand } from "../support/fake-command.ts";
import { fakeRegistryArchivePath } from "../support/fake-npm-registry.ts";

// Serves the exact version with its archive; the expected channel comes from TEST_TAG.
function fakeRegistry(bin: string): void {
  writeFakeCommand(
    bin,
    "curl",
    readToolingProgram("commands/verify-published-registry/curl.js.in", {
      ARCHIVE_MODULE: JSON.stringify(fakeRegistryArchivePath),
    }),
  );
}

async function missing(
  target: string,
  published: string,
  tag: string,
  tagVersion: string,
): Promise<string[]> {
  const bin = mkdtempSync(path.join(tmpdir(), "vize-verify-published-"));
  const saved = {
    PATH: process.env.PATH,
    TEST_PUBLISHED: process.env.TEST_PUBLISHED,
    TEST_TAG: process.env.TEST_TAG,
    TEST_TAG_VERSION: process.env.TEST_TAG_VERSION,
  };
  try {
    fakeRegistry(bin);
    process.env.PATH = `${bin}${path.delimiter}${process.env.PATH ?? ""}`;
    process.env.TEST_PUBLISHED = published;
    process.env.TEST_TAG = tag;
    process.env.TEST_TAG_VERSION = tagVersion;
    return await missingFromRegistry(target, ["vize", "@vizejs/native"], 1, 0);
  } finally {
    // Keep the environment object's identity so later child processes still
    // observe the next test's fake PATH and registry responses on Node 26.
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(bin, { recursive: true, force: true });
  }
}

test("verification accepts a later release's latest tag", async () => {
  assert.deepEqual(await missing("0.580.0", "0.580.0", "latest", "0.580.0"), []);
  // The next release can publish while this one still waits for propagation,
  // and an npm resume of an older version publishes under its backfill tag
  // while `latest` stays on the newer release, exactly as publish-npm checks.
  assert.deepEqual(await missing("0.580.0", "0.580.0", "latest", "0.581.0"), []);
  assert.deepEqual(await missing("0.580.0", "0.580.0", "latest", "0.582.0"), []);
});

test("verification still requires the exact version and a current latest tag", async () => {
  assert.deepEqual(await missing("0.580.0", "0.579.0", "latest", "0.581.0"), [
    "vize",
    "@vizejs/native",
  ]);
  assert.deepEqual(await missing("0.580.0", "0.580.0", "latest", "0.579.0"), [
    "vize",
    "@vizejs/native",
  ]);
  assert.deepEqual(await missing("0.580.0", "0.580.0", "latest", "0.581.0-beta.1"), [
    "vize",
    "@vizejs/native",
  ]);
});

test("verification follows prerelease dist-tags without moving latest", async () => {
  assert.deepEqual(await missing("1.1.0-alpha.1", "1.1.0-alpha.1", "alpha", "1.1.0-alpha.1"), []);
  assert.deepEqual(await missing("1.1.0-alpha.1", "1.1.0-alpha.1", "alpha", "1.1.0-alpha.2"), []);
  assert.deepEqual(await missing("1.1.0-alpha.1", "1.1.0-alpha.1", "latest", "0.731.0"), [
    "vize",
    "@vizejs/native",
  ]);
});

test("verification finds the v1 prereleases under latest", async () => {
  assert.deepEqual(await missing("1.0.0-alpha.2", "1.0.0-alpha.2", "latest", "1.0.0-alpha.2"), []);
  assert.deepEqual(await missing("1.0.0-alpha.2", "1.0.0-alpha.2", "latest", "1.0.0-beta.0"), []);
  assert.deepEqual(await missing("1.0.0-rc.1", "1.0.0-rc.1", "latest", "1.0.0"), []);
  assert.deepEqual(await missing("0.936.0", "0.936.0", "latest", "1.0.0-alpha.2"), []);
  assert.deepEqual(await missing("1.0.0-alpha.2", "1.0.0-alpha.2", "latest", "0.935.0"), [
    "vize",
    "@vizejs/native",
  ]);
});
