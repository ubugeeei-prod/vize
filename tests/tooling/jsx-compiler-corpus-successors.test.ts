import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import {
  authenticateCorpusPair,
  authenticateCorpusManifest,
  captureCorpusReference,
  corpusRuntimeRoot,
  corpusSuccessorCases,
  linkCorpusModule,
  observeCorpusModule,
  readCorpusPair,
  sha256,
} from "./support/jsx-compiler-corpus-successors.ts";

const fixtureRoot = new URL("../_fixtures/differential/compiler/", import.meta.url);
const read = (path: string) => fs.readFileSync(new URL(path, fixtureRoot));
const frozen = JSON.parse(
  fs.readFileSync(new URL("babel-runtime-reference.json", corpusRuntimeRoot), "utf8"),
) as Awaited<ReturnType<typeof captureCorpusReference>>;
const review = JSON.parse(fs.readFileSync(new URL("review.json", corpusRuntimeRoot), "utf8")) as {
  manifestSha256: string;
  referenceSha256: string;
  napiPacketsSha256: string;
  cases: { id: string; sourceSha256: string; originalSha256: string; successorSha256: string }[];
};

test("both original corpus sources and four-target golden packets remain immutable", () => {
  assert.equal(
    authenticateCorpusManifest(read("manifest.json")).originalSha256,
    review.manifestSha256,
  );
  assert.deepEqual(
    review.cases,
    corpusSuccessorCases.map(({ id, sourceSha256, originalSha256, successorSha256 }) => ({
      id,
      sourceSha256,
      originalSha256,
      successorSha256,
    })),
  );
  for (const row of corpusSuccessorCases) readCorpusPair(row);
  assert.equal(
    sha256(fs.readFileSync(new URL("babel-runtime-reference.json", corpusRuntimeRoot))),
    review.referenceSha256,
  );
  assert.equal(
    sha256(fs.readFileSync(new URL("napi-packets.json", corpusRuntimeRoot))),
    review.napiPacketsSha256,
  );
});

test("complete hosted Rust and normal NAPI packets agree on each exact original source", () => {
  const packets = JSON.parse(
    fs.readFileSync(new URL("napi-packets.json", corpusRuntimeRoot), "utf8"),
  ) as {
    id: string;
    source: string;
    raw: Omit<ReturnType<typeof readCorpusPair>["successor"][number], "target">;
    actual: ReturnType<typeof readCorpusPair>["successor"][number];
  }[];
  assert.equal(packets.length, 8);
  for (const row of corpusSuccessorCases) {
    const pair = readCorpusPair(row);
    const cases = packets.filter((packet) => packet.id === row.id);
    assert.deepEqual(
      cases.map((packet) => packet.actual),
      pair.successor,
    );
    for (const packet of cases) {
      assert.equal(packet.source, pair.source);
      assert.deepEqual({ target: packet.actual.target, ...packet.raw }, packet.actual);
    }
  }
});

test("pinned Babel replays the exact original sources with actual enabled-development warnings", async () => {
  assert.deepEqual(await captureCorpusReference(), frozen);
});

test("each exact VDOM successor matches full Babel traces on initial mount, updates and unmount", async () => {
  assert.deepEqual(
    frozen.cases.map((row) => row.id),
    corpusSuccessorCases.map((row) => row.id),
  );
  for (const [index, row] of corpusSuccessorCases.entries()) {
    const pair = readCorpusPair(row);
    assert.equal(pair.source, frozen.cases[index]!.source);
    const actual = await observeCorpusModule(row, pair.successor[0]!.code);
    for (const mode of ["production", "development"] as const) assert.equal(actual[mode].length, 5);
    assert.deepEqual(actual, frozen.cases[index]!.reference, row.id);
  }
});

