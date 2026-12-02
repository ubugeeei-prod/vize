/** Source-derived negative outcomes for exactly the four frozen discovery workloads. */
import assert from "node:assert/strict";
import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import path from "node:path";
import { isRetainedCli, object, readJson } from "./schema.ts";
import { base, head, sha, type BinaryRecord, type Side, type SourceRecord } from "./types.ts";

const referencePath = ".qualification/negative-source-contracts.json";
const referenceBytes = readFileSync(referencePath);
assert.equal(
  sha(referenceBytes),
  "32166a76016329605cf542bbec729b2d4e4474dfa95dc823827c56df673c5374",
);
const reference: unknown = JSON.parse(referenceBytes.toString("utf8"));
assert(object(reference) && object(reference.sources) && object(reference.normalReference));
assert.equal(reference.schema, "vize.project-discovery.negative-source-contracts");
assert.equal(reference.version, 1);
const sourceFiles = reference.sources;
const normalReference = reference.normalReference;

export const negativeWorkloads = [
  "cli-empty-typescript",
  "cli-deep-typescript",
  "cli-empty-javascript",
  "cli-invalid-selected",
] as const;
export type NegativeWorkload = (typeof negativeWorkloads)[number];
const emptyConfig = '{"files":[],"include":[]}';
const baseArgs = ["check", "--no-config", "--quiet"];
export type NormalArtifact = {
  side: Side;
  source: string;
  tree: string;
  path: string;
  sourcePath: string;
  sha256: string;
  bytes: number;
};
export type NegativeScope = {
  schema: "vize.project-discovery.negative-outcome";
  version: 1;
  workload: NegativeWorkload;
  artifact: NormalArtifact;
  fixture: string;
  cwd: string;
  selectedConfig: string;
  args: string[];
};
export type NativeOutcome = {
  status: number | null;
  signal: string | null;
  error: string | null;
  stdout: Buffer;
  stderr: Buffer;
};
export type InvocationIdentity = {
  binary: string;
  args: string[];
  cwd: string;
  noColor: string | undefined;
};

function expectedArtifact(side: Side): Record<string, unknown> {
  const expected: unknown = normalReference[side];
  assert(object(expected));
  assert.equal(expected.source, side === "base" ? base : head);
  assert(typeof expected.tree === "string" && /^[a-f0-9]{40}$/u.test(expected.tree));
  assert(typeof expected.sha256 === "string" && /^[a-f0-9]{64}$/u.test(expected.sha256));
  assert(
    typeof expected.bytes === "number" &&
      Number.isSafeInteger(expected.bytes) &&
      expected.bytes > 0,
  );
  return expected;
}
export function assertNormalArtifact(value: unknown): asserts value is NormalArtifact {
  assert(object(value));
  assert(value.side === "base" || value.side === "head");
  const expected = expectedArtifact(value.side);
  for (const field of ["source", "tree", "sha256", "bytes"])
    assert.equal(value[field], expected[field], `retained normal artifact ${field}`);
  assert(typeof value.path === "string" && path.isAbsolute(value.path));
  assert.equal(path.basename(value.path), `${value.side}-vize`);
  assert(typeof value.sourcePath === "string" && path.isAbsolute(value.sourcePath));
  assert(value.sourcePath.endsWith(`/${value.side}/target/x86_64-unknown-linux-gnu/release/vize`));
}
/** Hash real retained bytes once before any measured call; no new per-sample binary reads. */
export function bindNormalArtifact(
  side: Side,
  binary: BinaryRecord["cli"],
  source: SourceRecord,
): NormalArtifact {
  const retained = readJson(path.resolve("evidence", `${side}-cli-retained.json`), isRetainedCli);
  assert.equal(source.head, side === "base" ? base : head);
  assert.equal(retained.source, source.head);
  assert.equal(retained.tree, source.tree);
  assert.deepEqual(retained.cli, binary);
  const actual = {
    side,
    source: retained.source,
    tree: retained.tree,
    path: binary.path,
    sourcePath: binary.sourcePath,
    sha256: binary.sha256,
    bytes: binary.bytes,
  };
  assertNormalArtifact(actual);
  const info = lstatSync(binary.path);
  assert(info.isFile() && !info.isSymbolicLink(), "the exact owned normal ELF is required");
  assert.equal(info.size, actual.bytes);
  assert.equal(sha(readFileSync(binary.path)), actual.sha256);
  const pins: unknown = sourceFiles[source.head];
  assert(object(pins));
  assert.equal(Object.keys(pins).length, 6);
  for (const [file, hash] of Object.entries(pins)) {
    assert(typeof hash === "string" && /^[a-f0-9]{64}$/u.test(hash));
    assert.equal(
      sha(readFileSync(path.join(side, file))),
      hash,
      `${side} original exit contract ${file}`,
    );
  }
  return Object.freeze(actual);
}

type InputEntry = { path: string; kind: "directory" | "file"; bytes?: number; sha256?: string };
function expectedInput(workload: NegativeWorkload): InputEntry[] {
  const entries: InputEntry[] = [{ path: ".", kind: "directory" }];
  for (let depth = 1; depth <= 12; depth++)
    entries.push({ path: Array(depth).fill("deep").join("/"), kind: "directory" });
  entries.push({ path: `${Array(12).fill("deep").join("/")}/src`, kind: "directory" });
  if (workload === "cli-empty-typescript" || workload === "cli-deep-typescript") {
    entries.push(
      { path: "nested", kind: "directory" },
      { path: "nested/jsconfig.json", kind: "file", bytes: 2, sha256: sha("{}") },
    );
    entries.push({
      path: "tsconfig.json",
      kind: "file",
      bytes: Buffer.byteLength(emptyConfig),
      sha256: sha(emptyConfig),
    });
  } else if (workload === "cli-empty-javascript")
    entries.push({
      path: "jsconfig.json",
      kind: "file",
      bytes: Buffer.byteLength(emptyConfig),
      sha256: sha(emptyConfig),
    });
  else
    entries.push(
      { path: "tsconfig.json", kind: "directory" },
      { path: "jsconfig.json", kind: "file", bytes: 2, sha256: sha("{}") },
    );
  return entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}
