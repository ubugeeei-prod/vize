import assert from "node:assert/strict";
import {
  readGlobalsFixture,
  sha,
  type PacketGoldens,
} from "./content-mapper-instance-globals-10617.ts";
import { selectPacketGoldens } from "./content-mapper-instance-globals-packets-10617.ts";

export const CURRENT_SOURCE = "463bb1ce6fa9ba3354a14314bfbb88d2404db05c";
export const CURRENT_PACKETS = "source-packets-current-463bb1ce6fa9.json";
export const CURRENT_PROVENANCE = "source-packets-current-463bb1ce6fa9-provenance.json";
export const PREVIOUS_PACKETS = "source-packets-current-83b16c48aa52.json";

const CURRENT_SHA = "894eee73c6df43aa57ab27e13e45a22b04bcf68eb927b8ac7645fac7bda33d2f";
const PROVENANCE_SHA = "572e36eba466b5c95f4816274eb0dc4d6cd9495bfd57926e1c8d2ca171c1d8d3";
const PREVIOUS_SHA = "cc3f168ccc185d5b54aba78c97f06108ccf0ab18d2869ab841661ebe8d3486dc";
const PREVIOUS_ROWS_SHA = "c4b52c34fdc6c0c7ae2816fb1e87ed49261dfb81b632d6a3a87863bd70d1659e";
const BINARY_SHA = "0bde822c4bc67d22939dfe966be9b0a834587e875b0a9f548d72fe8ea2b73968";
const RECIPE = "cargo build --profile ci -p vize";

type Fixture = ReturnType<typeof readGlobalsFixture>;

