import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { join } from "node:path";
import type {
  CorpusNode,
  CorpusNodes,
  CorpusChildren,
  NativeObservation,
  VueFile,
  KernelPrefixWitness,
  MetadataEntry,
} from "../../../tools/support/compat/github/canonical-corpus-types.ts";

type FixtureNode = CorpusNode & {
  physicalMode: number;
  children: string[];
  bytes?: number;
  sha256?: string;
  sourceBase64?: string;
};
type FixtureFile = FixtureNode &
  Required<Pick<FixtureNode, "id" | "bytes" | "sha256" | "sourceBase64">>;
type OwningSource = {
  path: string;
  sha256: string;
  blob: string;
  committedBlob: string;
  matchesCommitted: boolean;
  sourceBase64: string;
};
type CapturedFixture = {
  root: string;
  source: { revision: string; directOwningSources: OwningSource[] };
  authoredFixtureCensus: FixtureNode[];
  observedPrefixWitnesses: Array<KernelPrefixWitness & { precedingMetadata: MetadataEntry }>;
};

const directory = new URL("../fixtures/canonical-corpus-vue-stat-refusal/", import.meta.url);
const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const gitBlob = (bytes: Uint8Array) =>
  createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");

export function counterexample() {
  const recordBytes = fs.readFileSync(new URL("record.json", directory));
  assert.equal(
    digest(recordBytes),
    "dde28d69e2e8216250f824f320f26bb5c02c67e177c17b7fdc13fa837f1da9d0",
  );
  const record = JSON.parse(recordBytes.toString("utf8"));
  const rawBytes = fs.readFileSync(new URL("raw.json.txt", directory));
  const fixtureBytes = fs.readFileSync(new URL("fixture.json.txt", directory));
  assert.equal(digest(rawBytes), record.rawSha256);
  assert.equal(digest(fixtureBytes), record.fixtureSha256);
  const raw: NativeObservation = JSON.parse(rawBytes.toString("utf8"));
  const captured: CapturedFixture = JSON.parse(fixtureBytes.toString("utf8"));
  assert.equal(captured.source.revision, record.source);
  const nodes: CorpusNodes = new Map();
  const children: CorpusChildren = new Map();
  for (const row of captured.authoredFixtureCensus) {
    const { path, mode, id, target, repository, revision } = row;
    const node: CorpusNode = { path, mode };
    for (const [key, value] of Object.entries({ id, target, repository, revision }))
      if (value !== undefined) Object.assign(node, { [key]: value });
    nodes.set(path, node);
    if (mode === "40000") children.set(path, new Set(row.children));
    if (row.sourceBase64 !== undefined) {
      const bytes = Buffer.from(row.sourceBase64, "base64");
      assert.equal(bytes.toString("base64"), row.sourceBase64);
      assert.equal(bytes.length, row.bytes);
      assert.equal(digest(bytes), row.sha256);
      assert.equal(gitBlob(bytes), id);
    }
  }
  const sources = captured.authoredFixtureCensus
    .filter(
      (row): row is FixtureFile =>
        row.path.startsWith("jellyfin-vue/src/") &&
        row.mode === "100644" &&
        typeof row.id === "string" &&
        typeof row.bytes === "number" &&
        typeof row.sha256 === "string" &&
        typeof row.sourceBase64 === "string",
    )
    .sort((left: CorpusNode, right: CorpusNode) =>
      Buffer.compare(Buffer.from(left.path), Buffer.from(right.path)),
    );
  const expectedFiles = (firstRejected: number): VueFile[] => {
    const files: VueFile[] = [];
    const source = (path: string) => {
      for (const row of sources)
        files.push([`${path}/${row.path.split("/").at(-1)}`, row.sha256, row.bytes, row.id]);
    };
    const visit = (path: string, depth: number) => {
      for (const [name, follows] of [
        ["a-chain", 2],
        ["b-chain", 1],
        ["copy", 1],
      ] as const)
        if (depth + follows < firstRejected) source(`${path}/${name}`);
      if (depth + 1 < firstRejected) visit(`${path}/packaging/deb/root`, depth + 1);
      source(`${path}/src`);
    };
    visit("jellyfin-vue", 0);
    return files;
  };
  return { record, raw, captured, nodes, children, sources, expectedFiles };
}

// Materialize the same authored graph. Its fresh syscall observations belong
// to this replay, never to the immutable Linux observation above.
export function fixture(root: string) {
  const retained = counterexample();
  for (const row of retained.captured.authoredFixtureCensus) {
    if (!row.path) continue;
    const path = join(root, row.path);
    if (row.mode === "40000") fs.mkdirSync(path, { recursive: true });
    else if (row.mode === "120000") {
      assert(row.target);
      fs.symlinkSync(row.target, path);
    } else {
      assert(row.sourceBase64);
      fs.writeFileSync(path, Buffer.from(row.sourceBase64, "base64"));
    }
  }
  return retained;
}
