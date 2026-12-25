import { recordedSource } from "../../.x/support/compat/content-mapper/reviewed-source.ts";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { sha256 } from "../differential/sha256.ts";
import {
  qualifyBuildReceiptExtension,
  qualifyCurrentBuildReceiptExtension,
  receiptCurrentCallerDigests,
  receiptCurrentCallerAppendix,
  receiptCurrentWitness,
  receiptAssertionDigests,
  receiptCallerPaths,
  receiptCompanionAppendix,
  receiptQualificationPaths,
  receiptWitnessDigests,
  type ReceiptExtensionReader,
  type ReceiptExtensionSide,
} from "../performance/support/warm-type-backed-build-receipt-extension.ts";
interface PublishedBody {
  mode: string;
  gitBlobSha1: string;
  bytes: number;
  sha256: string;
  base64: string;
}
interface PublishedEnvelope {
  schema: string;
  version: number;
  before: string;
  reviewed: string;
  files: { file: string; before: PublishedBody | null; after: PublishedBody | null }[];
}
interface Provenance {
  completeCallers: number;
  completeCommandAssertions: number;
  completePaths: number;
  sourceBodyBytes: number;
  nullBodies: number;
  envelope: {
    path: string;
    bytes: number;
    sha256: string;
    uncompressedBytes: number;
    uncompressedSha256: string;
  };
}
const root = fileURLToPath(new URL("../../", import.meta.url));
const witnessRoot = "tests/_fixtures/tooling/source-build-receipt-extension";
for (const [file, expected] of Object.entries(receiptWitnessDigests))
  assert.equal(sha256(fs.readFileSync(path.join(root, file))), expected, file);
// These complete actual published envelopes are checksum-bound before parsing.
const provenance: Provenance = JSON.parse(
  fs.readFileSync(path.join(root, witnessRoot, "provenance.json"), "utf8"),
);
const compressed = fs.readFileSync(path.join(root, witnessRoot, provenance.envelope.path));
assert.equal(compressed.length, provenance.envelope.bytes);
assert.equal(sha256(compressed), provenance.envelope.sha256);
const uncompressed = gunzipSync(compressed);
assert.equal(uncompressed.length, provenance.envelope.uncompressedBytes);
assert.equal(sha256(uncompressed), provenance.envelope.uncompressedSha256);
const evidence: PublishedEnvelope = JSON.parse(uncompressed.toString("utf8"));
const published = new Map<string, { before: Buffer | null; after: Buffer | null }>();
let sourceBytes = 0;
let nullBodies = 0;
for (const entry of evidence.files) {
  assert.ok(!published.has(entry.file), "every actual published path must remain unique");
  const decode = (body: PublishedBody | null) => {
    if (body === null) {
      nullBodies++;
      return null;
    }
    assert.match(body.mode, /^100(?:644|755)$/u);
    const bytes = Buffer.from(body.base64, "base64");
    assert.equal(bytes.toString("base64"), body.base64);
    assert.equal(bytes.length, body.bytes);
    assert.equal(sha256(bytes), body.sha256);
    assert.equal(
      createHash("sha1")
        .update(Buffer.from(`blob ${bytes.length}\0`))
        .update(bytes)
        .digest("hex"),
      body.gitBlobSha1,
      "complete bytes must retain the actual Git blob identity",
    );
    sourceBytes += bytes.length;
    return bytes;
  };
  published.set(entry.file, { before: decode(entry.before), after: decode(entry.after) });
}
assert.equal(evidence.schema, "vize.source-build-receipt-extension.published-bodies");
assert.equal(evidence.version, 1);
assert.equal(evidence.before, "b6d2e15e046f7f51e9cf0f78e19e8f726e99a086");
assert.equal(evidence.reviewed, "78940693d715f3b2961a02e373f13dcefa06d38c");
assert.equal(published.size, 83);
assert.equal(published.size, provenance.completePaths);
assert.equal(sourceBytes, provenance.sourceBodyBytes);
assert.equal(nullBodies, provenance.nullBodies);
assert.equal(provenance.completeCallers, 73);
assert.equal(provenance.completeCommandAssertions, 3);
const project = "tsconfig.source-build-receipt.json";
const companion = "docs/davinci/decisions/2026-10-08-native-typescript-build-receipts.md";
const canonical = "docs/davinci/decisions/2026-09-27-level-restructure.md";
const alreadyQualified = new Set([canonical]);
const scoped = JSON.parse(published.get(project)!.after!.toString("utf8")) as {
  files: string[];
};
assert.deepEqual(scoped, {
  extends: "./tsconfig.node.json",
  compilerOptions: { composite: false, incremental: false },
  include: [],
  files: ["tests/differential/build-receipt.ts", "tests/differential/sha256.ts"],
});
// The scoped project was folded into the glob-based tests/ project (#8840).
const testsProject = JSON.parse(
  fs.readFileSync(path.join(root, "tests/tsconfig.json"), "utf8"),
) as {
  include: string[];
  exclude: string[];
};
assert.ok(testsProject.include.includes("**/*.ts"));
for (const file of [...scoped.files, ...receiptQualificationPaths])
  assert.ok(!testsProject.exclude.includes(file.slice("tests/".length)), file);
