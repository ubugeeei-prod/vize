/** The complete independent strict functional-component packet; history stays frozen. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { readPinnedArtifact, sha256 } from "./harness.mjs";
import type { Artifact, Diagnostic, TypecheckerCase } from "./typechecker.ts";

export const genericFunctionPack = "library-generic-props-fallback-13021";
const sourceRevision = "e8283d82e53a2f038c8fc780035c83a572152012";
const historical = {
  path: `${genericFunctionPack}/cases.json`,
  sha256: "c749f3fbc0a338e6f72a12b5686547962e8e7cd68a9d653626c63543b7a10bb6",
};
const reference = {
  path: `${genericFunctionPack}/strict-functional-props-current.json`,
  sha256: "ed0fdc1075d00ddebcd3f460767b0aaf816b1d8c6bca6e35e8d539d0eda18702",
};
export const genericFunctionOracle = {
  path: `${genericFunctionPack}/strict-vue-tsc-3.3.14.txt`,
  sha256: "b9f4e6487d257dae41c345e663f935c6406e290475bb247506bf07ee7d228a15",
};
const inputs = [
  [
    "reported/tsconfig.strict.json.txt",
    "f5cd675998737d23a36eae24ef34ea1554ddf857638c76318cdba4014f7b551f",
  ],
  ["reported/src/libs.ts.txt", "6ab74c4afe8577dc5cc3685e4d421956ad4d3d474abb36e88b3db6d4497f0be7"],
  ["reported/src/App.vue.txt", "f2ce77e4bcdabdb187a94d11ab49eb31d1f591d0995df2fe525a871e7f637024"],
];
export type GenericFunctionAuthority = {
  kind: "finite-functional-component-props";
  reference: Artifact;
  sourceRevision: string;
  oracle: Artifact & { vueTsc: "3.3.14"; typescript: "6.0.3"; vue: "3.6.0-beta.10" };
};
type Case = { id: string; inputs: { file: string; source: string }[]; diagnostics: Diagnostic[] };
type Pack = { sourceRevision: string; cases: Case[] };

export function selectGenericFunctionAuthority(
  root: string,
  fixture: TypecheckerCase,
): TypecheckerCase {
  assert.equal(fixture.pack, genericFunctionPack);
  assert.deepEqual(fixture.packReference, historical);
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
  const authored = manifest.cases.filter(
    (item: TypecheckerCase) => item.pack === genericFunctionPack,
  );
  assert.equal(
    sha256(Buffer.from(JSON.stringify(authored))),
    "f92827a982533b179d91496d43b245002c1c56ea7aa64e7ed79fcf16b17e1182",
  );
  const before: Pack = JSON.parse(readPinnedArtifact(root, historical).toString("utf8"));
  const original = before.cases.find((item) => item.id === fixture.case);
  assert.ok(original);
  assert.deepEqual(fixture, {
    ...authored.find((item: TypecheckerCase) => item.case === fixture.case),
    diagnostics: original.diagnostics,
  });
  if (fixture.case !== "reported-strict") return fixture;
  for (const [name, hash] of inputs)
    readPinnedArtifact(root, { path: `${genericFunctionPack}/${name}`, sha256: hash });
  const current: Pack = JSON.parse(readPinnedArtifact(root, reference).toString("utf8"));
  assert.equal(current.sourceRevision, sourceRevision);
  assert.equal(current.cases.length, 1);
  const selected = current.cases[0];
  assert.equal(selected.id, fixture.case);
  assert.deepEqual(selected.inputs, original.inputs);
  assert.equal(selected.diagnostics.length, 6);
  assert.deepEqual(
    [0, 1, 3, 4].map((i) => selected.diagnostics[i]),
    original.diagnostics,
  );
  const raw = readPinnedArtifact(root, genericFunctionOracle).toString("utf8");
  const independent = raw
    .trimEnd()
    .split("\n")
    .map((line) => {
      const match = /^(src\/App\.vue)\((\d+),(\d+)\): error TS(\d+): (.*)$/.exec(line);
      assert.ok(match, "every independent reference diagnostic must be preserved");
      return {
        file: match[1],
        line: Number(match[2]),
        column: Number(match[3]),
        severity: 1,
        code: Number(match[4]),
        message: match[5].replace(/'(buffer|dataIndex)'/g, "'\"$1\"'"),
      };
    });
  assert.deepEqual(selected.diagnostics, independent);
  return {
    ...fixture,
    diagnostics: selected.diagnostics,
    diagnosticAuthority: {
      kind: "finite-functional-component-props",
      reference: { ...reference },
      sourceRevision,
      oracle: {
        ...genericFunctionOracle,
        vueTsc: "3.3.14",
        typescript: "6.0.3",
        vue: "3.6.0-beta.10",
      },
    },
  };
}
