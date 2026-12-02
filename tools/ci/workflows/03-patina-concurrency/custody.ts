import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { assertPrebuild, assertSourceIdentity, json } from "./validation.ts";
import { ciSourceIdentity } from "../../../../npm/native/scripts/formatter-history-ci-build.mjs";

const generated = ["npm/native/index.js", "npm/native/index.d.ts"] as const;
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const git = (root: string, ...args: string[]) => execFileSync("git", args, { cwd: root });
const write = (file: string, value: unknown) =>
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { flag: "wx" });
function wrappers(root: string, output?: string, phase?: string) {
  return Object.fromEntries(
    generated.map((file) => {
      const bytes = fs.readFileSync(path.join(root, file));
      if (output)
        fs.writeFileSync(path.join(output, `${phase}-${path.basename(file)}`), bytes, {
          flag: "wx",
        });
      return [file, { bytes: bytes.length, sha256: hash(bytes) }];
    }),
  );
}

/** Preserve the clean authored source and original wrappers before build:ci. */
export function prepareBuild(root: string, output: string) {
  fs.mkdirSync(output);
  const diff = git(root, "diff", "--binary", "HEAD");
  fs.writeFileSync(path.join(output, "prebuild-source.diff"), diff, { flag: "wx" });
  const source = ciSourceIdentity(path.join(root, "npm/native"));
  assertSourceIdentity(source);
  assert.equal(
    git(root, "ls-files", "--others", "--exclude-standard").length,
    0,
    "no untracked authored inputs before the build",
  );
  write(path.join(output, "prebuild-source.json"), {
    source,
    generated: wrappers(root, output, "original"),
  });
  assert.equal(
    source.workingDiff,
    hash(Buffer.alloc(0)),
    "authored checkout must be clean before the ordinary build",
  );
  return source;
}

/** Admit only the ordinary builder's two existing generated output paths. */
export function freezeBuild(root: string, output: string, helper: string) {
  const before = json(path.join(output, "prebuild-source.json"));
  assertPrebuild(before);
  const diff = git(root, "diff", "--binary", "HEAD");
  fs.writeFileSync(path.join(output, "generated-source.diff"), diff, { flag: "wx" });
  const afterGenerated = wrappers(root, output, "generated");
  // This owning validator refuses every authored-source change, with exactly
  // index.js/index.d.ts as its established generated-output boundary.
  const source = ciSourceIdentity(path.join(root, "npm/native"));
  assertSourceIdentity(source);
  assert.deepEqual({ ...source, workingDiff: before.source.workingDiff }, before.source);
  const binaries = fs
    .readdirSync(path.join(root, "npm/native"))
    .filter((file) => file.endsWith(".node"));
  assert.equal(binaries.length, 1, "the single ordinary native build must be selected");
  const binaryPath = path.join(root, "npm/native", binaries[0]!);
  const binaryBytes = fs.readFileSync(binaryPath);
  const binary = { filename: binaries[0]!, bytes: binaryBytes.length, sha256: hash(binaryBytes) };
  const nonHelperDiff = () =>
    git(root, "diff", "--binary", "HEAD", "--", ".", `:(exclude)${helper}`);
  const frozenDiff = hash(nonHelperDiff());
  const frozenUntracked = git(root, "ls-files", "--others", "--exclude-standard");
  const head = git(root, "rev-parse", "HEAD").toString().trim();
  write(path.join(output, "postbuild-source.json"), {
    source,
    generated: afterGenerated,
    binary,
    diffSha256: hash(diff),
  });
  return {
    source,
    binary,
    assertFrozen(expectedHelper: Uint8Array) {
      assert.equal(git(root, "rev-parse", "HEAD").toString().trim(), head);
      assert.deepEqual(
        git(root, "ls-files", "--others", "--exclude-standard"),
        frozenUntracked,
        "no new untracked source inputs during measurement",
      );
      assert.equal(
        hash(nonHelperDiff()),
        frozenDiff,
        "no source outside the measured helper may change",
      );
      assert.deepEqual(
        wrappers(root),
        afterGenerated,
        "generated wrappers must stay identical for both helpers",
      );
      assert.equal(
        hash(fs.readFileSync(binaryPath)),
        binary.sha256,
        "native image must stay identical for both helpers",
      );
      assert.equal(
        hash(fs.readFileSync(path.join(root, helper))),
        hash(expectedHelper),
        "only the exact selected helper bytes may run",
      );
    },
  };
}
