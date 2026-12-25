/** Authenticate the one volatile Vue optimizer import without changing authored strings. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { hash } from "./native-target-host-common.ts";

export interface ImportSpan {
  start: number;
  end: number;
  value: string;
}
export interface AstNode {
  type: string;
  start?: number;
  end?: number;
  value?: unknown;
  source?: AstNode | null;
  body?: AstNode[];
  [key: string]: unknown;
}
export type Parser = (code: string) => AstNode;
export interface BlobProof {
  blob: string;
  bytes: number;
  sha256: string;
}
export interface OptimizerProof {
  root: string;
  url: string;
  nonce: string;
  metadata: BlobProof;
  binding: BlobProof;
  files: { file: string; url: string; disk: BlobProof; served: BlobProof }[];
  spans: Record<string, ImportSpan[][]>;
  wallMs: number;
  processCpuMs: number;
}
export interface DevIdentity {
  snapshots: Record<string, Record<string, string[]>>;
  optimizer: Record<string, OptimizerProof>;
}
const vueUrl = /^\/node_modules\/\.vite\/deps\/vue\.js\?v=([a-f0-9]{8})$/u;

/** Positions come from the installed Rolldown parser, never a search over authored text. */
export function vueImports(code: string, parse: Parser, client: boolean): ImportSpan[] {
  const program = parse(code);
  assert.equal(program.type, "Program");
  assert(Array.isArray(program.body));
  const spans: ImportSpan[] = [];
  for (const node of program.body) {
    if (node.type !== "ImportDeclaration") continue;
    const literal = node.source;
    assert(literal && typeof literal.value === "string");
    if (!literal.value.includes("/node_modules/.vite/")) continue;
    assert(vueUrl.test(literal.value), "only the exact owned Vue optimizer import is supported");
    const { start, end, value } = literal;
    assert(typeof start === "number" && typeof end === "number");
    const raw = code.slice(start, end);
    assert(raw === JSON.stringify(value) || raw === `'${value}'`, "unescaped AST source span");
    spans.push({ start, end, value });
  }
  assert.equal(
    spans.length,
    client ? 1 : 0,
    "exactly one client Vue import and no SSR optimizer import",
  );
  return spans;
}

export function retainBlob(directory: string, bytes: Buffer): BlobProof {
  const sha256 = hash(bytes),
    blob = `optimizer-blobs/${sha256}`;
  const file = path.join(directory, blob);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (fs.existsSync(file)) assert(fs.readFileSync(file).equals(bytes));
  else fs.writeFileSync(file, bytes);
  return { blob, bytes: bytes.length, sha256 };
}
function readBlob(directory: string, proof: BlobProof): Buffer {
  assert.equal(proof.blob, `optimizer-blobs/${proof.sha256}`);
  assert.match(proof.sha256, /^[a-f0-9]{64}$/u);
  const bytes = fs.readFileSync(path.join(directory, proof.blob));
  assert.equal(bytes.length, proof.bytes);
  assert.equal(hash(bytes), proof.sha256);
  return bytes;
}

/** Bounded diagnostics avoid constructing Node24's unbounded Myers assertion diff. */
export function sameBytes(actual: string | Buffer, expected: string | Buffer, label: string): void {
  const a = Buffer.isBuffer(actual) ? actual : Buffer.from(actual);
  const b = Buffer.isBuffer(expected) ? expected : Buffer.from(expected);
  if (a.equals(b)) return;
  let offset = 0;
  while (offset < Math.min(a.length, b.length) && a[offset] === b[offset]) offset++;
  throw new Error(
    `${label}: bytes differ ${JSON.stringify({
      actualBytes: a.length,
      expectedBytes: b.length,
      actualSHA256: hash(a),
      expectedSHA256: hash(b),
      firstOffset: offset,
      actualHex: a.subarray(offset, offset + 24).toString("hex"),
      expectedHex: b.subarray(offset, offset + 24).toString("hex"),
    })}`,
  );
}
export function sameValue(actual: unknown, expected: unknown, label: string): void {
  if (!isDeepStrictEqual(actual, expected))
    throw new Error(`${label}: complete values differ (raw artifacts retained)`);
}
export function sameNativeIdentity(
  actual: { work: Record<string, number>; counts: Record<string, number>; packets: string[] },
  expected: { work: Record<string, number>; counts: Record<string, number>; packets: string[] },
  label: string,
): void {
  sameValue(actual.work, expected.work, `${label}/all input counts`);
  sameValue(actual.counts, expected.counts, `${label}/all success and failure counts`);
  assert.equal(actual.packets.length, expected.packets.length);
  for (const [index, packet] of actual.packets.entries())
    sameBytes(packet, expected.packets[index]!, `${label}/complete native packet ${index}`);
}

