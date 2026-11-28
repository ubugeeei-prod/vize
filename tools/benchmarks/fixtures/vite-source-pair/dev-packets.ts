import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { canonicalizeHmr, type HmrWitness, type ModuleGraphSnapshot } from "./hmr-packets.ts";
import { hmrMetadata, type HmrMetadata } from "./hmr-metadata.ts";
export type { HmrWitness, ModuleGraphSnapshot } from "./hmr-packets.ts";

export interface OutputPacket {
  url: string;
  code: string;
  canonicalCode: string;
  graph?: ModuleGraphSnapshot;
  hmrWitnesses: HmrWitness[];
  hmrMetadata: HmrMetadata | null;
  sha256: string;
}

// Keep the original comparison rule: authenticate Vue optimizer bytes separately,
// then normalize only its freshly assigned browser-version query.
export function normalizedCode(code: string, graph?: ModuleGraphSnapshot): string {
  return canonicalizeHmr(code, graph).code.replace(
    /(from "\/node_modules\/\.vite\/deps\/vue\.js\?v=)[0-9a-f]+(?=")/g,
    "$1OPTIMIZER_VERSION",
  );
}

export function outputPackets(
  urls: readonly string[],
  results: readonly ({ code: string } | null)[],
  graphs: readonly ModuleGraphSnapshot[] = [],
): OutputPacket[] {
  assert.equal(results.length, urls.length, "every requested URL needs an answer");
  return urls.map((url, index) => {
    const result = results[index];
    assert.ok(result && result.code.length > 0, `missing transformed output: ${url}`);
    const graph = graphs[index];
    if (graph)
      assert.equal(graph.requestedUrl, url, "packet must retain its requested module graph");
    const canonicalCode = normalizedCode(result.code, graph);
    return {
      url,
      code: result.code,
      canonicalCode,
      graph,
      hmrWitnesses: canonicalizeHmr(result.code, graph).witnesses,
      hmrMetadata: hmrMetadata(result.code),
      sha256: createHash("sha256").update(canonicalCode).digest("hex"),
    };
  });
}

export function verifyOutputPacket(packet: OutputPacket): void {
  if (packet.graph)
    assert.equal(packet.graph.requestedUrl, packet.url, "packet graph requested URL differs");
  assert.equal(
    packet.canonicalCode,
    normalizedCode(packet.code, packet.graph),
    "packet canonical code differs",
  );
  assert.deepEqual(
    packet.hmrWitnesses,
    canonicalizeHmr(packet.code, packet.graph).witnesses,
    "packet HMR witnesses differ",
  );
  assert.deepEqual(
    packet.hmrMetadata,
    hmrMetadata(packet.code),
    "packet HMR metadata witness differs",
  );
  assert.equal(
    packet.sha256,
    createHash("sha256").update(packet.canonicalCode).digest("hex"),
    "packet transformed hash differs",
  );
}

export function assertRestored(
  actual: readonly OutputPacket[],
  original: readonly OutputPacket[],
): void {
  assert.deepEqual(
    actual.map(({ url, code, graph }) => ({ url, code: normalizedCode(code, graph) })),
    original.map(({ url, code, graph }) => ({ url, code: normalizedCode(code, graph) })),
    "restored full transformed output must equal its original",
  );
  assert.deepEqual(
    actual.map(({ url, sha256 }) => ({ url, sha256 })),
    original.map(({ url, sha256 }) => ({ url, sha256 })),
    "restored transformed hashes must equal their originals",
  );
  actual.forEach(verifyOutputPacket);
  original.forEach(verifyOutputPacket);
}
