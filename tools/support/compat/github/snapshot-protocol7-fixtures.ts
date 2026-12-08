// One closed protocol-7 correction. Registration authenticates source/input/test
// custody only; exact-host execution and whole-product acceptance stay separate.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { newNativeProjectLifetimeCases } from "./native-project-lifetime-fixtures.ts";
import { currentNativeBetaDtoObserver } from "./native-beta-dto-observer-successor.ts";
import {
  NATIVE_BETA_DTO_PROTOCOL_ID,
  nativeBetaDtoProtocolSource,
} from "./native-beta-dto-fixtures.ts";
import { protocolPartition } from "./native-beta-logical-workspace-fixtures.ts";

type Read = (side: "base" | "head", path: string) => Buffer | null;
type Manifest = {
  protocolCases?: unknown;
  snapshotSourceCases?: unknown;
  projectLifetimeCases?: unknown;
};
export const SNAPSHOT_PROTOCOL7_ID = "typechecker/protocol/snapshot-source-text-7-14466";
const manifestPath = "tests/_fixtures/differential/typechecker/manifest.json";
const prefix = "crates/vize_canon/src/lsp_client/";
const production = [
  `${prefix}editor_lsp/snapshot_source/protocol.rs`,
  `${prefix}editor_lsp/snapshot_source/protocol/protocol7.rs`,
  `${prefix}initial_diagnostics/native_diagnostics.rs`,
];
// This finite closure must be reviewed again if any source/input/test changes.
const registrationSha256 = "5a3ac0e0a192464b343f738b7aaacc75f5ecaddc5c534bf306057c94cb6cc968";
const hash = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
type Pin = { path: string; sha256: string };
type Source = { path: string; before: string | null; after: string };
type Test = { package: string; selector: string; source: string; sha256: string };
type Registration = {
  id: string;
  state: "active";
  adapter: "owned-native-snapshot-protocol7-v1";
  targets: string[];
  qualificationCredit: false;
  nativeUpstream: string;
  nativeSha256: string;
  sources: Source[];
  inputs: Pin[];
  tests: Test[];
  unchanged: Pin[];
  frozen: Pin[];
};

function pinned(read: Read, side: "base" | "head", path: string, expected: string) {
  const bytes = read(side, path);
  assert.ok(bytes, `missing ${side} protocol7 source/input: ${path}`);
  assert.equal(hash(bytes), expected, `changed ${side} protocol7 source/input: ${path}`);
  return bytes;
}

/** Preserve the observer's separate authority while selecting a new ABI correction. */
export function nativeDtoCorrections(
  product: string,
  previous: Manifest | null,
  current: Manifest,
  read: Read,
  paths: readonly string[],
  otherSources: readonly ReadonlySet<string>[],
) {
  const empty = { sources: new Set<string>(), evidence: null };
  if (product !== "typechecker") {
    return {
      currentObserver: empty,
      snapshot7: { ids: [] as string[], sources: new Set<string>() },
      projectLifetime: { ids: [] as string[], sources: new Set<string>() },
      dtoRequired: false,
    };
  }
  const currentObserver = currentNativeBetaDtoObserver(
    paths,
    protocolPartition(previous?.protocolCases, NATIVE_BETA_DTO_PROTOCOL_ID, true),
    protocolPartition(current.protocolCases, NATIVE_BETA_DTO_PROTOCOL_ID, true),
    read,
  );
  const snapshot7 = newSnapshotProtocol7Cases(
    previous?.snapshotSourceCases,
    current.snapshotSourceCases,
    read,
    paths,
  );
  const projectLifetime = newNativeProjectLifetimeCases(
    previous?.projectLifetimeCases,
    current.projectLifetimeCases,
    read,
  );
  const allowed = [
    ...otherSources,
    currentObserver.sources,
    snapshot7.sources,
    projectLifetime.sources,
  ];
  const dtoRequired = paths.some(
    (path) => nativeBetaDtoProtocolSource(path) && allowed.every((sources) => !sources.has(path)),
  );
  return { currentObserver, snapshot7, projectLifetime, dtoRequired };
}

export function newSnapshotProtocol7Cases(
  previous: unknown,
  current: unknown,
  read: Read,
  paths: readonly string[],
): { ids: string[]; sources: Set<string> } {
  const result = { ids: [] as string[], sources: new Set<string>() };
  if (!paths.some((path) => production.includes(path)) || current === undefined) return result;
  assert.ok(previous === undefined || Array.isArray(previous));
  assert.ok(Array.isArray(current) && current.length === 1);
  if (previous !== undefined && previous.length !== 0) {
    assert.deepEqual(current, previous, "historical protocol7 registration changed");
    // Historical registration cannot authorize another source change.
    return result;
  }
  const row = current[0] as Registration;
  assert.equal(hash(JSON.stringify(row)), registrationSha256, "unreviewed protocol7 closure");
  assert.equal(row.id, SNAPSHOT_PROTOCOL7_ID);
  assert.equal(row.state, "active");
  assert.equal(row.adapter, "owned-native-snapshot-protocol7-v1");
  assert.deepEqual(row.targets, ["snapshot-source-text"]);
  assert.equal(row.qualificationCredit, false);
  assert.deepEqual(
    row.sources.map((source) => source.path),
    production,
  );
  for (const source of row.sources) {
    if (source.before === null) assert.equal(read("base", source.path), null);
    else pinned(read, "base", source.path, source.before);
    pinned(read, "head", source.path, source.after);
    result.sources.add(source.path);
  }
  for (const input of row.inputs) pinned(read, "head", input.path, input.sha256);
  for (const test of row.tests) {
    const bytes = pinned(read, "head", test.source, test.sha256);
    const name = test.selector.split("::").at(-1)!;
    assert.ok(bytes.toString("utf8").includes(`fn ${name}(`), "missing protocol7 consumer");
    assert.ok(read("head", `crates/${test.package}/Cargo.toml`), "missing test package");
    result.sources.add(test.source);
  }
  for (const law of row.unchanged) {
    const before = pinned(read, "base", law.path, law.sha256);
    assert.ok(before.equals(pinned(read, "head", law.path, law.sha256)));
  }
  for (const frozen of row.frozen) {
    const original = frozen.path.replace("tests/_fixtures/byte-custody/", "");
    const before = pinned(read, "base", original, frozen.sha256);
    assert.ok(before.equals(pinned(read, "head", frozen.path, frozen.sha256)));
  }
  const historical = (side: "base" | "head") => {
    const bytes = read(side, manifestPath);
    assert.ok(bytes, "both historical ABI manifests are required");
    const manifest = JSON.parse(bytes.toString("utf8"));
    const rows = manifest.protocolCases.filter(
      (entry: { id: string }) =>
        entry.id === "typechecker/protocol/native-beta-diagnostic-dto-10731",
    );
    assert.equal(rows.length, 1);
    return rows[0];
  };
  assert.deepEqual(historical("base"), historical("head"), "historical 10731 authority changed");
  result.ids.push(SNAPSHOT_PROTOCOL7_ID);
  return result;
}