function metadata(directory: string, proof: OptimizerProof): unknown {
  assert.equal(proof.url, `/node_modules/.vite/deps/vue.js?v=${proof.nonce}`);
  assert(vueUrl.test(proof.url));
  const value = JSON.parse(readBlob(directory, proof.metadata).toString("utf8")) as {
    browserHash: string;
    optimized: Record<string, { file: string; src: string }>;
    [key: string]: unknown;
  };
  assert.equal(value.optimized.vue?.file, "vue.js");
  assert.equal(value.optimized.vue?.src, "../../vue/dist/vue.runtime.esm-bundler.js");
  const binding = JSON.parse(readBlob(directory, proof.binding).toString("utf8")) as {
    browserHash: string;
    file: string;
    src: string;
    fileHash: string;
    needsInterop: boolean;
  };
  assert.equal(
    binding.browserHash,
    proof.nonce,
    "pinned live Vue entry authenticates the served nonce",
  );
  // Vite's config root and optimizer entries are slash-normalized on every host.
  assert.equal(binding.file, path.posix.join(proof.root, "node_modules/.vite/deps/vue.js"));
  assert.equal(
    binding.src,
    path.posix.join(proof.root, "node_modules/vue/dist/vue.runtime.esm-bundler.js"),
  );
  const diskVue = value.optimized.vue as unknown as { fileHash: string; needsInterop: boolean };
  assert.equal(binding.fileHash, diskVue.fileHash);
  assert.equal(binding.needsInterop, diskVue.needsInterop);
  // Vite persists disk metadata before restoring each live entry's session browserHash.
  // Complete disk metadata stays exact; only the authenticated live Vue token varies.
  return { disk: value, binding: { ...binding, browserHash: "<verified-vue-optimizer-nonce>" } };
}

function authenticatedPair(
  actual: OptimizerProof,
  expected: OptimizerProof,
  actualDirectory: string,
  expectedDirectory: string,
  label: string,
): void {
  assert.equal(actual.root, expected.root, "same owned fixture root");
  sameBytes(
    readBlob(actualDirectory, actual.metadata),
    readBlob(expectedDirectory, expected.metadata),
    `${label}/exact persisted metadata`,
  );
  sameValue(
    metadata(actualDirectory, actual),
    metadata(expectedDirectory, expected),
    `${label}/metadata`,
  );
  sameValue(
    actual.files.map((x) => x.file),
    expected.files.map((x) => x.file),
    `${label}/payload paths`,
  );
  assert(actual.files.some((file) => file.file === "vue.js"));
  for (const [i, file] of actual.files.entries()) {
    const other = expected.files[i];
    assert(other);
    const relativeUrl = `/node_modules/.vite/deps/${file.file}`;
    assert.equal(file.url, relativeUrl + (file.file.endsWith(".js") ? `?v=${actual.nonce}` : ""));
    assert.equal(
      other.url,
      relativeUrl + (file.file.endsWith(".js") ? `?v=${expected.nonce}` : ""),
    );
    for (const kind of ["disk", "served"] as const)
      sameBytes(
        readBlob(actualDirectory, file[kind]),
        readBlob(expectedDirectory, other[kind]),
        `${label}/${file.file}/${kind}`,
      );
  }
}

function canonical(
  code: string,
  spans: ImportSpan[],
  proof: OptimizerProof,
  client: boolean,
): string {
  assert.equal(spans.length, client ? 1 : 0);
  let result = code;
  for (const span of [...spans].reverse()) {
    assert.equal(span.value, proof.url);
    const raw = code.slice(span.start, span.end);
    assert(raw === JSON.stringify(proof.url) || raw === `'${proof.url}'`);
    const nonceStart = span.start + 1 + proof.url.length - proof.nonce.length;
    assert.equal(code.slice(nonceStart, nonceStart + 8), proof.nonce);
    result =
      result.slice(0, nonceStart) + "<verified-vue-optimizer-nonce>" + result.slice(nonceStart + 8);
  }
  return result;
}

/** Full payload bytes and metadata pass before any import nonce may be canonicalized. */
export function sameDevIdentity(
  actual: DevIdentity,
  expected: DevIdentity,
  actualDirectory: string,
  expectedDirectory: string,
  label: string,
): void {
  sameValue(Object.keys(actual.snapshots), Object.keys(expected.snapshots), `${label}/phases`);
  sameValue(
    Object.keys(actual.optimizer),
    Object.keys(actual.snapshots),
    `${label}/optimizer phases`,
  );
  sameValue(
    Object.keys(expected.optimizer),
    Object.keys(expected.snapshots),
    `${label}/expected optimizer phases`,
  );
  for (const [phase, rows] of Object.entries(actual.snapshots)) {
    const proof = actual.optimizer[phase],
      other = expected.optimizer[phase];
    const expectedRows = expected.snapshots[phase];
    assert(proof && other && expectedRows);
    authenticatedPair(proof, other, actualDirectory, expectedDirectory, `${label}/${phase}`);
    sameValue(Object.keys(rows), ["client", "ssr"], `${label}/${phase}/environments`);
    sameValue(
      Object.keys(expectedRows),
      ["client", "ssr"],
      `${label}/${phase}/expected environments`,
    );
    for (const environment of ["client", "ssr"]) {
      const values: string[] | undefined = rows[environment];
      const before: string[] | undefined = expectedRows[environment];
      const spans: ImportSpan[][] | undefined = proof.spans[environment];
      const beforeSpans: ImportSpan[][] | undefined = other.spans[environment];
      assert(values && before && spans && beforeSpans);
      assert.equal(values.length, before.length);
      assert.equal(spans.length, values.length);
      assert.equal(beforeSpans.length, before.length);
      for (const [index, code] of values.entries())
        sameBytes(
          canonical(code, spans[index]!, proof, environment === "client"),
          canonical(before[index]!, beforeSpans[index]!, other, environment === "client"),
          `${label}/${phase}/${environment}/Item${index}.vue`,
        );
    }
  }
}
