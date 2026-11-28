import assert from "node:assert/strict";
import path from "node:path";
import {
  verifyOutputPacket,
  type OutputPacket,
  type ModuleGraphSnapshot,
  type HmrWitness,
} from "../fixtures/vite-source-pair/dev-packets.ts";
import { array, number, object, read, string, type Row } from "./vite-source-pair-data.ts";
import { phases } from "./vite-source-pair-statistics.ts";
import { hmrMetadata } from "../fixtures/vite-source-pair/hmr-metadata.ts";
import {
  assertPhaseOracle,
  buildPhaseOracle,
  fixtureDefaults,
} from "../fixtures/vite-source-pair/dev-phase-oracle.ts";

const nullableString = (value: unknown): string | null => (value === null ? null : string(value));
function graphSnapshot(value: unknown): ModuleGraphSnapshot {
  const g = object(value);
  return {
    requestedUrl: string(g.requestedUrl),
    url: string(g.url),
    id: nullableString(g.id),
    importedModules: array(g.importedModules).map((entry) => {
      const d = object(entry);
      return {
        url: string(d.url),
        id: nullableString(d.id),
        lastHMRTimestamp: number(d.lastHMRTimestamp),
      };
    }),
  };
}
function witness(value: unknown): HmrWitness {
  const w = object(value),
    span = object(w.span);
  return {
    specifier: string(w.specifier),
    span: { start: number(span.start), end: number(span.end) },
    canonicalSpecifier: string(w.canonicalSpecifier),
    canonicalUrl: string(w.canonicalUrl),
    dependencyUrl: string(w.dependencyUrl),
    id: nullableString(w.id),
    lastHMRTimestamp: number(w.lastHMRTimestamp),
  };
}
function checkedPackets(value: unknown): OutputPacket[] {
  return array(value).map((entry) => {
    const p = object(entry);
    const packet: OutputPacket = {
      url: string(p.url),
      code: string(p.code),
      canonicalCode: string(p.canonicalCode),
      sha256: string(p.sha256),
      graph: graphSnapshot(p.graph),
      hmrWitnesses: array(p.hmrWitnesses).map(witness),
      hmrMetadata: hmrMetadata(string(p.code)),
    };
    assert.deepEqual(p.hmrMetadata, packet.hmrMetadata, "actual HMR metadata witness differs");
    verifyOutputPacket(packet);
    return packet;
  });
}
export function devReceipts(
  result: Row,
  prefix: string,
  root: string,
  observed: boolean,
): { answers: Row; counts: Row } {
  const answers: Row = { optimizerVueSha256: result.optimizerVueSha256 },
    counts: Row = {};
  const keys = ["clientPackets", "ssrPackets", "clientEntryPackets", "ssrEntryPackets"] as const;
  const cold = Object.fromEntries(
    keys.map((key) => [
      key,
      new Map(checkedPackets(object(result.firstLoad)[key]).map((packet) => [packet.url, packet])),
    ]),
  );
  for (const phase of phases) {
    const p = object(result[phase]),
      retained = object(read(prefix + "." + phase + ".json"));
    for (const key of [
      "clientPackets",
      "ssrPackets",
      "clientEntryPackets",
      "ssrEntryPackets",
      "compiles",
      "nativePackets",
      "phaseOracles",
      "fixtureDefaults",
    ])
      assert.deepEqual(retained[key], p[key], phase + "." + key);
    const packetAnswers: Row = {};
    const packets = Object.fromEntries(keys.map((key) => [key, checkedPackets(p[key])]));
    assert.deepEqual(p.fixtureDefaults, fixtureDefaults);
    for (const [oracleKey, key, environment, role] of [
      ["clientComponents", "clientPackets", "client", "component"],
      ["ssrComponents", "ssrPackets", "ssr", "component"],
      ["clientEntries", "clientEntryPackets", "client", "entry"],
      ["ssrEntries", "ssrEntryPackets", "ssr", "entry"],
    ] as const) {
      const original = packets[key].map((packet) => {
        const prior = cold[key].get(packet.url);
        assert.ok(prior);
        return prior;
      });
      const oracle = buildPhaseOracle(original, phase, environment, role);
      assert.deepEqual(
        object(p.phaseOracles)[oracleKey],
        oracle,
        "phase-specific expected body/witness differs",
      );
      assertPhaseOracle(packets[key], oracle);
      packetAnswers[key] = packets[key].map((packet) => ({
        url: packet.url,
        code: packet.canonicalCode,
        sha256: packet.sha256,
      }));
    }
    const affected = phase.startsWith("oneComponent") ? 1 : 1000;
    const expectedUrls = Array.from({ length: affected }, (_, i) => `/src/components/Item${i}.vue`);
    for (const key of ["clientPackets", "ssrPackets"])
      assert.deepEqual(
        array(packetAnswers[key]).map((entry) => string(object(entry).url)),
        expectedUrls,
        phase,
      );
    assert.deepEqual(
      array(packetAnswers.clientEntryPackets).map((entry) => object(entry).url),
      ["/src/main.ts", "/src/app.ts"],
    );
    assert.deepEqual(
      array(packetAnswers.ssrEntryPackets).map((entry) => object(entry).url),
      ["/src/entry-server.ts", "/src/app.ts"],
    );
    answers[phase] = packetAnswers;
    counts[phase] = p.compiles;
    if (observed) {
      const packets = array(p.nativePackets).map(object);
      const files = packets.flatMap((packet) => array(packet.files).map(string));
      const expected = expectedUrls
        .map((url) => path.join(root, url.slice(1)))
        .flatMap((file) => [file, file])
        .sort();
      assert.deepEqual([...files].sort(), expected, phase + " exact affected Native file vector");
      assert.equal(packets.length, phase.startsWith("oneComponent") ? 2 : 16);
      counts[phase] = { ...object(p.compiles), packets };
    }
  }
  return { answers, counts };
}
