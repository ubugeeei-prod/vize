import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { toolingTestFiles } from "./plan-tooling-tests.mjs";
import { toolingTestCommand } from "./run-tooling-tests.mjs";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const campaign = "tests/tooling/content-mapper-instance-globals-10617.test.ts";
const authorityFile =
  "tests/fixtures/typechecker/undeclared-instance-globals-10617/host-authority.json";
const evidence = path.join(root, "target/differential/instance-globals-source-host");
type TestCommand = (plan: unknown, available: unknown, shard: unknown) => unknown[];

/** Provision the physical third host only where the complete campaign actually runs. */
export function needsInstanceGlobalsSourceHost(plan: unknown, available: unknown, shard: unknown) {
  assert.equal(
    (plan as { tier?: unknown })?.tier,
    "merge",
    "source hosts belong to full qualification",
  );
  return (toolingTestCommand as TestCommand)(plan, available, shard).slice(2).includes(campaign);
}

function git(directory: string, ...args: string[]) {
  return execFileSync("git", ["-C", directory, ...args], { encoding: "utf8" }).trim();
}

/** Build the unchanged authority revision; published native packages cannot stand in for it. */
export function buildInstanceGlobalsSourceHost(checkout: string, temporary: string, run: string) {
  assert.match(run, /^\d+$/u);
  const authority = JSON.parse(fs.readFileSync(path.join(root, authorityFile), "utf8"));
  assert.equal(authority.schema, "vize.instance-globals-host-authority");
  assert.equal(authority.version, 1);
  const pinned = authority.sourceHost;
  assert.equal(pinned.repository, "microsoft/TypeScript");
  assert.equal(pinned.revision, "d6c4afddb2c55f4a9dea7b59293a99a8fdea1799");
  assert.equal(pinned.workingDirectory, "tsc");
  assert.equal(pinned.libs, "tsc/internal/bundled/libs/*.d.ts");
  assert.equal(pinned.recipe, 'go build -tags=noembed -trimpath -o "$RUNNER_TEMP/tsgo" ./cmd/tsc');
  assert.equal(git(checkout, "rev-parse", "HEAD"), pinned.revision);
  assert.equal(git(checkout, "status", "--porcelain", "--untracked-files=all"), "");
  const source = git(root, "rev-parse", "HEAD");
  assert.match(source, /^[a-f0-9]{40}$/u);
  const output = path.join(temporary, "instance-globals-source-host");
  fs.mkdirSync(output);
  const binary = path.join(output, "tsgo");
  execFileSync("go", ["build", "-tags=noembed", "-trimpath", "-o", binary, "./cmd/tsc"], {
    cwd: path.join(checkout, pinned.workingDirectory),
    stdio: "inherit",
  });
  const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
  const libs = path.join(checkout, "tsc/internal/bundled/libs");
  const declarations = fs
    .readdirSync(libs)
    .filter((name) => name.endsWith(".d.ts"))
    .sort();
  assert.ok(declarations.includes("lib.d.ts"));
  const libraryHashes = declarations.map((name) => {
    const bytes = fs.readFileSync(path.join(libs, name));
    fs.writeFileSync(path.join(output, name), bytes);
    return { name, sha256: sha(bytes), bytes: bytes.length };
  });
  assert.equal(git(checkout, "rev-parse", "HEAD"), pinned.revision);
  assert.equal(git(checkout, "status", "--porcelain", "--untracked-files=all"), "");
  const version = spawnSync(binary, ["--version"], { encoding: "utf8" });
  assert.equal(version.status, 0);
  assert.equal(version.signal, null);
  assert.equal(version.error, undefined);
  assert.equal(version.stderr, "");
  assert.match(version.stdout, /^Version [^\r\n]+\n$/u);
  const bytes = fs.readFileSync(binary);
  const receipt = {
    schema: "vize.instance-globals-source-host",
    version: 1,
    repository: pinned.repository,
    upstream: pinned.revision,
    source,
    run,
    binary: fs.realpathSync(binary),
    sha256: sha(bytes),
    size: bytes.length,
    compilerVersion: {
      status: version.status,
      signal: version.signal,
      error: null,
      stdout: version.stdout,
      stderr: version.stderr,
    },
  };
  fs.mkdirSync(evidence, { recursive: true });
  const receiptFile = path.join(evidence, "source-host.json");
  fs.writeFileSync(receiptFile, `${JSON.stringify(receipt, null, 2)}\n`);
  fs.writeFileSync(
    path.join(evidence, "build.json"),
    `${JSON.stringify(
      {
        authority,
        checkedOutRevision: pinned.revision,
        cleanSourceBeforeAndAfterBuild: true,
        goVersion: execFileSync("go", ["version"], { encoding: "utf8" }),
        libraries: libraryHashes,
        qualificationCredit: false,
      },
      null,
      2,
    )}\n`,
  );
  return { binary: receipt.binary, receiptFile };
}

/** Write the worker's `required` output and clear its stale receipts before any build. */
export function writeInstanceGlobalsSourceHostPlan(
  planFile: string,
  shard: unknown,
  output: string,
  available: unknown = toolingTestFiles(),
  evidenceDirectory = evidence,
) {
  const plan = JSON.parse(fs.readFileSync(planFile, "utf8"));
  const required = needsInstanceGlobalsSourceHost(plan, available, shard);
  // Sticky worker disks must not upload a previous run's source-host receipt.
  fs.rmSync(evidenceDirectory, { recursive: true, force: true });
  fs.appendFileSync(output, `required=${required}\n`);
  return required;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === "plan") {
    writeInstanceGlobalsSourceHostPlan(
      process.env.VIZE_TOOLING_TEST_PLAN!,
      process.env.VIZE_TOOLING_TEST_SHARD,
      process.env.GITHUB_OUTPUT!,
    );
  } else {
    assert.equal(process.argv[2], "build");
    const result = buildInstanceGlobalsSourceHost(
      path.join(root, ".vize-instance-globals-typescript"),
      process.env.RUNNER_TEMP!,
      process.env.GITHUB_RUN_ID!,
    );
    fs.appendFileSync(
      process.env.GITHUB_OUTPUT!,
      `binary=${result.binary}\nreceipt=${result.receiptFile}\n`,
    );
  }
}
