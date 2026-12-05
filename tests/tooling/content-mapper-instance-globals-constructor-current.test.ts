import assert from "node:assert/strict";
import { test } from "node:test";
import { readGlobalsFixture, sha } from "./support/content-mapper-instance-globals-10617.ts";
import {
  assertCurrentConstructorPackets,
  CURRENT_PACKETS,
  CURRENT_PROVENANCE,
} from "./support/content-mapper-instance-globals-constructor-current.ts";

type Fixture = ReturnType<typeof readGlobalsFixture>;
type Population = {
  packets: Array<{
    sourceSha256: string;
    globalsSha256: string;
    result: {
      text: string;
      mappings: number[][];
      diagnostics: unknown[];
      diagnosticDirectives?: unknown;
      [field: string]: unknown;
    };
  }>;
};
type Provenance = {
  hostReview: { identities: Array<{ nativeSha256: string }> };
  sourceLaunch: { receipt: { recipe: string; sourceRevision: string } };
  capturedQualification: { status: string };
  review: { qualificationCredit: boolean; nativeAcceptanceCredit: boolean };
};

function mutate<T>(fixture: Fixture, name: string, update: (value: T) => unknown): Fixture {
  const files = new Map(fixture.files);
  const value = JSON.parse(files.get(name)!) as T;
  update(value);
  const raw = `${JSON.stringify(value, null, 2)}\n`;
  files.set(name, raw);
  const authority = {
    ...fixture.authority,
    files: fixture.authority.files.map((row: { path: string }) =>
      row.path === name ? { path: name, bytes: Buffer.byteLength(raw), sha256: sha(raw) } : row,
    ),
  };
  return { ...fixture, authority, files };
}

test("CURRENT retains eighty complete constructor postimages and failed-capture provenance", () => {
  const fixture = readGlobalsFixture();
  const { golden, proof } = assertCurrentConstructorPackets(fixture);
  assert.equal(golden.complete, true);
  assert.equal(proof.capturedQualification.status, "unqualified");
  assert.equal(proof.review.qualificationCredit, false);
});

test("missing, reordered and duplicate packets cannot replace the reviewed population", () => {
  const fixture = readGlobalsFixture();
  for (const update of [
    (value: Population) => value.packets.pop(),
    (value: Population) => value.packets.reverse(),
    (value: Population) => (value.packets[1] = value.packets[0]!),
  ])
    assert.throws(() => assertCurrentConstructorPackets(mutate(fixture, CURRENT_PACKETS, update)));
});

test("rebased hashes cannot hide text, geometry, diagnostics or opaque field edits", () => {
  const fixture = readGlobalsFixture();
  for (const update of [
    (value: Population) => (value.packets[0]!.result.text += " "),
    (value: Population) => value.packets[0]!.result.mappings.reverse(),
    (value: Population) => value.packets[0]!.result.diagnostics.push({ code: 2339 }),
    (value: Population) => delete value.packets[0]!.result.diagnosticDirectives,
    (value: Population) => (value.packets[0]!.result.foreignOpaque = true),
    (value: Population) => (value.packets[0]!.sourceSha256 = "0".repeat(64)),
    (value: Population) => (value.packets[0]!.globalsSha256 = "0".repeat(64)),
  ])
    assert.throws(() => assertCurrentConstructorPackets(mutate(fixture, CURRENT_PACKETS, update)));
});

test("foreign hosts, source builds and invented acceptance credit remain rejected", () => {
  const fixture = readGlobalsFixture();
  for (const update of [
    (value: Provenance) => (value.hostReview.identities[0]!.nativeSha256 = "0".repeat(64)),
    (value: Provenance) => value.hostReview.identities.pop(),
    (value: Provenance) => (value.sourceLaunch.receipt.recipe += " --features legacy"),
    (value: Provenance) => (value.sourceLaunch.receipt.sourceRevision = "0".repeat(40)),
    (value: Provenance) => (value.capturedQualification.status = "qualified"),
    (value: Provenance) => (value.review.qualificationCredit = true),
    (value: Provenance) => (value.review.nativeAcceptanceCredit = true),
  ])
    assert.throws(() =>
      assertCurrentConstructorPackets(mutate(fixture, CURRENT_PROVENANCE, update)),
    );
});

test("historical authority rows and authored cases stay independent of the successor", () => {
  const fixture = readGlobalsFixture();
  const rows = structuredClone(fixture.authority.files);
  rows[0].sha256 = "0".repeat(64);
  assert.throws(() =>
    assertCurrentConstructorPackets({
      ...fixture,
      authority: { ...fixture.authority, files: rows },
    }),
  );
  for (const field of ["source", "globals"] as const) {
    const cases = structuredClone(fixture.cases);
    cases[0]![field] += " ";
    assert.throws(() => assertCurrentConstructorPackets({ ...fixture, cases }));
  }
  const missing = new Map(fixture.files);
  missing.delete(CURRENT_PACKETS);
  assert.throws(() => assertCurrentConstructorPackets({ ...fixture, files: missing }));
});