// The last body of the scoped project before it was folded.
const foldedProject = `${JSON.stringify({ ...scoped, files: [...scoped.files, ...receiptQualificationPaths] }, null, 2)}\n`;
const changed = [
  ...published.keys(),
  ...receiptQualificationPaths,
  ...Object.keys(receiptWitnessDigests),
  canonical,
];
const read: ReceiptExtensionReader = (side, file) => {
  if (side === "after") {
    if (file === companion)
      return published.get(companion)!.after!.toString("utf8") + receiptCompanionAppendix;
    if (file === project) return foldedProject;
    if (file === companion || receiptQualificationPaths.some((p) => p === file))
      return fs.readFileSync(path.join(root, file));
    if (Object.hasOwn(receiptWitnessDigests, file)) return fs.readFileSync(path.join(root, file));
    if (Object.hasOwn(receiptAssertionDigests, file))
      return published
        .get(file)!
        .after!.toString("utf8")
        .replaceAll("build-receipt\\.mjs", "build-receipt\\.ts");
  }
  return published.get(file)?.[side] ?? null;
};
const qualify = (reader: ReceiptExtensionReader = read, files: readonly string[] = changed) =>
  qualifyBuildReceiptExtension(files, alreadyQualified, reader);
function altered(
  side: ReceiptExtensionSide,
  file: string,
  mutate: (value: Buffer | string | null) => Buffer | string | null,
): ReceiptExtensionReader {
  return (candidate, name) =>
    candidate === side && name === file ? mutate(read(candidate, name)) : read(candidate, name);
}
const append = (value: Buffer | string | null) =>
  Buffer.from(String(value) + "\n// foreign bytes\n");
