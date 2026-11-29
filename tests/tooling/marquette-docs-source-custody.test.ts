import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { test } from "node:test";

const root = realpathSync(resolve(import.meta.dirname, "../.."));
const schema = "crates/vize_marquette/schema/application-contract.schema.json";

function copiedSource() {
  const directory = mkdtempSync(join(tmpdir(), "vize-marquette-docs-guard-"));
  const sourceFiles = [
    "package.json",
    "npm/marquette/package.json",
    "npm/marquette/scripts/check-documentation.ts",
    "tools/support/documentation/markdown-recipes.ts",
    "tools/support/documentation/recipe-quality.ts",
    "tools/support/compat/package-managers/pnpm-pack-provider.ts",
    "tools/support/compat/package-managers/vite-managed-pnpm.ts",
    schema,
  ];
  for (const file of sourceFiles) {
    const target = join(directory, file);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(root, file), target);
  }
  const git = (args: string[]) => execFileSync("git", args, { cwd: directory, encoding: "utf8" });
  git(["init", "-q"]);
  git(["add", "--", ...sourceFiles]);
  git([
    "-c",
    "user.name=Vize",
    "-c",
    "user.email=vize@example.invalid",
    "commit",
    "-qm",
    "test: seed copied documentation source",
  ]);
  symlinkSync(
    realpathSync(join(root, "node_modules")),
    join(directory, "node_modules"),
    process.platform === "win32" ? "junction" : "dir",
  );
  return directory;
}

function refused(directory: string, temp: string) {
  const result = spawnSync(
    process.execPath,
    [join(directory, "npm/marquette/scripts/check-documentation.ts")],
    {
      cwd: directory,
      encoding: "utf8",
      timeout: 20_000,
      env: { ...process.env, RUNNER_TEMP: temp },
    },
  );
  assert.equal(result.error, undefined);
  assert.equal(result.signal, null);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  const evidence = join(directory, "target/marquette-docs-evidence");
  const attempts = readdirSync(evidence);
  assert.equal(attempts.length, 1, "The actual refused invocation must retain its receipt");
  const attempt = join(evidence, attempts[0]!);
  const receipt = JSON.parse(readFileSync(join(attempt, "receipt.json"), "utf8")) as {
    status: string;
    error: string;
    consumer?: string;
  };
  assert.equal(receipt.status, "failed");
  return { receipt, attempt };
}

void test("inside-checkout consumers refuse by physical path and clean the created directory", () => {
  const directory = copiedSource();
  try {
    // A leading '..' in a directory name is not an outside-checkout traversal.
    const temp = join(directory, "..inside");
    mkdirSync(temp);
    const { receipt } = refused(directory, temp);
    assert.match(receipt.error, /Consumer must be outside the checkout/u);
    assert.deepEqual(readdirSync(temp), [], "Refused allocation must not leak the consumer");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

void test("allocation failure retains a failed receipt before any package operation", () => {
  const directory = copiedSource();
  try {
    const { receipt } = refused(directory, join(directory, "missing-parent"));
    assert.match(receipt.error, /ENOENT/u);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

void test("an edited canonical schema refuses before packing even when the package source is unchanged", () => {
  const directory = copiedSource();
  const temp = mkdtempSync(join(tmpdir(), "vize-marquette-docs-outside-"));
  try {
    const marker = join(temp, "preexisting-owner.txt");
    writeFileSync(marker, "Keep unrelated runner files intact.\n");
    const filename = join(directory, schema);
    writeFileSync(filename, `${readFileSync(filename, "utf8")}\n`);
    const { receipt, attempt } = refused(directory, temp);
    assert.match(receipt.error, /Documentation inputs must match the recorded source revision/u);
    assert.match(
      readFileSync(join(attempt, "source-status.stdout.log"), "utf8"),
      /crates\/vize_marquette\/schema\/application-contract\.schema\.json/u,
    );
    assert.equal(
      readFileSync(join(attempt, "source", schema), "utf8"),
      readFileSync(filename, "utf8"),
      "Refused schema bytes must remain in the raw evidence",
    );
    assert.ok(receipt.consumer, "The refusal must identify the actual allocated consumer");
    assert.equal(dirname(receipt.consumer), realpathSync(temp));
    assert.match(basename(receipt.consumer), /^vize-marquette-docs-/u);
    assert.equal(existsSync(receipt.consumer), false, "The allocated consumer must be cleaned");
    assert.deepEqual(
      readdirSync(temp).filter((name) => name.startsWith("vize-marquette-docs-")),
      [],
      "No owned consumer allocation may leak into the shared parent",
    );
    assert.equal(readFileSync(marker, "utf8"), "Keep unrelated runner files intact.\n");
  } finally {
    rmSync(temp, { recursive: true, force: true });
    rmSync(directory, { recursive: true, force: true });
  }
});
