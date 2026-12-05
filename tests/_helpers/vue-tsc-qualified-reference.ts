import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { CommandResult } from "./realworld-typecheck.ts";

const fixture = new URL("../_fixtures/vue-tsc/checkjs-template-ref-3.3.14/", import.meta.url);
const repoRoot = path.resolve(import.meta.dirname, "../..");
const hash = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
type Provider = {
  name: string;
  resolveFrom: string;
  version: string;
  packageSha256: string;
  files: { path: string; sha256: string }[];
};
type Input = { path: string; bytesBase64: string; sha256: string };
type Observation = {
  id: string;
  inputs: Input[];
  status: number;
  stdoutBase64: string;
  stderrBase64: string;
  expectedOriginalTestValue: unknown;
};
const profile = JSON.parse(fs.readFileSync(new URL("profile.json", fixture), "utf8")) as {
  binaryRelativePath: string;
  files: Record<string, string>;
  providers: Provider[];
};
for (const [file, digest] of Object.entries(profile.files)) {
  assert.equal(hash(fs.readFileSync(new URL(file, fixture))), digest, file);
}
const observations = JSON.parse(
  fs.readFileSync(new URL("oracle-observations.json.txt", fixture), "utf8"),
) as Observation[];
const expectedProviders = profile.providers;

/** The actual provider closure is part of the finite reference, not a version hint. */
export function assertQualifiedProviders(actual: Provider[]): void {
  assert.deepEqual(actual, expectedProviders, "vue-tsc reference provider changed");
}

const verifiedProviders = new Map<string, Provider>();
function observeProviders(workspace: string): Provider[] {
  const roots = new Map([["tests", path.join(repoRoot, "tests/package.json")]]);
  return expectedProviders.map((expected) => {
    const pkg =
      expected.resolveFrom === "workspaceVueTypes"
        ? fs.realpathSync(path.join(workspace, "node_modules/vue/package.json"))
        : createRequire(roots.get(expected.resolveFrom)!).resolve(`${expected.name}/package.json`);
    roots.set(expected.name, pkg);
    const previous = verifiedProviders.get(pkg);
    if (previous) return previous;
    const bytes = fs.readFileSync(pkg);
    const metadata = JSON.parse(bytes.toString()) as { name: string; version: string };
    const actual = {
      name: metadata.name,
      resolveFrom: expected.resolveFrom,
      version: metadata.version,
      packageSha256: hash(bytes),
      files: expected.files.map(({ path: relative }) => ({
        path: relative,
        sha256: hash(fs.readFileSync(path.join(path.dirname(pkg), relative))),
      })),
    };
    verifiedProviders.set(pkg, actual);
    return actual;
  });
}

function inputFiles(workspace: string): Input[] {
  const files: Input[] = [];
  function visit(directory: string) {
    for (const item of fs.readdirSync(directory, { withFileTypes: true })) {
      if (item.name === "node_modules") continue;
      const file = path.join(directory, item.name);
      if (item.isDirectory()) visit(file);
      else if (item.isFile()) {
        const bytes = fs.readFileSync(file);
        files.push({
          path: path.relative(workspace, file).split(path.sep).join("/"),
          bytesBase64: bytes.toString("base64"),
          sha256: hash(bytes),
        });
      }
    }
  }
  visit(workspace);
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

/** Retain full authored inputs, original expectations and raw upstream output. */
export function assertQualifiedObservation(
  id: string,
  inputs: Input[],
  result: CommandResult,
  originalExpected: unknown,
): void {
  const recorded = observations.find((row) => row.id === id);
  assert(recorded, `unqualified vue-tsc scenario: ${id}`);
  assert.deepEqual(
    originalExpected,
    recorded.expectedOriginalTestValue,
    `${id}: original baseline`,
  );
  assert.deepEqual(
    [...inputs].sort((a, b) => a.path.localeCompare(b.path)),
    [...recorded.inputs].sort((a, b) => a.path.localeCompare(b.path)),
    `${id}: inputs`,
  );
  assert.equal(result.status, recorded.status, `${id}: exit status`);
  assert.equal(
    result.stdout,
    Buffer.from(recorded.stdoutBase64, "base64").toString(),
    `${id}: raw stdout`,
  );
  assert.equal(
    result.stderr,
    Buffer.from(recorded.stderrBase64, "base64").toString(),
    `${id}: raw stderr`,
  );
}

export function assertVueTscReference(
  id: string,
  binary: string,
  workspace: string,
  result: CommandResult,
  originalExpected: unknown,
): CommandResult {
  assert.equal(
    fs.realpathSync(binary),
    fs.realpathSync(path.join(repoRoot, profile.binaryRelativePath)),
    "vue-tsc executable must belong to the qualified provider",
  );
  assertQualifiedProviders(observeProviders(workspace));
  assertQualifiedObservation(id, inputFiles(workspace), result, originalExpected);
  const recorded = observations.find((row) => row.id === id)!;
  return {
    status: recorded.status,
    stdout: Buffer.from(recorded.stdoutBase64, "base64").toString(),
    stderr: Buffer.from(recorded.stderrBase64, "base64").toString(),
  };
}
