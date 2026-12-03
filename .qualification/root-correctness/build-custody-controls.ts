/** Node fixtures only: no Cargo, rustc, product executable, network or build invocation. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  createRoleTargets,
  assertEmptyRoleTarget,
  retainAttemptedCli,
  attestNormalCli,
  assertRetainedCli,
  removeCompletedBaseTarget,
  defaultFeatures,
  attestTestLauncher,
} from "./build-custody.ts";

const evidence = path.resolve(process.argv[2] ?? "root-evidence/build-custody-controls");
assert(!fs.existsSync(evidence));
fs.mkdirSync(evidence, { recursive: true });
const owner = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-fresh-role-control-")));
const targets = createRoleTargets(path.join(owner, "targets"));
const manifest =
  '[package]\nname = "vize"\n[features]\ndefault = ["glyph", "maestro"]\nglyph = []\nmaestro = []\n[dependencies]\n';
const roots = { base: path.join(owner, "base"), head: path.join(owner, "head") };
let rejected = 0;
const cases: string[] = [];
function refuse(name: string, operation: () => unknown): void {
  assert.throws(operation, name);
  rejected++;
  cases.push(name);
}
try {
  refuse("existing even-empty parent is reused", () => createRoleTargets(targets.parent));
  fs.writeFileSync(path.join(targets.head, "contamination"), "old artifact");
  refuse("HEAD must remain independently empty", () => assertEmptyRoleTarget(targets, "head"));
  fs.unlinkSync(path.join(targets.head, "contamination"));
  const headReal = path.join(owner, "original-head-target");
  fs.renameSync(targets.head, headReal);
  fs.symlinkSync(targets.base, targets.head, "dir");
  refuse("symlink role target is refused", () => assertEmptyRoleTarget(targets, "head"));
  fs.unlinkSync(targets.head);
  fs.renameSync(headReal, targets.head);
  const attempts: {
    base?: ReturnType<typeof retainAttemptedCli>;
    head?: ReturnType<typeof retainAttemptedCli>;
  } = {};
  for (const role of ["base", "head"] as const) {
    fs.mkdirSync(path.join(roots[role], "crates/vize/src"), { recursive: true });
    fs.writeFileSync(path.join(roots[role], "crates/vize/Cargo.toml"), manifest);
    fs.writeFileSync(
      path.join(roots[role], "crates/vize/src/main.rs"),
      `// ${role} fixture source only\n`,
    );
    fs.mkdirSync(path.join(targets[role], "ci"));
    fs.writeFileSync(
      path.join(targets[role], "ci/vize"),
      `${role} actual attempted fixture bytes; never executed\n`,
    );
    attempts[role] = retainAttemptedCli({
      role,
      revision: (role === "base" ? "a" : "b").repeat(40),
      source: roots[role],
      target: targets[role],
      evidence,
    });
  }
  const base = attempts.base,
    head = attempts.head;
  assert(base && head);
  const testBinary = path.join(targets.head, "ci/fixture-test");
  fs.writeFileSync(testBinary, "Node-authored test launcher fixture; never executed");
  const testStderr = path.join(evidence, "test-stderr.bin");
  fs.writeFileSync(
    testStderr,
    `\u001b[1m\u001b[92m     Running\u001b[0m unittests src/lib.rs (${testBinary})\n`,
  );
  attestTestLauncher(targets.head, testStderr);
  refuse("BASE cannot admit HEAD test launcher", () =>
    attestTestLauncher(targets.base, testStderr),
  );
  fs.writeFileSync(testStderr, "Finished but no Running unittests witness\n");
  refuse("missing actual test launcher witness", () =>
    attestTestLauncher(targets.head, testStderr),
  );
  const row = (attempt: typeof base) => ({
    reason: "compiler-artifact",
    fresh: false,
    manifest_path: path.join(attempt.source, "crates/vize/Cargo.toml"),
    target: {
      name: "vize",
      kind: ["bin"],
      src_path: path.join(attempt.source, "crates/vize/src/main.rs"),
    },
    features: ["default", "glyph", "maestro"],
    profile: { test: false },
    executable: attempt.built,
    filenames: [attempt.built],
  });
  const output = path.join(evidence, "cargo-fixture.jsonl");
  const writeMessages = (value: unknown) =>
    fs.writeFileSync(
      output,
      `${JSON.stringify(value)}\n${JSON.stringify({ reason: "build-finished", success: true })}\n`,
    );
  writeMessages(row(base));
  const baseCustody = attestNormalCli(base, output);
  writeMessages(row(head));
  attestNormalCli(head, output);
  const mutations: [string, (value: ReturnType<typeof row>) => unknown][] = [
    ["fresh=true", (value) => ({ ...value, fresh: true })],
    [
      "BASE artifact src_path for HEAD",
      (value) => ({
        ...value,
        target: { ...value.target, src_path: path.join(base.source, "crates/vize/src/main.rs") },
      }),
    ],
    [
      "BASE manifest for HEAD",
      (value) => ({ ...value, manifest_path: path.join(base.source, "crates/vize/Cargo.toml") }),
    ],
    ["wrong default features", (value) => ({ ...value, features: ["default", "glyph"] })],
    [
      "profiling feature cannot be added",
      (value) => ({ ...value, features: [...value.features, "profiling"] }),
    ],
    ["escaped executable", (value) => ({ ...value, executable: base.built })],
    ["test artifact cannot be normal CLI", (value) => ({ ...value, profile: { test: true } })],
    ["wrong target kind", (value) => ({ ...value, target: { ...value.target, kind: ["lib"] } })],
  ];
  for (const [name, mutate] of mutations) {
    writeMessages(mutate(row(head)));
    refuse(name, () => attestNormalCli(head, output));
    assertRetainedCli(head);
  }
  fs.writeFileSync(output, "{invalid raw Cargo JSON\n");
  refuse("malformed JSON preserves attempted bytes", () => attestNormalCli(head, output));
  assertRetainedCli(head);
  fs.writeFileSync(
    output,
    `${JSON.stringify(row(head))}\n${JSON.stringify(row(head))}\n${JSON.stringify({ reason: "build-finished", success: true })}\n`,
  );
  refuse("duplicate CLI artifact", () => attestNormalCli(head, output));
  writeMessages(row(head));
  fs.appendFileSync(output, `${JSON.stringify({ reason: "build-finished", success: false })}\n`);
  refuse("unsuccessful/duplicate build-finished", () => attestNormalCli(head, output));
  const old = fs.readFileSync(head.retained);
  fs.chmodSync(head.retained, 0o755);
  fs.writeFileSync(head.retained, "corrupted retained fixture");
  writeMessages(row(head));
  refuse("retained binary mismatch", () => attestNormalCli(head, output));
  fs.writeFileSync(head.retained, old);
  fs.chmodSync(head.retained, 0o555);
  fs.writeFileSync(output, `${JSON.stringify({ reason: "build-finished", success: true })}\n`);
  refuse("missing actual CLI artifact", () => attestNormalCli(head, output));
  const escapeTargets = createRoleTargets(path.join(owner, "escape-targets"));
  const outside = path.join(owner, "outside-binary");
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, "vize"), "outside role target fixture");
  fs.symlinkSync(outside, path.join(escapeTargets.base, "ci"), "dir");
  refuse("symlinked ci ancestor escapes role target", () =>
    retainAttemptedCli({
      role: "base",
      revision: "a".repeat(40),
      source: roots.base,
      target: escapeTargets.base,
      evidence: path.join(evidence, "escape"),
    }),
  );
  assert.deepEqual(defaultFeatures(manifest), ["default", "glyph", "maestro"]);
  assert.deepEqual(defaultFeatures(manifest.replace('["glyph", "maestro"]', '["glyph"]')), [
    "default",
    "glyph",
  ]);
  const emptyHead = path.join(owner, "empty-head");
  fs.mkdirSync(emptyHead);
  fs.renameSync(targets.head, path.join(owner, "head-built-keep"));
  fs.renameSync(emptyHead, targets.head);
  removeCompletedBaseTarget(targets, baseCustody);
  assert(!fs.existsSync(targets.base));
  assertRetainedCli(base, false);
  assertEmptyRoleTarget(targets, "head");
  fs.writeFileSync(
    path.join(evidence, "complete.json"),
    `${JSON.stringify(
      {
        schema: "vize.project-root.fresh-role-build-controls",
        version: 1,
        positiveNormalArtifacts: 2,
        rejected,
        cases,
        actualFixtureBytesRetainedBeforeMetadata: true,
        featuresDerivedFromOwningManifest: true,
        basePrivateBulkRemovedOnlyAfterVerifiedCopies: true,
        controlsAuthority:
          "Node-authored Cargo JSON/byte fixtures only; no claim real compiler ran",
        productInvocations: 0,
        rustBuilds: 0,
        rustMetadataCalls: 0,
        networkCalls: 0,
      },
      null,
      2,
    )}\n`,
  );
  console.log(
    JSON.stringify({
      positiveNormalArtifacts: 2,
      rejected,
      productInvocations: 0,
      rustBuilds: 0,
      rustMetadataCalls: 0,
    }),
  );
} finally {
  fs.rmSync(owner, { recursive: true, force: true });
}
