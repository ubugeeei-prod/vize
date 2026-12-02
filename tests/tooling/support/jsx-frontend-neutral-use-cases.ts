/** Immutable original packets; no source or observed facet is normalized. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";

export const neutralUseGroups = [
  {
    id: "value",
    file: "component-reference-value-reference-20261203.json",
    count: 11,
    sha256: "3e4aa4909da11811564e3f8dc344a9d1de0f2ef90f9e34e42147ab8b629dbb21",
  },
  {
    id: "child",
    file: "component-child-policy-reference-20261203.json",
    count: 7,
    sha256: "5f2be60fa18262d494f9cbc578e3cd0470f326351db4ef22c63effafc356f28a",
  },
  {
    id: "scope",
    file: "component-child-policy-scope-reference-20261203.json",
    count: 11,
    sha256: "92b54d792762dc0f946a81e5dc9322122a24fcbdc92dfccbcc94282cb21d480c",
  },
  {
    id: "retained",
    file: "retained-slot-values-reference-20261203.json",
    count: 3,
    sha256: "713ae3f233bb872d4feaca0bd3e8951c90018c69ed21bc7aaed7cc3d9e9263bf",
  },
  {
    id: "resolved",
    file: "resolved-asset-runtime-reference-20261203.json",
    count: 8,
    sha256: "e8c77b318c5d4adff25dd81d70db1a83c50b486c08a7d9e1db6bb0d08faef971",
  },
  {
    id: "linebreak",
    file: "original-linebreak-reference-20261203.json",
    count: 20,
    sha256: "7de1196393a2b471d44a7b9b1e3f5fd83d72ed295071234c96a42401e238d244",
  },
] as const;
export type NeutralUseGroup = (typeof neutralUseGroups)[number];
export const supportedAliasExports = ["resolveComponent", "Fragment", "createVNode", "isVNode"];
export const sourceHash = (source: string | Buffer) =>
  createHash("sha256").update(source).digest("hex");
export interface ReferenceCase {
  id: string;
  source: string;
  reference: string;
  expected: { production: unknown[]; development: unknown[] };
  originalSha256?: string;
  originalBase64?: string;
  map?: unknown;
}
export interface ReferencePacket {
  cases: ReferenceCase[];
}
export function readNeutralUsePacketBytes(group: NeutralUseGroup): Buffer {
  const bytes = fs.readFileSync(
    new URL(`../../_fixtures/differential/jsx/${group.file}`, import.meta.url),
  );
  assert.equal(sourceHash(bytes), group.sha256, group.file);
  return bytes;
}
export function readNeutralUsePacket(group: NeutralUseGroup): ReferencePacket {
  const bytes = readNeutralUsePacketBytes(group);
  const packet = JSON.parse(bytes.toString("utf8")) as ReferencePacket;
  assert.equal(packet.cases.length, group.count);
  assert.equal(new Set(packet.cases.map((row) => row.id)).size, group.count);
  for (const row of packet.cases) {
    assert.equal(typeof row.source, "string");
    for (const mode of ["production", "development"] as const)
      assert.equal(row.expected[mode].length, 4);
    if (group.id === "linebreak") {
      assert.equal(sourceHash(row.source), row.originalSha256);
      assert.equal(Buffer.from(row.source).toString("base64"), row.originalBase64);
    }
  }
  return packet;
}
export interface ActualImport {
  export: string;
  alias: string;
}
export interface ComponentPacket {
  code: string;
  preamble: string;
  map: string | null;
}
export interface ImportPacket {
  rootIndex: number;
  runtime: { kind: string; name: string };
  imports: ActualImport[];
  preambleImportsLen: number;
}
export interface FrontendRoute {
  group: string;
  id: string;
  source: string;
  sourceSha256: string;
  mapped: boolean;
  code: string;
  map: string | null;
  diagnostics: unknown[];
  components: ComponentPacket[];
  domRuntimeImports: ImportPacket[];
  panic: string | null;
}
export interface FrontendInput {
  schema: "vize.jsx-frontend-neutral-uses/v1";
  kind: "actual-frontend" | "reference-as-input";
  groups: typeof neutralUseGroups;
  helperAliasExports: string[];
  routes: FrontendRoute[];
}