function actualInput(root: string): InputEntry[] {
  const entries: InputEntry[] = [{ path: ".", kind: "directory" }];
  const walk = (directory: string) => {
    for (const name of readdirSync(directory).sort()) {
      const file = path.join(directory, name),
        info = lstatSync(file);
      const local = path.relative(root, file).split(path.sep).join("/");
      assert(!info.isSymbolicLink(), "frozen input has no aliases");
      if (info.isDirectory()) {
        entries.push({ path: local, kind: "directory" });
        walk(file);
      } else {
        assert(info.isFile());
        const bytes = readFileSync(file);
        entries.push({ path: local, kind: "file", bytes: bytes.length, sha256: sha(bytes) });
      }
    }
  };
  walk(root);
  return entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}
function layout(fixture: string, workload: NegativeWorkload) {
  const root = path.join(
    fixture,
    workload === "cli-empty-javascript"
      ? "javascript"
      : workload === "cli-invalid-selected"
        ? "invalid"
        : "typescript",
  );
  return {
    root,
    cwd:
      workload === "cli-deep-typescript" ? path.join(root, ...Array(12).fill("deep"), "src") : root,
    selectedConfig: path.join(
      root,
      workload === "cli-empty-javascript" ? "jsconfig.json" : "tsconfig.json",
    ),
    args:
      workload === "cli-invalid-selected"
        ? [...baseArgs, "--tsconfig", "tsconfig.json"]
        : [...baseArgs],
  };
}
export function assertNegativeScope(value: unknown): asserts value is NegativeScope {
  assert(object(value));
  assert.equal(value.schema, "vize.project-discovery.negative-outcome");
  assert.equal(value.version, 1);
  assert(negativeWorkloads.some((name) => name === value.workload));
  const workload = negativeWorkloads.find((name) => name === value.workload);
  assert(workload);
  assertNormalArtifact(value.artifact);
  assert(typeof value.fixture === "string" && path.isAbsolute(value.fixture));
  assert(
    /^vize-project-discovery-[A-Za-z0-9]{6}$/u.test(path.basename(value.fixture)),
    "exact frozen fixture owner",
  );
  assert.equal(realpathSync(value.fixture), value.fixture, "physical fixture spelling");
  const expected = layout(value.fixture, workload);
  assert.equal(value.cwd, expected.cwd);
  assert.equal(value.selectedConfig, expected.selectedConfig);
  assert.deepEqual(value.args, expected.args);
  assert.equal(realpathSync(expected.cwd), expected.cwd);
  assert.deepEqual(
    actualInput(expected.root),
    expectedInput(workload),
    "complete frozen negative input inventory",
  );
}
export function negativeScope(
  fixture: string,
  workload: NegativeWorkload,
  artifact: NormalArtifact,
): NegativeScope {
  const expected = layout(fixture, workload);
  const scope: NegativeScope = {
    schema: "vize.project-discovery.negative-outcome",
    version: 1,
    workload,
    artifact,
    fixture,
    cwd: expected.cwd,
    selectedConfig: expected.selectedConfig,
    args: expected.args,
  };
  assertNegativeScope(scope);
  return Object.freeze(scope);
}
export function expectedNegativeStderr(scope: NegativeScope): Buffer {
  return Buffer.from(
    scope.workload === "cli-invalid-selected"
      ? `Error: TypeScript config file not found: \`${scope.selectedConfig}\`; no files were checked.\n`
      : `Error: No supported source files were selected by TypeScript project \`${scope.selectedConfig}\`; no files were checked. Check the project's files/include/exclude and Vize ignores.\n`,
  );
}
/** Generic callers keep0/1. A declared negative must match its entire original2 outcome. */
export function assertNativeOutcome(
  identity: InvocationIdentity,
  outcome: NativeOutcome,
  scope?: NegativeScope,
): void {
  assert.equal(outcome.error, null);
  assert.equal(outcome.signal, null);
  if (!scope) {
    assert(outcome.status === 0 || outcome.status === 1, `native status ${outcome.status}`);
    return;
  }
  assertNegativeScope(scope);
  assert.equal(identity.binary, scope.artifact.path);
  assert.equal(identity.cwd, scope.cwd);
  assert.deepEqual(identity.args, scope.args);
  assert.equal(identity.noColor, "1");
  assert.equal(outcome.status, 2, "declared original negative outcome");
  assert.deepEqual(outcome.stdout, Buffer.alloc(0), "complete original empty stdout");
  assert.deepEqual(
    outcome.stderr,
    expectedNegativeStderr(scope),
    "complete source-derived original stderr",
  );
}
export function negativeReceipt(scope: NegativeScope) {
  return {
    ...scope,
    expected: {
      status: 2,
      signal: null,
      error: null,
      stdoutSha256: sha(Buffer.alloc(0)),
      stderrSha256: sha(expectedNegativeStderr(scope)),
      stderrUtf8: expectedNegativeStderr(scope).toString("utf8"),
    },
    expectedConfigKind: scope.workload === "cli-invalid-selected" ? "directory" : "file",
    expectedConfigBytesUtf8: scope.workload === "cli-invalid-selected" ? null : emptyConfig,
    expectedInputInventory: expectedInput(scope.workload),
    referenceSha256: sha(referenceBytes),
    declarationOnly:
      "full raw outcome and current input inventory are checked separately after this durable receipt",
  };
}
