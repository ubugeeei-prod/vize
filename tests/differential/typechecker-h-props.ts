/** One closed successor for the qualified native h() props diagnostic vector. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { readPinnedArtifact, sha256 } from "./harness.mjs";
import type { Artifact, Diagnostic, TypecheckerCase } from "./typechecker.ts";

export const hPropsPack = "component-render-h-props-9855";
const sourceRevision = "463bb1ce6fa9ba3354a14314bfbb88d2404db05c";
const historical = {
  path: `${hPropsPack}/cases.json`,
  sha256: "9e5bb91fd64abba40ee30ad3555af02d3b06c521f5ae09eee780f67f0caa4819",
};
const reference = {
  path: `${hPropsPack}/native-h-props-current.json`,
  sha256: "feaba55d4a395e2f2a54e1117f505b57d88abf86b89b4947b257f63d192d9703",
};
const inputs = [
  ["tsconfig.json.txt", "e36b280dce185f4be85cbff1838c0ee06d8d7a46b38b3e63df995c0decd7b13b"],
  ["src/Counter.vue.txt", "683ecf26044730e8ed0007636d810fd1306d33fd68dad675f26ef44e0f51d852"],
  ["src/render.ts.txt", "56b3c17668215a27a6fd32a5f6914bb403413db366e5ceb7393bf2d7e4b95940"],
];
export type HPropsDiagnosticAuthority = {
  kind: "finite-component-render-h-props";
  reference: Artifact;
  sourceRevision: string;
  capture: { runId: number; jobId: number };
  provider: { package: "@typescript/typescript-linux-x64"; version: "7.0.2" };
};
type Pack = {
  sourceRevision: string;
  cases: { id: string; diagnostics: Diagnostic[] }[];
};

export function selectHPropsAuthority(root: string, fixture: TypecheckerCase): TypecheckerCase {
  assert.equal(fixture.pack, hPropsPack);
  assert.equal(fixture.sourceRevision, "f15ca234a4bdd73bde9caea07e652f3a345eb342");
  assert.deepEqual(fixture.packReference, historical);
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
  const authored = manifest.cases.filter((item: TypecheckerCase) => item.pack === hPropsPack);
  assert.equal(
    sha256(Buffer.from(JSON.stringify(authored))),
    "5b182db02bd324a0f2356743cd6ddeb9b82e466eb77d8a66c07bfd38429c3df9",
    "the complete original 9855 manifest entry stays frozen",
  );
  const before: Pack = JSON.parse(readPinnedArtifact(root, historical).toString("utf8"));
  assert.deepEqual(fixture, { ...authored[0], diagnostics: before.cases[0].diagnostics });
  for (const [name, digest] of inputs)
    readPinnedArtifact(root, { path: `${hPropsPack}/${name}`, sha256: digest });
  const current: Pack = JSON.parse(readPinnedArtifact(root, reference).toString("utf8"));
  assert.deepEqual(
    before.cases.map((item) => item.id),
    ["missing-and-wrong-props"],
  );
  assert.equal(before.cases[0].diagnostics.length, 2);
  const expected = structuredClone(before);
  expected.sourceRevision = sourceRevision;
  expected.cases[0].diagnostics = [
    {
      ...before.cases[0].diagnostics[0],
      message:
        "No overload matches this call.\nThe last overload gave the following error.\nArgument of type '{}' is not assignable to parameter of type 'VNodeProps & { __v_isVNode?: undefined; [Symbol.iterator]?: undefined; } & Record<string, any> & NoInfer<$ComponentInstance>'.\nType '{}' is not assignable to type '$ComponentInstance'.\nType '{}' is missing the following properties from type '{ $props: Props; readonly __vizeRawProps?: Props | undefined; $emit: (event: string, ...args: any[]) => void; $slots: Readonly<InternalSlots>; }': $props, $emit, $slots",
    },
    {
      ...before.cases[0].diagnostics[1],
      column: 35,
      message:
        "No overload matches this call.\nThe last overload gave the following error.\nType 'string' is not assignable to type 'number'.",
    },
  ];
  assert.deepEqual(
    current,
    expected,
    "only the exact qualified 9855 display strings and wrong-prop column change",
  );
  return {
    ...fixture,
    diagnostics: current.cases[0].diagnostics,
    diagnosticAuthority: {
      kind: "finite-component-render-h-props",
      reference: { ...reference },
      sourceRevision,
      capture: { runId: 47488310702, jobId: 145575013946 },
      provider: { package: "@typescript/typescript-linux-x64", version: "7.0.2" },
    },
  };
}
