import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import {
  newSnapshotProtocol7Cases,
  SNAPSHOT_PROTOCOL7_ID,
} from "../../.x/support/compat/github/snapshot-protocol7-fixtures.ts";
import { readRecorded } from "../../.x/support/role-move-source.ts";
import { analyzeLegacyFix } from "../../.x/support/compat/github/report-legacy-fix-fixtures.ts";

const base = "463bb1ce6fa9ba3354a14314bfbb88d2404db05c";
const manifestPath = "tests/_fixtures/differential/typechecker/manifest.json";
// Replay this closed correction against its reviewed source world. Later ABI
// corrections have their own admission gates and cannot rewrite this preimage.
const head = "f1e985c9f0ab9d7afee6bd9b077423ee3a46b959";
const manifest = JSON.parse(
  execFileSync("git", ["show", `${head}:${manifestPath}`], {
    encoding: "utf8",
    maxBuffer: 32 << 20,
  }),
);
const current = manifest.snapshotSourceCases;
const row = current[0];
const paths = [
  ...row.sources.map((entry: { path: string }) => entry.path),
  ...row.tests
    .filter((entry: { package: string }) => entry.package === "vize_canon")
    .map((entry: { source: string }) => entry.source),
];
type Side = "base" | "head";
const cache = new Map<string, Buffer | null>();
function read(side: Side, path: string): Buffer | null {
  const key = `${side}:${path}`;
  if (cache.has(key)) return cache.get(key)!;
  let bytes: Buffer | null = null;
  const revision = side === "base" ? base : head;
  const present = execFileSync("git", ["ls-tree", revision, "--", path], { encoding: "utf8" });
  if (present)
    bytes = execFileSync("git", ["show", `${revision}:${path}`], { maxBuffer: 32 << 20 });
  cache.set(key, bytes);
  return bytes;
}
function validate(
  rows: unknown = current,
  previous?: unknown,
  overrides: Record<string, Buffer | null> = {},
) {
  return newSnapshotProtocol7Cases(
    previous,
    rows,
    readRecorded((side, path) =>
      Object.hasOwn(overrides, `${side}:${path}`)
        ? overrides[`${side}:${path}`]!
        : read(side, path),
    ),
    paths,
  );
}

test("protocol7 closure binds new inputs and real Rust consumers without native qualification credit", () => {
  const result = validate();
  assert.deepEqual(result.ids, [SNAPSHOT_PROTOCOL7_ID]);
  assert.equal(row.qualificationCredit, false);
  assert.equal(row.inputs.length, 5);
  assert.equal(row.tests.length, 8);
  assert.equal(result.sources.size, 6);
  assert(!result.sources.has("crates/vize_canon/src/lsp_client/diagnostics/batch.rs"));
  assert.deepEqual(
    row.tests
      .filter((entry: { package: string }) => entry.package === "vize_maestro")
      .map((entry: { selector: string }) => entry.selector.split("::").at(-1)),
    [
      "an_unfinished_statement_reports_its_syntax_error_alone",
      "a_type_error_found_before_the_statement_was_typed_stays",
    ],
  );
});

test("protocol7 registration refuses altered identities, scope, sources, inputs and tests", () => {
  for (const mutate of [
    (value: typeof row) => (value.id += "-other"),
    (value: typeof row) => (value.state = "draft"),
    (value: typeof row) => (value.adapter += "-other"),
    (value: typeof row) => (value.qualificationCredit = true),
    (value: typeof row) => (value.nativeSha256 = "0".repeat(64)),
    (value: typeof row) => value.targets.push("batch"),
    (value: typeof row) => value.sources.pop(),
    (value: typeof row) => (value.sources[0].after = "0".repeat(64)),
    (value: typeof row) => value.inputs.pop(),
    (value: typeof row) => (value.inputs[0].sha256 = "0".repeat(64)),
    (value: typeof row) => (value.tests[0].selector += "_other"),
    (value: typeof row) => value.unchanged.pop(),
    (value: typeof row) => value.frozen.pop(),
  ]) {
    const changed = structuredClone(current);
    mutate(changed[0]);
    assert.throws(() => validate(changed));
  }
  assert.throws(() => validate([]));
  assert.throws(() => validate([...current, current[0]]));
});

test("every owned source, complete fixture, test and historical frozen image is required", () => {
  const required = new Set<string>([
    ...row.sources.map((entry: { path: string }) => entry.path),
    ...row.inputs.map((entry: { path: string }) => entry.path),
    ...row.tests.map((entry: { source: string }) => entry.source),
    ...row.unchanged.map((entry: { path: string }) => entry.path),
    ...row.frozen.map((entry: { path: string }) => entry.path),
  ]);
  for (const path of required) {
    assert.throws(() => validate(current, undefined, { [`head:${path}`]: null }), path);
    const changed = Buffer.concat([read("head", path)!, Buffer.from("\nchanged")]);
    assert.throws(() => validate(current, undefined, { [`head:${path}`]: changed }), path);
  }
  for (const entry of row.sources.filter((entry: { before: string | null }) => entry.before)) {
    assert.throws(() => validate(current, undefined, { [`base:${entry.path}`]: null }));
  }
});

test("historical ABI rows and source laws cannot change or lend a stale profile", () => {
  const changed = structuredClone(manifest);
  changed.protocolCases.find(
    (entry: { id: string }) => entry.id === "typechecker/protocol/native-beta-diagnostic-dto-10731",
  ).state = "draft";
  assert.throws(() =>
    validate(current, undefined, {
      [`head:${manifestPath}`]: Buffer.from(JSON.stringify(changed)),
    }),
  );
  for (const entry of row.unchanged) {
    assert.throws(() => validate(current, undefined, { [`base:${entry.path}`]: null }));
  }
  const historical = validate(current, current);
  assert.deepEqual(historical.ids, []);
  assert.equal(historical.sources.size, 0);
  assert.throws(() => validate([], current));
});

test("the ordinary fix gate admits only this closed source correction", () => {
  const analyze = (selected: string[]) =>
    analyzeLegacyFix({
      title: "fix(canon): preserve native diagnostic phases for protocol 7 snapshots",
      paths: selected,
      readFile: read,
    });
  const accepted = analyze(paths);
  assert.deepEqual(
    accepted.products.map((entry) => entry.state),
    ["new-inputs-registered"],
  );
  assert(accepted.products[0]!.cases.includes(SNAPSHOT_PROTOCOL7_ID));
  const extra = analyze([...paths, "crates/vize_canon/src/lsp_client/diagnostics/batch.rs"]);
  assert.equal(extra.products[0]!.state, "new-input-missing");
});
