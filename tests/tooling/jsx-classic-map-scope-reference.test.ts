import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { classicMapScopeInputs } from "./support/jsx-classic-map-scope-cases.ts";
import {
  authenticateClassicMapScopeReference,
  captureClassicMapScopeReference,
  classicMapHash,
  readClassicMapScopeReference,
} from "./support/jsx-classic-map-scope-reference.ts";
import { captureAdditionalComponentPolicies } from "./support/jsx-component-reference-contract.ts";
import {
  neutralUseGroups,
  readNeutralUsePacketBytes,
} from "./support/jsx-frontend-neutral-use-cases.ts";

const frozen = readClassicMapScopeReference();
const fixture = new URL(
  "../_fixtures/differential/jsx/classic-map-scope-reference-20261203.json",
  import.meta.url,
);
function phase(id: string, mode: "production" | "development") {
  const row = frozen.cases.find((row) => row.id === id);
  assert(row, id);
  const initial = row.expected[mode][0];
  assert(
    initial !== null && typeof initial === "object" && "events" in initial && "html" in initial,
  );
  assert(
    Array.isArray(initial.events) && initial.events.every((value) => typeof value === "string"),
  );
  assert.equal(typeof initial.html, "string");
  return { events: initial.events as string[], html: initial.html as string };
}

test("sixteen exact original sources retain full code maps positions and128 complete phases", () => {
  assert.equal(frozen.cases.length, 16);
  assert.equal(new Set(frozen.cases.map((row) => row.id)).size, 16);
  assert.deepEqual(frozen.versions, { babel: "7.29.0", jsx: "2.0.1", vue: "3.6.0-rc.10" });
  assert.equal(frozen.providers["@babel/parser"]!.version, "7.29.13");
  for (const [index, row] of frozen.cases.entries()) {
    assert.equal(row.id, classicMapScopeInputs[index]!.id);
    assert.equal(row.source, classicMapScopeInputs[index]!.source);
    assert.equal(row.sourceSha256, classicMapHash(row.source));
    assert.equal(row.originalBase64, Buffer.from(row.source).toString("base64"));
    assert.deepEqual(row.map.sourcesContent, [row.source]);
    assert(row.reference.includes(".map("));
    const callbackType =
      row.id === "arrow-callback-retains-outer-arguments-control"
        ? "ArrowFunctionExpression"
        : "FunctionExpression";
    assert(
      row.positions.some((position) => position.type === callbackType),
      row.id,
    );
    for (const position of row.positions) {
      assert.equal(
        Buffer.from(row.source.slice(position.start, position.end)).toString("base64"),
        position.originalBase64,
      );
      assert.equal(Buffer.byteLength(row.source.slice(0, position.start)), position.byteStart);
      assert.equal(Buffer.byteLength(row.source.slice(0, position.end)), position.byteEnd);
    }
    for (const mode of ["production", "development"] as const) {
      assert.equal(row.expected[mode].length, 4);
      assert.deepEqual(
        row.expected[mode].map((value) => (value as { phase: string }).phase),
        ["initial", "tick-1", "tick-2", "unmount"],
      );
      const initial = phase(row.id, mode);
      assert(
        initial.events.some((event) => event.startsWith("raw:")),
        "raw VNode props and authored arrays retained",
      );
    }
  }
  const ownThis = frozen.cases.find((row) => row.id === "intrinsic-strict-own-this")!;
  assert(
    ownThis.source.includes("const render = new Factory();"),
    "own-this counterfactual must differ in strict ESM as well as the VM host",
  );
  const sparse = frozen.cases.find((row) => row.id === "sparse-holes-scope-free-broader-gap")!;
  assert(
    sparse.positions.some((position) => position.byteStart !== position.start),
    "astral original source distinguishes UTF8 bytes from UTF16 offsets",
  );
});

test("pinned Babel and both real Vue runtimes replay every original facet without projection", async () => {
  assert.equal(JSON.stringify(await captureClassicMapScopeReference()), JSON.stringify(frozen));
});

