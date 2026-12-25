import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { gunzipSync } from "node:zlib";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  LOGICAL_WORKSPACE_PROTOCOL_ID,
  newLogicalWorkspaceProtocolCases,
} from "../../.x/support/compat/github/native-beta-logical-workspace-fixtures.ts";
import { analyzeLegacyFix } from "../../.x/support/compat/github/report-legacy-fix-fixtures.ts";
import { loadTypecheckerManifest } from "../differential/typechecker.ts";
import { summarizeDialectCoverage } from "../differential/harness.mjs";
import { readLogicalSourceActor } from "./support/logical-source-actor.ts";
import {
  newNativeDocumentIdentityCases,
  nativeDocumentIdentityActor,
} from "../../.x/support/compat/github/native-document-identity-fixtures.ts";
import { recordedSource } from "../../.x/support/compat/content-mapper/reviewed-source.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const manifestPath = "tests/_fixtures/differential/typechecker/manifest.json";
const fixtureRoot =
  "tests/_fixtures/differential/typechecker/logical-workspace-overlay-revision-11145/";
const authority = JSON.parse(
  fs.readFileSync(path.join(root, fixtureRoot, "source-authority.json"), "utf8"),
);
const productionActor = process.env.VIZE_LOGICAL_PROTOCOL_SOURCE_ROOT
  ? undefined
  : readLogicalSourceActor(root, authority.production);
const manifest = JSON.parse(fs.readFileSync(path.join(root, manifestPath), "utf8"));
const row = manifest.protocolCases.find(
  (value: { id: string }) => value.id === LOGICAL_WORKSPACE_PROTOCOL_ID,
);
const oldManifest = structuredClone(manifest);
oldManifest.protocolCases = oldManifest.protocolCases.filter(
  (value: { id: string }) => value.id !== LOGICAL_WORKSPACE_PROTOCOL_ID,
);
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const componentSource = "crates/vize_canon/src/lsp_client/editor_lsp/component_types.rs";
type Read = (side: "base" | "head", file: string) => Buffer | null;

// The old actor retains its exact component source. Authenticate the complete
// current transition before reconstructing that one historical source image.
function historicalComponent(readCurrent: Read): Buffer {
  const identity = manifest.nativeDocumentIdentityCases[0];
  const archive = readCurrent("head", identity.sourceArchive.path);
  assert.ok(archive, "missing identity before archive");
  const originals: Record<string, string> = JSON.parse(gunzipSync(archive).toString("utf8"));
  const prior = structuredClone(manifest);
  delete prior.nativeDocumentIdentityCases;
  const actor = nativeDocumentIdentityActor(readCurrent, manifest.nativeDocumentIdentityCases);
  const admitted = newNativeDocumentIdentityCases(
    undefined,
    manifest.nativeDocumentIdentityCases,
    (side, file) => {
      if (side === "base" && file === manifestPath) return Buffer.from(JSON.stringify(prior));
      if (side === "base" && Object.hasOwn(originals, file))
        return Buffer.from(originals[file]!, "base64");
      if (side === "head" && actor.has(file)) return actor.get(file)!;
      return readCurrent(side, file);
    },
  );
  assert.ok(admitted.sources.has(componentSource));
  const source = Buffer.from(originals[componentSource]!, "base64");
  const historical = authority.production.files.find(
    (entry: { path: string }) => entry.path === componentSource,
  );
  assert.equal(historical.changed, false);
  assert.equal(sha(source), historical.afterSha256);
  assert.equal(source.length, historical.afterBytes);
  return source;
}
const readCurrent: Read = (_, file) => {
  try {
    return fs.readFileSync(recordedSource(file));
  } catch {
    return null;
  }
};
const componentHistory = historicalComponent(readCurrent);

// An explicit integration checkout always supplies its own actual bytes.
function headSource(file: string, overrideRoot = process.env.VIZE_LOGICAL_PROTOCOL_SOURCE_ROOT) {
  if (overrideRoot === undefined && file === componentSource) return componentHistory;
  if (overrideRoot === undefined && productionActor?.has(file)) return productionActor.get(file)!;
  return fs.readFileSync(
    recordedSource(
      file,
      pathToFileURL(`${file.startsWith(fixtureRoot) ? root : (overrideRoot ?? root)}/`),
    ),
  );
}
function read(side: "base" | "head", file: string): Buffer | null {
  if (file === manifestPath)
    return Buffer.from(JSON.stringify(side === "base" ? oldManifest : manifest));
  try {
    if (side === "base")
      return execFileSync("git", ["show", `${authority.production.beforeRevision}:${file}`], {
        cwd: root,
        stdio: ["ignore", "pipe", "ignore"],
      });
    return headSource(file);
  } catch {
    return null;
  }
}

