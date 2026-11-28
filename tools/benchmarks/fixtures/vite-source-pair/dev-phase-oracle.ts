import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { verifyOutputPacket, type OutputPacket } from "./dev-packets.ts";
import { hmrMetadata, type HmrKind, type HmrMetadata } from "./hmr-metadata.ts";

export const fixtureDefaults = {
  compiler: "vize",
  pluginOptions: "empty object; BATCH unset",
  devInlineTemplateOption: "omitted",
  devInlineTemplateDefault: false,
  templateMetadataOracle: "default separate-render output; exact generated bridge kind required",
};

export function assertFixtureDefaults(): void {
  assert.equal(
    process.env.COMPILER,
    "vize",
    "the phase oracle qualifies the Vize source pair only",
  );
  assert.equal(
    process.env.BATCH,
    undefined,
    "the phase oracle uses the fixture's unmodified defaults",
  );
}

export type DevPhase =
  | "firstLoad"
  | "oneComponent"
  | "oneComponentRestore"
  | "sharedType"
  | "sharedTypeRestore";
export type DevEnvironmentName = "client" | "ssr";
export type ModuleRole = "component" | "entry";
export interface PhaseExpectation {
  url: string;
  expectedKind: HmrKind | null;
  comparison: "metadata-only" | "cold-body" | "cold-body-with-template-kind";
  expectedCanonicalCode: string | null;
  expectedSha256: string | null;
  transitionWitness: {
    original: HmrMetadata;
    expected: HmrMetadata;
    from: HmrKind;
    to: HmrKind;
  } | null;
}
export interface PhaseOracle {
  phase: DevPhase;
  environment: DevEnvironmentName;
  role: ModuleRole;
  expected: PhaseExpectation[];
}
const sha = (code: string) => createHash("sha256").update(code).digest("hex");

export function buildPhaseOracle(
  cold: readonly OutputPacket[],
  phase: DevPhase,
  environment: DevEnvironmentName,
  role: ModuleRole,
): PhaseOracle {
  const componentClient = role === "component" && environment === "client";
  const templatePhase = phase === "oneComponent" || phase === "oneComponentRestore";
  const expectedKind = componentClient ? (templatePhase ? "template-only" : "full-reload") : null;
  const restore = phase === "oneComponentRestore" || phase === "sharedTypeRestore";
  return {
    phase,
    environment,
    role,
    expected: cold.map((packet) => {
      verifyOutputPacket(packet);
      const original = hmrMetadata(packet.canonicalCode);
      assert.equal(
        original?.kind ?? null,
        componentClient ? "full-reload" : null,
        "cold phase has unexpected generated HMR metadata",
      );
      let expectedCanonicalCode =
        role === "entry" || restore || phase === "firstLoad" ? packet.canonicalCode : null;
      let transitionWitness: PhaseExpectation["transitionWitness"] = null;
      if (componentClient && phase === "oneComponentRestore") {
        assert.ok(original);
        expectedCanonicalCode =
          packet.canonicalCode.slice(0, original.literalSpan.start) +
          "template-only" +
          packet.canonicalCode.slice(original.literalSpan.end);
        const expected = hmrMetadata(expectedCanonicalCode);
        assert.ok(expected && expected.kind === "template-only");
        transitionWitness = { original, expected, from: "full-reload", to: "template-only" };
      }
      return {
        url: packet.url,
        expectedKind,
        comparison: transitionWitness
          ? "cold-body-with-template-kind"
          : expectedCanonicalCode === null
            ? "metadata-only"
            : "cold-body",
        expectedCanonicalCode,
        expectedSha256: expectedCanonicalCode === null ? null : sha(expectedCanonicalCode),
        transitionWitness,
      };
    }),
  };
}

export function assertPhaseOracle(actual: readonly OutputPacket[], oracle: PhaseOracle): void {
  assert.equal(actual.length, oracle.expected.length, "phase output vector length differs");
  for (let index = 0; index < actual.length; index++) {
    const packet = actual[index],
      expected = oracle.expected[index];
    verifyOutputPacket(packet);
    assert.equal(packet.url, expected.url, "phase output URL vector differs");
    const metadata = hmrMetadata(packet.code);
    assert.equal(
      metadata?.kind ?? null,
      expected.expectedKind,
      "phase has the wrong effective HMR metadata kind",
    );
    assert.deepEqual(packet.hmrMetadata, metadata, "phase packet metadata witness differs");
    if (expected.expectedCanonicalCode !== null) {
      assert.equal(
        packet.canonicalCode,
        expected.expectedCanonicalCode,
        "phase full canonical body differs from its exact expectation",
      );
      assert.equal(
        packet.sha256,
        expected.expectedSha256,
        "phase full canonical hash differs from its exact expectation",
      );
    }
  }
}