test("complete actual published source envelopes qualify only the finite reviewed closure", () => {
  const result = qualify();
  assert.ok(result);
  assert.equal(result.completeCallers, 73);
  assert.equal(result.originalSource, evidence.before);
  assert.equal(result.reviewedSource, evidence.reviewed);
  assert.equal(result.qualifiedFinitePaths.length, 87);
  assert.ok(
    !result.qualifiedFinitePaths.includes(canonical),
    "the original classifier owns canonical",
  );
  assert.ok(
    qualify((side, file) => {
      const value = read(side, file);
      return Buffer.isBuffer(value) && !file.endsWith(".gz") ? value.toString("utf8") : value;
    }),
  );
});
test("omitted, extra and duplicate callers never receive partial qualification", () => {
  for (const file of receiptCallerPaths)
    assert.equal(
      qualify(
        read,
        changed.filter((name) => name !== file),
      ),
      null,
      file,
    );
  for (const file of [
    "tests/tooling/unreviewed.test.ts",
    "tests/_fixtures/differential/lsp/warm-type-backed-requests/inputs.json",
  ])
    assert.equal(qualify(read, [...changed, file]), null, file);
  assert.equal(qualify(read, [...changed, changed[0]]), null);
  assert.equal(qualify(read, [canonical]), null);
});
test("the existing workflow path needs its original classifier qualification", () => {
  const workflow = "tests/performance/support/warm-type-backed-workflow.ts";
  assert.equal(qualify(read, [...changed, workflow]), null);
  const oldQualified = new Set([...alreadyQualified, workflow]);
  assert.ok(qualifyBuildReceiptExtension([...changed, workflow], oldQualified, read));
  assert.equal(
    qualifyBuildReceiptExtension([...changed, "tests/tooling/unreviewed.ts"], oldQualified, read),
    null,
  );
});
test("every caller keeps all non-token bytes on both sides", () => {
  for (const file of receiptCallerPaths)
    for (const side of ["before", "after"] as const) {
      assert.equal(qualify(altered(side, file, append)), null, `${side}:${file}`);
      assert.equal(qualify(altered(side, file, () => null)), null, `${side}:${file}:absent`);
    }
  assert.equal(qualify(altered("after", receiptCallerPaths[0], () => Buffer.from([0xff]))), null);
});
test("provider, primitive and true move absence must match whole authenticated source", () => {
  for (const [side, file] of [
    ["before", "tests/differential/build-receipt.mjs"],
    ["after", "tests/differential/build-receipt.ts"],
    ["after", "tests/differential/sha256.ts"],
  ] as const)
    assert.equal(qualify(altered(side, file, append)), null, file);
  assert.equal(
    qualify(altered("after", "tests/differential/build-receipt.mjs", () => Buffer.from([0xff]))),
    null,
  );
  assert.equal(
    qualify(
      altered("after", "tests/differential/build-receipt.ts", (value) =>
        String(value).replace("cargo build --profile ci -p vize", "cargo build --release"),
      ),
    ),
    null,
  );
});
test("harness extraction and every original check command remain whole", () => {
  for (const file of ["tests/differential/harness.mjs", "tools/config/vite-plus/tasks/check.ts"])
    for (const side of ["before", "after"] as const)
      assert.equal(qualify(altered(side, file, append)), null, `${side}:${file}`);
  assert.equal(
    qualify(
      altered("after", "tools/config/vite-plus/tasks/check.ts", (value) =>
        String(value).replace("tsconfig.source-build-receipt.json", "tsconfig.node.json"),
      ),
    ),
    null,
  );
});
test("three command assertions permit only their literal escaped token correction", () => {
  for (const file of Object.keys(receiptAssertionDigests)) {
    assert.ok(published.get(file)!.before!.equals(published.get(file)!.after!));
    assert.equal(qualify(altered("after", file, append)), null, file);
    assert.equal(
      qualify(
        read,
        changed.filter((name) => name !== file),
      ),
      null,
      file,
    );
    assert.equal(qualify(altered("after", file, () => published.get(file)!.after)), null, file);
  }
});
test("strict four-root project rejects recipe, foundation and scope drift", () => {
  for (const [from, to] of [
    ['"composite": false', '"composite": true'],
    ["./tsconfig.node.json", "./tsconfig.loose.json"],
    ["tests/differential/build-receipt.ts", "tests/differential/unreviewed.ts"],
    ["tests/tooling/source-build-receipt-extension.test.ts", "tests/tooling/unknown.test.ts"],
  ])
    assert.equal(
      qualify(altered("after", project, (value) => String(value).replace(from, to))),
      null,
    );
  assert.equal(qualify(altered("after", project, () => "{")), null);
});
test("new scope and whole historical witnesses are finite and complete", () => {
  for (const file of [...receiptQualificationPaths, ...Object.keys(receiptWitnessDigests)]) {
    assert.equal(
      qualify(
        read,
        changed.filter((name) => name !== file),
      ),
      null,
      file,
    );
    assert.equal(qualify(altered("before", file, () => Buffer.from([0xff]))), null, file);
    assert.equal(qualify(altered("after", file, () => null)), null, file);
  }
  for (const file of Object.keys(receiptWitnessDigests))
    assert.equal(qualify(altered("after", file, append)), null, file);
  assert.equal(qualify(altered("after", companion, append)), null);
  assert.ok(qualify(altered("after", companion, () => published.get(companion)!.after)));
  assert.ok(
    qualify(
      altered(
        "after",
        companion,
        () => published.get(companion)!.after!.toString("utf8") + receiptCompanionAppendix,
      ),
    ),
  );
});
test("formatter caller custody separates historical provider qualification from finite config migration", () => {
  const raw = fs.readFileSync(path.join(root, receiptCurrentWitness.file));
  assert.equal(sha256(raw), receiptCurrentWitness.sha256);
  const current: { sourceRevision: string; files: { file: string; before: PublishedBody }[] } =
    JSON.parse(raw.toString("utf8"));
  assert.equal(current.sourceRevision, "40a23f0e7911f37345cd3394de10b7074c2cec17");
  const bodies = new Map(
    current.files.map(({ file, before }) => {
      const bytes = Buffer.from(before.base64, "base64");
      assert.equal(bytes.length, before.bytes);
      assert.equal(bytes.toString("base64"), before.base64);
      assert.equal(sha256(bytes), before.sha256);
      assert.equal(before.mode, "100644");
      const blob = createHash("sha1").update(Buffer.from(`blob ${bytes.length}\0`));
      assert.equal(blob.update(bytes).digest("hex"), before.gitBlobSha1);
      return [file, bytes] as const;
    }),
  );
  assert.deepEqual([...bodies.keys()], Object.keys(receiptCurrentCallerDigests));
  const typedBodies = new Map(
    [...bodies].map(([file, bytes]) => [
      file,
      bytes.toString("utf8").replaceAll("build-receipt.mjs", "build-receipt.ts"),
    ]),
  );
  // Canonical config carriers are a separate migration from the historical
  // provider move. Bind every other current caller byte to the frozen witness.
  const carrierEdits = {
    "tests/tooling/formatter-sole-child-width-semantics.test.mjs": [
      ['"vize.config.json"', '"vite.config.mjs"', 1],
      [
        "Buffer.from(`${JSON.stringify({ formatter: fixture.options })}\\n`)",
        "Buffer.from(vueConfigFixtureSource({ formatter: fixture.options }))",
        1,
      ],
    ],
    "tests/tooling/formatter-sole-child-vue-history.test.mjs": [
      ['"vize.config.json"', '"vite.config.mjs"', 2],
      [
        "Buffer.from(fixture.config.content)",
        "Buffer.from(vueConfigFixtureSource(fixture.config.content))",
        1,
      ],
    ],
  } as const;
  for (const [file, edits] of Object.entries(carrierEdits)) {
    let expected = typedBodies.get(file)!;
    for (const [from, to, count] of edits) {
      assert.equal(expected.split(from).length - 1, count, `${file}: finite carrier anchor`);
      expected = expected.replaceAll(from, to);
    }
    expected =
      'import { vueConfigFixtureSource } from "./support/vue-config-fixture.ts";\n' + expected;
    assert.equal(
      fs.readFileSync(path.join(root, file), "utf8"),
      expected,
      `${file}: complete source, native input/output oracles and command counts stay unchanged`,
    );
  }
  const paths = [...bodies.keys(), receiptCurrentWitness.file];
  const files = [...changed, ...paths];
  const currentRead: ReceiptExtensionReader = (side, file) => {
    if (file === receiptCurrentWitness.file) return side === "before" ? null : raw;
    if (side === "after" && file === companion) return fs.readFileSync(recordedSource(companion));
    const bytes = bodies.get(file);
    if (!bytes) return read(side, file);
    return side === "before" ? bytes : typedBodies.get(file)!;
  };
  const prior = String(read("after", companion));
  assert.equal(String(currentRead("after", companion)), prior + receiptCurrentCallerAppendix);
  const qualifyCurrent = (reader = currentRead, names: readonly string[] = files) =>
    qualifyCurrentBuildReceiptExtension(names, alreadyQualified, reader);
  const result = qualifyCurrent();
  assert.ok(result);
  assert.equal(result.completeCallers, 73);
  assert.equal(result.additionalCurrentCallers, 2);
  assert.equal(result.qualifiedFinitePaths.length, 87 + 3);
  assert.equal(
    qualifyCurrent((side, file) =>
      side === "after" && bodies.has(file)
        ? fs.readFileSync(path.join(root, file))
        : currentRead(side, file),
    ),
    null,
    "config migration must not gain the historical provider-only qualification",
  );
  for (const file of paths) {
    const omitted = files.filter((name) => name !== file);
    assert.equal(qualifyCurrent(currentRead, omitted), null, file);
    for (const side of ["before", "after"] as const) {
      const amended: ReceiptExtensionReader = (s, f) =>
        s === side && f === file ? append(currentRead(s, f)) : currentRead(s, f);
      assert.equal(qualifyCurrent(amended), null, `${side}:${file}`);
    }
  }
  assert.equal(qualifyCurrent(currentRead, paths), null);
  const unreviewed = "tests/tooling/formatter-unreviewed.test.mjs";
  assert.equal(qualifyCurrent(currentRead, [...files, unreviewed]), null);
});