void test("historical component reconstruction requires immutable actor custody and preserves explicit readers", () => {
  assert.notDeepEqual(headSource(componentSource, root), componentHistory);
  const selectedRoot = process.env.VIZE_LOGICAL_PROTOCOL_SOURCE_ROOT ?? root;
  for (const file of [
    authority.consumer.observer.path,
    authority.consumer.helper.path,
    authority.production.files[5].path,
  ]) {
    assert.deepEqual(
      headSource(file),
      fs.readFileSync(recordedSource(file, pathToFileURL(`${selectedRoot}/`))),
    );
  }
  const identity = manifest.nativeDocumentIdentityCases[0];
  const actorSources = new Set(identity.sources.map((source: { path: string }) => source.path));
  assert.deepEqual(
    historicalComponent((side, file) =>
      side === "head" && actorSources.has(file) ? null : readCurrent(side, file),
    ),
    componentHistory,
  );
  for (const file of [
    identity.sourceArchive.path,
    "tests/_fixtures/differential/typechecker/native-document-identity-11586/after-source.json.gz",
    ...identity.inputs.map((input: { path: string }) => input.path),
  ]) {
    const message =
      file === identity.sourceArchive.path
        ? "missing identity before archive"
        : `missing head identity source: ${file}`;
    assert.throws(
      () =>
        historicalComponent((side, target) => (target === file ? null : readCurrent(side, target))),
      (error: unknown) => error instanceof assert.AssertionError && error.message.includes(message),
    );
  }
});

void test("explicit source roots supply different authored bytes while fixture inputs stay owned", () => {
  const selectedRoot = fs.mkdtempSync(path.join(tmpdir(), "vize-identity-reader-"));
  try {
    for (const file of [
      authority.consumer.observer.path,
      authority.consumer.helper.path,
      authority.production.files[5].path,
    ]) {
      const bytes = Buffer.from(`explicit reader: ${file}\n`);
      const destination = path.join(selectedRoot, file);
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.writeFileSync(destination, bytes);
      assert.notDeepEqual(bytes, readCurrent("head", file));
      assert.deepEqual(headSource(file, selectedRoot), bytes);
    }
    assert.deepEqual(
      headSource(authority.consumer.input.path, selectedRoot),
      readCurrent("head", authority.consumer.input.path),
    );
  } finally {
    fs.rmSync(selectedRoot, { recursive: true, force: true });
  }
});
type Overrides = Record<string, Buffer | null>;
function validate(rows: unknown = [row], previous: unknown = [], overrides: Overrides = {}) {
  return newLogicalWorkspaceProtocolCases(previous, rows, (side, file) =>
    Object.hasOwn(overrides, `${side}:${file}`) ? overrides[`${side}:${file}`]! : read(side, file),
  );
}

void test("logical compiled input retains exact bytes with either Git autocrlf checkout mode", () => {
  const input = authority.consumer.input;
  const original = execFileSync("git", ["cat-file", "blob", `HEAD:${input.path}`], { cwd: root });
  assert.equal(original.length, 1108);
  assert.equal(sha(original), input.sha256);
  for (const mode of ["false", "true"]) {
    const filtered = execFileSync(
      "git",
      ["-c", `core.autocrlf=${mode}`, "cat-file", "--filters", `HEAD:${input.path}`],
      { cwd: root },
    );
    assert.deepEqual(filtered, original);
  }
});

void test("logical registration consumes the actual pinned input and all eight source pairs without native admission", () => {
  const result = validate();
  assert.deepEqual(result.ids, [LOGICAL_WORKSPACE_PROTOCOL_ID]);
  assert.equal(result.sources.size, 10);
  assert.equal(authority.nativeAdmission, false);
  assert.equal(authority.consumer.receipt, "attached.observerInputDependencies");
  assert.deepEqual(
    authority.nativeRoles.map((value: { role: string; sdk: string }) => [value.role, value.sdk]),
    [
      ["before", "7.0.2"],
      ["before", "7.1.0-beta"],
      ["after", "7.0.2"],
      ["after", "7.1.0-beta"],
    ],
  );
  assert.equal(sha(read("head", authority.consumer.input.path)!), authority.consumer.input.sha256);
  assert.equal(authority.consumer.corePrefix.bytes, 12150);
});

void test("protocol registration leaves authored cases, dialect rates and historical protocol rows unchanged", () => {
  const loaded = loadTypecheckerManifest(path.join(root, manifestPath));
  assert(!loaded.cases.some((value) => value.id === LOGICAL_WORKSPACE_PROTOCOL_ID));
  assert.deepEqual(manifest.cases, oldManifest.cases);
  assert.deepEqual(
    summarizeDialectCoverage(manifest.cases),
    summarizeDialectCoverage(oldManifest.cases),
  );
  const original = JSON.parse(
    execFileSync("git", ["show", `ae58ff2f6a5eb8ce6c752169a255268ac87a4971:${manifestPath}`], {
      cwd: root,
      encoding: "utf8",
    }),
  );
  for (const historical of original.protocolCases) {
    assert.deepEqual(
      oldManifest.protocolCases.find((value: { id: string }) => value.id === historical.id),
      historical,
    );
  }
  const oldPairs =
    "tests/_fixtures/differential/typechecker/native-beta-diagnostic-dto-10731/source-pairs.json";
  assert.equal(
    sha(fs.readFileSync(path.join(root, oldPairs))),
    "512e95f921e6ec064f281ec00d777cab0df66964d69087384cbb8615c22e21b1",
  );
});

