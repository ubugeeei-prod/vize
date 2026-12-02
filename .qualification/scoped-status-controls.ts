/** Observer-only scope controls; never starts or builds the product. */
import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
  renameSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { object } from "./schema.ts";
import { sha, base, head, type Side } from "./types.ts";
import {
  negativeWorkloads,
  negativeScope,
  expectedNegativeStderr,
  assertNegativeScope,
  assertNativeOutcome,
  type NormalArtifact,
  type NegativeScope,
  type NativeOutcome,
  type InvocationIdentity,
} from "./scoped-status.ts";

const fixture = realpathSync(mkdtempSync(path.join(tmpdir(), "vize-project-discovery-")));
const empty = '{"files":[],"include":[]}';
const reference: unknown = JSON.parse(
  readFileSync(".qualification/negative-source-contracts.json", "utf8"),
);
assert(object(reference) && object(reference.normalReference));
const normalReferences = reference.normalReference;
let positiveScopes = 0,
  negativeCases = 0,
  unchangedGenericOutcomes = 0;
function artifact(side: Side): NormalArtifact {
  const row: unknown = normalReferences[side];
  assert(object(row));
  assert(
    typeof row.tree === "string" && typeof row.sha256 === "string" && typeof row.bytes === "number",
  );
  return {
    side,
    source: side === "base" ? base : head,
    tree: row.tree,
    sha256: row.sha256,
    bytes: row.bytes,
    path: path.resolve("evidence", `${side}-vize`),
    sourcePath: path.resolve(side, "target/x86_64-unknown-linux-gnu/release/vize"),
  };
}
function identity(scope: NegativeScope): InvocationIdentity {
  return { binary: scope.artifact.path, args: [...scope.args], cwd: scope.cwd, noColor: "1" };
}
function outcome(scope: NegativeScope): NativeOutcome {
  return {
    status: 2,
    signal: null,
    error: null,
    stdout: Buffer.alloc(0),
    stderr: expectedNegativeStderr(scope),
  };
}
function rejectScope(scope: NegativeScope, mutate: (value: Record<string, unknown>) => void): void {
  const value: unknown = JSON.parse(JSON.stringify(scope));
  assert(object(value));
  mutate(value);
  assert.throws(() => assertNegativeScope(value));
  negativeCases++;
}
function rejectOutcome(scope: NegativeScope, mutate: (value: NativeOutcome) => void): void {
  const value = outcome(scope);
  mutate(value);
  assert.throws(() => assertNativeOutcome(identity(scope), value, scope));
  negativeCases++;
}
try {
  for (const root of ["typescript", "javascript", "empty", "invalid"])
    mkdirSync(path.join(fixture, root, ...Array(12).fill("deep"), "src"), { recursive: true });
  writeFileSync(path.join(fixture, "typescript/tsconfig.json"), empty);
  mkdirSync(path.join(fixture, "typescript/nested"));
  writeFileSync(path.join(fixture, "typescript/nested/jsconfig.json"), "{}");
  writeFileSync(path.join(fixture, "javascript/jsconfig.json"), empty);
  mkdirSync(path.join(fixture, "invalid/tsconfig.json"));
  writeFileSync(path.join(fixture, "invalid/jsconfig.json"), "{}");
  const scopes: NegativeScope[] = [];
  for (const side of ["base", "head"] as const)
    for (const workload of negativeWorkloads) {
      const scope = negativeScope(fixture, workload, artifact(side));
      scopes.push(scope);
      assertNativeOutcome(identity(scope), outcome(scope), scope);
      positiveScopes++;
      for (const status of [0, 1, 3, 7, null])
        rejectOutcome(scope, (value) => {
          value.status = status;
        });
      rejectOutcome(scope, (value) => {
        value.stdout = Buffer.from("unexpected");
      });
      rejectOutcome(scope, (value) => {
        value.stdout = Buffer.from([255]);
      });
      rejectOutcome(scope, (value) => {
        value.stderr = Buffer.concat([value.stderr, Buffer.from("extra\n")]);
      });
      rejectOutcome(scope, (value) => {
        value.stderr = value.stderr.subarray(0, value.stderr.length - 1);
      });
      rejectOutcome(scope, (value) => {
        value.stderr = Buffer.from([255]);
      });
      rejectOutcome(scope, (value) => {
        value.signal = "SIGTERM";
      });
      rejectOutcome(scope, (value) => {
        value.error = "launch failed";
      });
      for (const mutate of [
        (value: InvocationIdentity) => {
          value.binary = process.execPath;
        },
        (value: InvocationIdentity) => {
          value.args = [...value.args, "--format", "json"];
        },
        (value: InvocationIdentity) => {
          value.cwd = path.dirname(value.cwd);
        },
        (value: InvocationIdentity) => {
          value.noColor = undefined;
        },
      ]) {
        const value = identity(scope);
        mutate(value);
        assert.throws(() => assertNativeOutcome(value, outcome(scope), scope));
        negativeCases++;
      }
    }
  const scope = scopes[0];
  assert(scope);
  for (const [field, value] of [
    ["schema", "generic-exit2"],
    ["version", 2],
    ["workload", "full-check"],
    ["cwd", fixture],
    ["selectedConfig", path.join(fixture, "typescript/jsconfig.json")],
    ["args", ["check", "--quiet"]],
  ] as const)
    rejectScope(scope, (row) => {
      row[field] = value;
    });
  for (const [field, value] of [
    ["side", "unknown"],
    ["source", head],
    ["tree", "c".repeat(40)],
    ["sha256", "c".repeat(64)],
    ["bytes", 1],
    ["path", path.resolve("evidence/fake-vize")],
    ["sourcePath", "/unrelated/target/release/vize"],
  ] as const)
    rejectScope(scope, (row) => {
      assert(object(row.artifact));
      row.artifact[field] = value;
    });
  // Identity, bytes and input trees are checked after each native invocation,
  // not accepted solely because an earlier binding was valid.
  const config = scope.selectedConfig;
  writeFileSync(config, '{"files": [],"include":[]}');
  assert.throws(() => assertNativeOutcome(identity(scope), outcome(scope), scope));
  negativeCases++;
  writeFileSync(config, empty);
  const source = path.join(fixture, "typescript/Unexpected.vue");
  writeFileSync(source, "<template />");
  assert.throws(() => assertNativeOutcome(identity(scope), outcome(scope), scope));
  negativeCases++;
  rmSync(source);
  renameSync(config, `${config}.real`);
  symlinkSync(`${config}.real`, config);
  assert.throws(() => assertNativeOutcome(identity(scope), outcome(scope), scope));
  negativeCases++;
  rmSync(config);
  renameSync(`${config}.real`, config);
  const invalid = scopes.find((entry) => entry.workload === "cli-invalid-selected");
  assert(invalid);
  rmSync(invalid.selectedConfig, { recursive: true });
  assert.throws(() => assertNativeOutcome(identity(invalid), outcome(invalid), invalid));
  negativeCases++;
  writeFileSync(invalid.selectedConfig, "{}");
  assert.throws(() => assertNativeOutcome(identity(invalid), outcome(invalid), invalid));
  negativeCases++;
  rmSync(invalid.selectedConfig);
  mkdirSync(invalid.selectedConfig);
  const javascript = scopes.find((entry) => entry.workload === "cli-empty-javascript");
  assert(javascript);
  rejectOutcome(javascript, (value) => {
    value.stderr = expectedNegativeStderr(scope);
  });
  rejectOutcome(invalid, (value) => {
    value.stderr = expectedNegativeStderr(scope);
  });
  const alias = `${fixture}-alias`;
  symlinkSync(fixture, alias);
  rejectScope(scope, (value) => {
    value.fixture = alias;
  });
  rmSync(alias);
  // Complete message bytes reproduce the independently retained first original
  // failure; no normalization or replacement of its original raw packet.
  const originalPacketScope = {
    ...scope,
    selectedConfig: "/tmp/vize-project-discovery-nbpAPa/typescript/tsconfig.json",
  };
  assert.equal(
    sha(expectedNegativeStderr(originalPacketScope)),
    "e5281f30147479f979bdc7e493db0bad942ab39050253691ccbf449a63e510b5",
  );
  for (const status of [0, 1])
    for (const stdout of [Buffer.alloc(0), Buffer.from("ordinary output")]) {
      assertNativeOutcome(
        { binary: process.execPath, args: [], cwd: fixture, noColor: undefined },
        { status, signal: null, error: null, stdout, stderr: Buffer.from("ordinary stderr") },
      );
      unchangedGenericOutcomes++;
    }
  assert.throws(() => assertNativeOutcome(identity(scope), outcome(scope)));
  negativeCases++;
  for (const status of [2, 3, 7, null]) {
    assert.throws(() => assertNativeOutcome(identity(scope), { ...outcome(scope), status }));
    negativeCases++;
  }
  for (const value of [null, [], {}, "code2", 2]) {
    assert.throws(() => assertNegativeScope(value));
    negativeCases++;
  }
  mkdirSync("evidence", { recursive: true });
  writeFileSync(
    "evidence/scoped-status-controls.json",
    JSON.stringify(
      {
        schema: "vize.project-discovery.scoped-status-controls",
        version: 1,
        positiveScopes,
        negativeCases,
        unchangedGenericOutcomes,
        originalRawMessageSha256:
          "e5281f30147479f979bdc7e493db0bad942ab39050253691ccbf449a63e510b5",
        fixtureOrOracleRewrites: 0,
        normalArtifactPreflightScope:
          "real source/retained ELF checks run only after normal build; these pure controls never execute an ELF",
        productInvocations: 0,
        rustBuilds: 0,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(
    JSON.stringify({
      positiveScopes,
      negativeCases,
      unchangedGenericOutcomes,
      productInvocations: 0,
      rustBuilds: 0,
    }),
  );
} finally {
  rmSync(fixture, { recursive: true, force: true });
}