test("original packets are active negative controls for raw JSX and fragment identity", async () => {
  assert.throws(() => linkCorpusModule(readCorpusPair(corpusSuccessorCases[0]).original[0]!.code), {
    name: "SyntaxError",
  });
  const embedded = corpusSuccessorCases[1];
  const old = await observeCorpusModule(embedded, readCorpusPair(embedded).original[0]!.code);
  const reference = frozen.cases[1]!.reference;
  assert.notDeepEqual(old.production[0], reference.production[0]);
  assert.notDeepEqual(old.development[0], reference.development[0]);
});

test("unreviewed source, original bytes and every successor facet fail authentication", () => {
  const manifest = read("manifest.json").toString("utf8");
  for (const [before, after] of [
    ["compiler/jsx/map-callback-list-body-12477", "compiler/jsx/unreviewed-case"],
    ["compiler/sfc/comment-props-interface-14323", "compiler/sfc/unreviewed-case"],
  ] as const) {
    assert.equal(manifest.split(before).length, 2);
    assert.throws(() => authenticateCorpusManifest(Buffer.from(manifest.replace(before, after))));
  }
  assert.throws(() => authenticateCorpusManifest(Buffer.from(manifest + "\n")));
  assert.throws(() =>
    authenticateCorpusManifest(
      fs.readFileSync(new URL("manifest.d844.original.json", corpusRuntimeRoot)),
    ),
  );
  for (const row of corpusSuccessorCases) {
    const source = read(`${row.root}/App.jsx.txt`);
    const original = read(`${row.root}/modules.expected.json`);
    const successor = read(`${row.root}/modules.render-expressions-v1.expected.json`);
    assert.throws(() =>
      authenticateCorpusPair(row, Buffer.concat([source, Buffer.from("\n")]), original, successor),
    );
    assert.throws(() =>
      authenticateCorpusPair(row, source, Buffer.concat([original, Buffer.from("\n")]), successor),
    );
    assert.throws(() =>
      authenticateCorpusPair(row, source, original, Buffer.concat([successor, Buffer.from("\n")])),
    );
    for (const field of ["target", "code", "errors", "warnings", "scopedStyles"] as const) {
      const changed = JSON.parse(successor.toString("utf8"));
      changed[0][field] = "unreviewed";
      assert.throws(() =>
        authenticateCorpusPair(row, source, original, Buffer.from(JSON.stringify(changed))),
      );
      delete changed[0][field];
      assert.throws(() =>
        authenticateCorpusPair(row, source, original, Buffer.from(JSON.stringify(changed))),
      );
    }
    const extra = JSON.parse(successor.toString("utf8"));
    extra[0].unknownFacet = true;
    assert.throws(() =>
      authenticateCorpusPair(row, source, original, Buffer.from(JSON.stringify(extra))),
    );
  }
});

test("the exact reviewed selector extension recovers every original runner byte", () => {
  const path = "crates/vize_atelier_jsx/tests/compiler_corpus.rs";
  const root = new URL("../../", import.meta.url);
  const before = fs.readFileSync(new URL(`tests/_fixtures/byte-custody/${path}`, root));
  assert.equal(sha256(before), "9d190bea580cf295b6281b9f8c8dea2b27d892846279352037c3a891a90ec37e");
  const current = fs.readFileSync(new URL(path, root), "utf8");
  const marker =
    "/// Exactly two independently authenticated successors; originals remain pinned.\n";
  const start = current.indexOf(marker);
  assert.notEqual(start, -1);
  assert.equal(current.indexOf(marker, start + marker.length), -1);
  const end = current.indexOf("#[test]\n", start);
  assert.notEqual(end, -1);
  assert.equal(
    sha256(current.slice(start, end)),
    "919cd3ee45ac95006db4dd1bf137cc7fa39dd0919f47837bbd5e7a4cffa6e5d1",
  );
  const selected = "        if authenticated_reference(&root, case) != observed {\n";
  const original =
    '        let reference = &case["reference"];\n        if pinned(&root, text(reference, "path"), reference) != observed {\n';
  const removed = current.slice(0, start) + current.slice(end);
  assert.equal(removed.split(selected).length, 2);
  assert.deepEqual(Buffer.from(removed.replace(selected, original)), before);
});
