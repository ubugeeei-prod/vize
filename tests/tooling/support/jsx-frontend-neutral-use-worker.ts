/** One fresh process per original observer keeps runtime import diagnostics exact. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  neutralUseGroups,
  readNeutralUsePacket,
  readNeutralUsePacketBytes,
  type FrontendInput,
  type NeutralUseGroup,
} from "./jsx-frontend-neutral-use-cases.ts";
import { sameRouteWithMap, validateFrontendRoute } from "./jsx-frontend-neutral-use-metadata.ts";

const errorText = (error: unknown) =>
  error instanceof Error ? (error.stack ?? error.message) : String(error);
async function original(group: NeutralUseGroup) {
  switch (group.id) {
    case "scope":
      return (
        await import("./jsx-component-child-policy-scope.ts")
      ).captureAdditionalComponentPolicyContract();
    case "resolved":
      return (await import("./jsx-resolved-asset-reference.ts")).captureResolvedAssetReference();
    case "linebreak":
      return (
        await import("./jsx-original-linebreak-reference.ts")
      ).captureOriginalLinebreakReference();
    default: {
      const observer = await import("./jsx-component-reference-contract.ts");
      switch (group.id) {
        case "value":
          return observer.captureComponentReferenceContract();
        case "child":
          return observer.captureComponentChildPolicyContract();
        case "retained":
          return observer.captureRetainedSlotPolicyContract();
      }
    }
  }
}
async function observe(group: NeutralUseGroup, code: string) {
  if (group.id === "resolved")
    return (await import("./jsx-resolved-asset-reference.ts")).observeResolvedAssetCandidate(code);
  const observer = await import("./jsx-component-reference-contract.ts");
  return group.id === "child" || group.id === "retained"
    ? observer.observeComponentChildPolicyCandidate(code)
    : observer.observeComponentValueCandidate(code);
}
export async function runNeutralUseGroup(groupId: string, input: FrontendInput, directory: string) {
  fs.mkdirSync(directory, { recursive: true });
  const group = neutralUseGroups.find((group) => group.id === groupId);
  assert.ok(group, "registered observer group");
  const reference = readNeutralUsePacket(group);
  const problems: { stage: string; error: string }[] = [];
  const check = (stage: string, action: () => void) => {
    try {
      action();
    } catch (error) {
      problems.push({ stage, error: errorText(error) });
    }
  };
  try {
    const replay = await original(group);
    // Compare the complete serialized packet, including the original writer's
    // whitespace. This preserves all JSON facets without treating Babel AST
    // class prototypes/undefined-only fields as additional packet fields.
    const bytes = Buffer.from(
      JSON.stringify(replay, null, group.id === "resolved" ? undefined : 2) + "\n",
    );
    fs.writeFileSync(path.join(directory, "reference-replay.json"), bytes);
    check("full-original-reference-replay", () =>
      assert.deepEqual(bytes, readNeutralUsePacketBytes(group)),
    );
  } catch (error) {
    problems.push({ stage: "full-original-reference-replay", error: errorText(error) });
  }
  const routes = input.routes.filter((route) => route.group === group.id);
  check("route-set", () =>
    assert.deepEqual(
      routes.map(({ id, mapped }) => ({ id, mapped })),
      reference.cases.flatMap((row) => [false, true].map((mapped) => ({ id: row.id, mapped }))),
    ),
  );
  const records = [];
  let phases = 0;
  for (const [index, route] of routes.entries()) {
    const before = problems.length;
    const expected = reference.cases.find((row) => row.id === route.id);
    check(`${index}:metadata/maps/source`, () => {
      assert.ok(expected, "registered original source");
      validateFrontendRoute(route, group, expected);
    });
    let actual: Awaited<ReturnType<typeof observe>> | null = null;
    let runtimeError: string | null = null;
    try {
      actual = await observe(group, route.code);
      check(`${index}:runtime-shape`, () => {
        for (const mode of ["production", "development"] as const)
          assert.equal(actual![mode].length, 4);
      });
      phases += actual.production.length + actual.development.length;
      check(`${index}:full-runtime-packet`, () => assert.deepEqual(actual, expected?.expected));
    } catch (error) {
      runtimeError = errorText(error);
      problems.push({ stage: `${index}:runtime-execution`, error: runtimeError });
    }
    const record = {
      route,
      expected: expected ?? null,
      actual,
      runtimeError,
      problems: problems.slice(before),
    };
    fs.writeFileSync(path.join(directory, `route-${index}.json`), JSON.stringify(record) + "\n");
    records.push(record);
  }
  for (const row of reference.cases) {
    const pair = routes.filter((route) => route.id === row.id);
    check(`${row.id}:same-emission-with-map`, () => {
      assert.equal(pair.length, 2);
      sameRouteWithMap(pair[0]!, pair[1]!);
    });
  }
  const receipt = {
    group: group.id,
    kind: input.kind,
    sources: group.count,
    routes: records.length,
    phases,
    failedRoutes: records.filter((record) => record.problems.length !== 0).length,
    problems,
  };
  fs.writeFileSync(path.join(directory, "receipt.json"), JSON.stringify(receipt, null, 2) + "\n");
  return receipt;
}
