import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
export function read(command: string, args: string[]) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trimEnd();
}
export function fileManifest(paths: string[]) {
  return Object.fromEntries(
    paths.flatMap((file) => {
      const stat = fs.lstatSync(file);
      if (stat.isSymbolicLink())
        return [[file, `symlink:${sha(Buffer.from(fs.readlinkSync(file)))}`]];
      return stat.isFile() ? [[file, sha(fs.readFileSync(file))]] : [];
    }),
  );
}
export function originalPkl(root: string, files: string[]) {
  assert.equal(process.env.VIZE_COVERAGE_CARGO, undefined, "original Cargo command");
  const ancestors = new Set<string>();
  for (const file of files.filter(
    (file) => file.startsWith("tests/fixtures/") && file.endsWith(".pkl"),
  )) {
    let current = path.dirname(path.resolve(root, file));
    for (;;) {
      ancestors.add(current);
      const parent = path.dirname(current);
      if (parent === current) break;
      current = parent;
    }
  }
  assert.ok(ancestors.has(root) && ancestors.has(path.join(root, "tests")));
  for (const ancestor of ancestors)
    for (const name of ["node_modules/.bin/pkl", "node_modules/@pkl-community/pkl/pkl"]) {
      assert.equal(
        fs.existsSync(path.join(ancestor, name)),
        false,
        "original global Pkl must not be shadowed",
      );
    }
  const command = read("sh", ["-c", "command -v pkl"]);
  const version = read(command, ["--version"]);
  assert.match(version, /0\.27\.2/u);
  const realpath = fs.realpathSync(command);
  return {
    path: command,
    realpath,
    version,
    sha256: sha(fs.readFileSync(realpath)),
    checked_ancestors: [...ancestors].sort(),
  };
}
type Identity = {
  sourceRevision: string;
  binaryPath: string;
  binarySha256: string;
  cliVersion: string;
};
export async function verifyCli(root: string, source: string) {
  const tools = (await import(
    pathToFileURL(path.join(root, "tests/differential/build-receipt.ts")).href
  )) as {
    expectedBuildIdentity(root: string): Identity;
    validateBuildReceipt(receipt: unknown, expected: Identity, recipe: string): void;
  };
  const expected = tools.expectedBuildIdentity(root);
  assert.equal(expected.sourceRevision, source);
  assert.equal(expected.binaryPath, "target/ci/vize");
  const binary = path.join(root, expected.binaryPath);
  const receipt: unknown = JSON.parse(fs.readFileSync(`${binary}.differential-build.json`, "utf8"));
  tools.validateBuildReceipt(
    receipt,
    expected,
    "cargo build --profile ci -p vize --features legacy",
  );
  return {
    ...expected,
    absolutePath: binary,
    bytes: fs.statSync(binary).size,
    buildReceipt: receipt,
  };
}
export function coverageImage(root: string, source: string) {
  const binary = path.join(root, "target/ci/coverage");
  assert.ok(fs.statSync(binary).isFile(), "actual original coverage executable");
  return {
    source,
    binary,
    sha256: sha(fs.readFileSync(binary)),
    bytes: fs.statSync(binary).size,
    recipe: "cargo run --profile ci -p vize_test_runner --bin coverage",
    profile: "ci",
  };
}
