import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import {
  admitDeclarationOrigins,
  type DeclarationAsset,
  type OriginReader,
} from "./declaration-origins.ts";
import { admitNegativePackets, type Packet } from "./type-contract.ts";

/** Both qualification and release retain raw bytes and compare complete source origins. */
export function admitSourceTypePackets(
  installed: Packet,
  source: Packet,
  reader: OriginReader,
  fixture: (file: string) => string,
) {
  const origins = admitDeclarationOrigins(installed, reader);
  const comparison = admitNegativePackets(origins.installed, source, fixture);
  return {
    ...comparison,
    formatVersion: 2,
    diagnosticCoordinateSystem: "authenticated-canonical-source-origins",
    rawPacketsEqual: isDeepStrictEqual(installed, source),
    installedPacket: installed,
    sourcePacket: source,
    sourceOriginInstalledPacket: origins.installed,
    declarationOrigins: origins.origins,
    declarationAssets: origins.assets,
  };
}

/** Recompute from retained raw inputs and original staged SDK authority, never mapped claims. */
export function replaySourceTypeAdmission(
  value: unknown,
  authority: Pick<OriginReader, "files" | "canonical">,
  fixture: (file: string) => string,
) {
  assert(value && typeof value === "object");
  const input = value as {
    formatVersion: unknown;
    installedPacket: Packet;
    sourcePacket: Packet;
    declarationAssets?: readonly DeclarationAsset[];
  };
  if (input.formatVersion === 1) {
    const original = admitNegativePackets(input.installedPacket, input.sourcePacket, fixture);
    assert.deepEqual(value, original, "historical v1 admissions remain exact and raw-equal");
    return original;
  }
  assert.equal(input.formatVersion, 2);
  const retained = input.declarationAssets;
  assert(Array.isArray(retained), "retained original declaration assets required");
  function asset(role: DeclarationAsset["role"], file: string): Buffer {
    const matches = retained!.filter((item) => item.role === role && item.file === file);
    assert.equal(matches.length, 1, "one exact retained declaration asset required");
    assert.equal(typeof matches[0]!.contents, "string");
    return Buffer.from(matches[0]!.contents);
  }
  const admission = admitSourceTypePackets(
    input.installedPacket,
    input.sourcePacket,
    {
      ...authority,
      installed: (file) => asset("installed", file),
      oracle: () => asset("source-oracle", "source-oracle/host-contract.ts"),
    },
    fixture,
  );
  assert.deepEqual(
    value,
    admission,
    "release must independently reproduce every raw input and mapped claim",
  );
  return admission;
}