test("scope side effects and broader method/species/hole observations remain explicit", () => {
  for (const mode of ["production", "development"] as const) {
    assert(phase("intrinsic-own-arguments-index-and-array", mode).events.includes("arguments:0:2"));
    assert(phase("intrinsic-own-arguments-index-and-array", mode).events.includes("arguments:1:2"));
    assert(phase("intrinsic-strict-own-this", mode).events.includes("this:undefined"));
    assert(phase("intrinsic-named-self-over-outer-binding", mode).events.includes("self:callback"));
    assert(
      phase("intrinsic-own-new-target-inside-constructor", mode).events.includes(
        "new-target:undefined",
      ),
    );
    assert(
      phase("nested-arrow-captures-own-arguments-and-this", mode).events.includes(
        "arrow:1:undefined",
      ),
    );
    assert(
      phase("nested-arrow-captures-own-new-target-and-self", mode).events.includes(
        "arrow-target:undefined:callback",
      ),
    );
    assert(phase("nonsole-component-own-arguments", mode).events.includes("nonsole:1"));
    assert(
      phase("nested-regular-function-owns-arguments-control", mode).events.includes("inner:0"),
    );
    assert(
      phase("arrow-callback-retains-outer-arguments-control", mode).events.includes(
        "outer:lexical",
      ),
    );
    assert(
      phase("method-getter-preserves-this-and-callback-arguments", mode).events.includes(
        "callback:method:7",
      ),
    );
    assert(
      phase("method-getter-scope-free-broader-gap", mode).events.includes("scope-free:call:true"),
    );
    assert(phase("array-species-scope-free-broader-gap", mode).events.includes("species"));
    const sparse = phase("sparse-holes-scope-free-broader-gap", mode);
    assert(sparse.events.includes("visited:1") && sparse.events.includes("visited:3"));
    assert(!sparse.events.includes("visited:0") && !sparse.events.includes("visited:2"));
    const raw = sparse.events.find((event) => event.startsWith("raw:"))!;
    assert(
      raw.includes('"ownKeys":["1","3","length"]'),
      "holes are retained in the authored mapped array",
    );
  }
});

test("actual counterfactual scope extraction and densification change the complete reference traces", async () => {
  const mutations = [
    ["intrinsic-own-arguments-index-and-array", "function(value) {", "(value) => {"],
    ["intrinsic-strict-own-this", "function(value) {", "(value) => {"],
    ["intrinsic-named-self-over-outer-binding", "function callback(value) {", "(value) => {"],
    ["intrinsic-own-new-target-inside-constructor", "function(value) {", "(value) => {"],
    ["sparse-holes-scope-free-broader-gap", '[, "a", , "b"]', '[undefined, "a", undefined, "b"]'],
  ] as const;
  const inputs = mutations.map(([id, before, after]) => {
    const original = classicMapScopeInputs.find((row) => row.id === id)!;
    const source = original.source.replace(before, after);
    assert.notEqual(source, original.source);
    return { id, source };
  });
  const actual = await captureAdditionalComponentPolicies(inputs);
  assert.equal(actual.cases.length, mutations.length);
  for (const row of actual.cases) {
    const original = frozen.cases.find((original) => original.id === row.id)!;
    for (const mode of ["production", "development"] as const)
      assert.notDeepEqual(row.expected[mode], original.expected[mode], row.id);
  }
});

test("reference custody rejects altered source code props side effects warnings maps positions and order", () => {
  const bytes = fs.readFileSync(fixture);
  authenticateClassicMapScopeReference(bytes);
  const mutations: ((packet: typeof frozen) => void)[] = [
    (packet) => {
      packet.cases[0]!.source += " ";
    },
    (packet) => {
      packet.cases[0]!.reference += "\n";
    },
    (packet) => {
      packet.cases[0]!.expected.production[0] = { dropped: "raw props and effects" };
    },
    (packet) => {
      packet.cases[0]!.expected.development[0] = { warnings: ["changed"] };
    },
    (packet) => {
      packet.cases[0]!.map.sourcesContent = ["different source"];
    },
    (packet) => {
      packet.cases[0]!.positions[0]!.start += 1;
    },
    (packet) => {
      packet.cases.reverse();
    },
    (packet) => {
      packet.cases.pop();
    },
  ];
  for (const mutate of mutations) {
    const changed = structuredClone(frozen);
    mutate(changed);
    assert.throws(
      () => authenticateClassicMapScopeReference(Buffer.from(JSON.stringify(changed) + "\n")),
      /custody/,
    );
  }
  for (const group of neutralUseGroups)
    assert.equal(
      classicMapHash(readNeutralUsePacketBytes(group)),
      group.sha256,
      "all six historical references remain byte-identical",
    );
});