void test("closed protocol rows refuse duplicate, unknown, dropped and modified history", () => {
  assert.deepEqual(validate([], []).ids, []);
  assert.deepEqual(validate([row], [row]).ids, []);
  for (const rows of [
    [row, row],
    [{ ...row, id: "typechecker/protocol/unknown" }],
    [{ ...row, nativeAdmission: true }],
    [{ ...row, targets: ["batch"] }],
    [{ ...row, tests: [] }],
  ])
    assert.throws(() => validate(rows));
  assert.throws(() => validate([], [row]));
  assert.throws(() => validate([{ ...row, state: "draft" }], [row]));
  for (const field of ["path", "sha256"]) {
    const changed = structuredClone(row);
    changed.inputs[0][field] = "forged";
    assert.throws(() => validate([changed]));
  }
});

void test("whole authored input, source authority, production preimages and compiled consumers reject mutation", () => {
  for (const file of [
    authority.consumer.input.path,
    fixtureRoot + "source-authority.json",
    authority.consumer.observer.path,
    authority.consumer.helper.path,
  ]) {
    assert.throws(() => validate([row], [], { [`head:${file}`]: null }));
    assert.throws(() =>
      validate([row], [], {
        [`head:${file}`]: Buffer.concat([read("head", file)!, Buffer.from(" ")]),
      }),
    );
  }
  for (const entry of authority.production.files)
    for (const side of ["base", "head"] as const) {
      assert.throws(() => validate([row], [], { [`${side}:${entry.path}`]: null }));
      assert.throws(() =>
        validate([row], [], {
          [`${side}:${entry.path}`]: Buffer.concat([read(side, entry.path)!, Buffer.from(" ")]),
        }),
      );
    }
  const forged = structuredClone(authority);
  forged.nativeAdmission = true;
  const bytes = Buffer.from(JSON.stringify(forged));
  const changed = structuredClone(row);
  changed.inputs[1].sha256 = sha(bytes);
  assert.throws(() =>
    validate([changed], [], { [`head:${fixtureRoot}source-authority.json`]: bytes }),
  );
});

void test("all four genuine workflow roles and the actual Rust selector remain mandatory", () => {
  const workflow = ".github/workflows/05-native-diagnostic-dto.yml";
  const source = read("head", workflow)!.toString("utf8");
  const program =
    ".x/ci/workflows/05-native-diagnostic-dto/scripts/exercise-same-source-and-sdk-error-repair-hover-refs-and-foreign-file-co.sh";
  for (const [file, marker] of [
    [workflow, "role: [before, after]"],
    [workflow, "version: 7.1.0-beta"],
    [workflow, "version: 7.0.2"],
    [workflow, "13fa41356d075047a229f580014b637d3bbeb57f"],
    [program, row.tests[0].selector],
  ]) {
    const text = file === workflow ? source : read("head", file)!.toString("utf8");
    assert.ok(text.includes(marker), marker);
    assert.throws(() =>
      validate([row], [], { ["head:" + file]: Buffer.from(text.replaceAll(marker, "removed")) }),
    );
  }
});

void test("planner routes only this closed logical case and refuses unknown protocols and unrelated source", () => {
  const paths = [authority.production.files[5].path, authority.consumer.helper.path];
  const report = analyzeLegacyFix({
    title: "fix(lsp): preserve logical workspace revisions",
    paths,
    readFile: read,
  });
  assert.deepEqual(report.products, [
    {
      product: "typechecker",
      state: "new-inputs-registered",
      cases: [LOGICAL_WORKSPACE_PROTOCOL_ID],
    },
  ]);
  const unrelated = analyzeLegacyFix({
    title: "fix(lsp): preserve logical workspace revisions",
    paths: [...paths, "crates/vize_canon/src/type_checker.rs"],
    readFile: read,
  });
  assert.equal(unrelated.products[0]!.state, "new-input-missing");
  const noLogical = analyzeLegacyFix({
    title: "fix(lsp): preserve logical workspace revisions",
    paths,
    readFile: (side, file) =>
      file === manifestPath && side === "head"
        ? Buffer.from(JSON.stringify(oldManifest))
        : read(side, file),
  });
  assert.equal(noLogical.products[0]!.state, "new-input-missing");
  const unknown = structuredClone(manifest);
  unknown.protocolCases.push({ id: "typechecker/protocol/unknown", state: "active" });
  const refused = analyzeLegacyFix({
    title: "fix(lsp): preserve logical workspace revisions",
    paths,
    readFile: (side, file) =>
      file === manifestPath && side === "head"
        ? Buffer.from(JSON.stringify(unknown))
        : read(side, file),
  });
  assert.equal(refused.products[0]!.state, "invalid-manifest-or-input");
});