/** The failed capture supplies complete postimages, never native acceptance credit. */
export function assertCurrentConstructorPackets({ authority, files, cases }: Fixture) {
  assert.equal(authority.currentSourcePackets, CURRENT_PACKETS, "reviewed CURRENT population");
  assert.equal(authority.files.length, 63);
  assert.equal(
    sha(JSON.stringify(authority.files.slice(0, 61))),
    PREVIOUS_ROWS_SHA,
    "all previous authority rows remain exact and in order",
  );
  assert.deepEqual(authority.files.slice(61), [
    { path: CURRENT_PACKETS, bytes: 526611, sha256: CURRENT_SHA },
    { path: CURRENT_PROVENANCE, bytes: 12689, sha256: PROVENANCE_SHA },
  ]);
  assert.equal(sha(files.get(PREVIOUS_PACKETS)!), PREVIOUS_SHA);
  const golden = selectPacketGoldens(authority, files, cases)!;
  const previous = selectPacketGoldens(
    { ...authority, currentSourcePackets: PREVIOUS_PACKETS },
    files,
    cases,
  )!;
  assert.equal(sha(files.get(CURRENT_PACKETS)!), CURRENT_SHA, "reviewed whole population");
  assert.equal(golden.provenance, CURRENT_PROVENANCE);
  const proof = JSON.parse(files.get(CURRENT_PROVENANCE)!);
  assert.deepEqual(proof.producer, golden.producer);
  assert.deepEqual(proof.producer, {
    sourceRevision: CURRENT_SOURCE,
    sourceTree: "bf7206b2431d30e1114c9d4dd298b01ba37ea99f",
    binarySha256: BINARY_SHA,
    recipe: RECIPE,
    captureRun: 47488310702,
    artifactId: 15919213079,
    runAttempt: 1,
    platform: "linux",
    arch: "x64",
  });
  assert.deepEqual(proof.previousPopulation, {
    path: PREVIOUS_PACKETS,
    bytes: 421086,
    sha256: PREVIOUS_SHA,
  });
  assert.equal(
    sha(
      `${JSON.stringify(
        {
          ...authority,
          files: authority.files.slice(0, 61),
          currentSourcePackets: PREVIOUS_PACKETS,
        },
        null,
        2,
      )}\n`,
    ),
    proof.previousAuthority.sha256,
    "the complete previous authority reconstructs without changed metadata",
  );
  assert.deepEqual(proof.successorPopulation, authority.files[61]);
  assert.deepEqual(proof.sourceLaunch.receipt, {
    schema: "vize.differential.build",
    version: 1,
    recipe: RECIPE,
    sourceRevision: CURRENT_SOURCE,
    binaryPath: "target/ci/vize",
    binarySha256: BINARY_SHA,
    cliVersion: "vize 0.474.0-dev",
  });
  assert.deepEqual(proof.hostReview, {
    fixtureVue: "3.5.35",
    required: false,
    identities: [
      {
        id: "reported-beta",
        version: "7.1.0-beta",
        nativeSha256: "a183b1956edbe7e7d98f2249858eedf2d8a9790809cc4909db1276e202faaa70",
        nativeBytes: 24522912,
        platformIntegrity:
          "sha512-kcD51ihf+pnI5KT4uQQYG04OpwznaZYBlIQhDhl8fflFd27NktxXsUeguxZyvUMyWfum7IF2bBS6Jv7ox0AgFQ==",
      },
      {
        id: "official-nightly",
        version: "7.1.0-dev.20261024.1",
        nativeSha256: "ca5dd72273ce5a9bd0f7bd91ffda2c3d793c8225332153b0cea619f2a74b2c33",
        nativeBytes: 24580256,
        platformIntegrity:
          "sha512-9b/vER6jWpWBbX02i6iu+dzOymVc7hyIpmECw6Pnco+b4KZhsu7/yGheU9NsA+5sw5lm6HOkTCr7Q2dZrvolWQ==",
      },
    ],
    sourceHost: {
      status: "unverified",
      reason: "pinned source host not configured in this runtime; no credit",
    },
  });
  assert.deepEqual(proof.capturedQualification, {
    status: "unqualified",
    fullPacketQualification: false,
    hostMatrixQualification: false,
    totalOutcomes: 398,
    passedOutcomes: 318,
    gapCount: 80,
    gapIds: golden.packets.map(({ label }) => `whole-packet/${label}`),
  });
  for (const key of [
    "qualificationCredit",
    "nativeAcceptanceCredit",
    "publicPackageAcceptanceCredit",
    "performanceCredit",
  ])
    assert.equal(proof.review[key], false, key);
  assert.equal(proof.review.completePackets, 80);
  assert.equal(proof.review.allNonWholePacketOutcomesPassed, true);
  assert.equal(proof.review.diagnosticsAndExtensionUnchanged, true);
  assert.equal(proof.review.sourceAndGlobalsDigestsUnchanged, true);
  assert.equal(sha(files.get(CURRENT_PROVENANCE)!), PROVENANCE_SHA, "whole capture provenance");
  assertPacketInputsAndFields(golden, previous, cases);
  return { golden, previous, proof };
}

function assertPacketInputsAndFields(
  golden: PacketGoldens,
  previous: PacketGoldens,
  cases: Fixture["cases"],
) {
  assert.equal(cases.length, 40);
  assert.equal(golden.packets.length, 80);
  for (const [index, packet] of golden.packets.entries()) {
    const entry = cases[index % 40]!;
    const source =
      index < 40
        ? entry.source
        : entry.source.replace("{{ ", '{{ "日本語🍣" + ').replaceAll("\n", "\r\n");
    const old = previous.packets[index]!;
    assert.equal(packet.label, `${index < 40 ? "lf" : "crlf-unicode"}/${entry.id}`);
    assert.equal(packet.label, old.label);
    assert.equal(packet.sourceSha256, sha(source));
    assert.equal(packet.globalsSha256, sha(entry.globals));
    assert.equal(packet.sourceSha256, old.sourceSha256);
    assert.equal(packet.globalsSha256, old.globalsSha256);
    assert.deepEqual(Object.keys(packet.result), Object.keys(old.result));
    assert.deepEqual(packet.result.diagnostics, old.result.diagnostics);
    assert.equal(packet.result.extension, old.result.extension);
    assert.ok(packet.result.mappings.every((row) => row.length === 6));
  }
}
