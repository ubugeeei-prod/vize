import assert from "node:assert/strict";
import test from "node:test";
import { canonicalizeHmr, type ModuleGraphSnapshot } from "./hmr-packets.ts";
import { outputPackets, verifyOutputPacket } from "./dev-packets.ts";

const timestamp = 1795912345678;
const graph: ModuleGraphSnapshot = {
  requestedUrl: "/src/app.ts",
  url: "/src/app.ts",
  id: "/fixture/src/app.ts",
  importedModules: [
    {
      url: "/src/components/Item0.vue?vue&type=script",
      id: "\0vize:Item0.vue",
      lastHMRTimestamp: timestamp,
    },
  ],
};
const injected = "/src/components/Item0.vue?t=1795912345678&vue&type=script";
const original = "/src/components/Item0.vue?vue&type=script";

test("only authentic static import/export and dynamic import timestamps are canonicalized", () => {
  for (const code of [
    `import Item from "${injected}";`,
    `export { default } from '${injected}';`,
    `const item = import("${injected}");`,
  ]) {
    const actual = canonicalizeHmr(code, graph);
    assert.equal(actual.code, code.replace(injected, original));
    assert.deepEqual(actual.witnesses, [
      {
        specifier: injected,
        span: { start: code.indexOf(injected), end: code.indexOf(injected) + injected.length },
        canonicalSpecifier: original,
        canonicalUrl: original,
        dependencyUrl: original,
        id: "\0vize:Item0.vue",
        lastHMRTimestamp: timestamp,
      },
    ]);
  }
});

test("unknown graph, path and incorrect timestamps are rejected", () => {
  const code = `import Item from "${injected}";`;
  assert.throws(() => canonicalizeHmr(code), /requires.*graph snapshot/);
  assert.throws(
    () => canonicalizeHmr(code, { ...graph, importedModules: [] }),
    /exactly one imported graph dependency/,
  );
  assert.throws(
    () => canonicalizeHmr(code.replace("Item0", "Item1"), graph),
    /exactly one imported graph dependency/,
  );
  assert.throws(
    () => canonicalizeHmr(code.replace("1795912345678", "1795912345679"), graph),
    /differs.*graph dependency/,
  );
  assert.throws(
    () => canonicalizeHmr(code.replace("1795912345678", "123"), graph),
    /exactly 13 digits/,
  );
  assert.throws(
    () => canonicalizeHmr(code.replace("?t=", "?t=1795912345678&t="), graph),
    /ambiguous HMR/,
  );
});

test("non-import strings, comments and unrelated query bytes stay exact", () => {
  const data = `const user = "${injected}"; // import "${injected}";\nconst template = \`${injected}\`;`;
  assert.deepEqual(canonicalizeHmr(data), { code: data, witnesses: [] });
  const code = `import Item from "/src/components/Item0.vue?user=keep&t=1795912345678&vue&type=script&";`;
  const dep = {
    ...graph.importedModules[0],
    url: "/src/components/Item0.vue?user=keep&vue&type=script",
  };
  const result = canonicalizeHmr(code, { ...graph, importedModules: [dep] });
  assert.equal(result.code, code.replace("&t=1795912345678", ""));
  assert.ok(result.code.includes("?user=keep&vue&type=script&"));
});

test("Vite import-query removal and wrapped virtual ID lookup authenticate graph identity", () => {
  const code =
    'export { value } from "/@id/__x00__vize:Item0.vue?t=1795912345678&import&user=keep";';
  const imported = {
    url: "\0vize:Item0.vue?user=keep",
    id: "\0vize:Item0.vue",
    lastHMRTimestamp: timestamp,
  };
  const result = canonicalizeHmr(code, { ...graph, importedModules: [imported] });
  assert.equal(result.code, code.replace("?t=1795912345678&", "?"));
  assert.equal(result.witnesses[0].canonicalUrl, imported.url);
});

test("receipt replay rejects canonical body, witness, graph and raw code mutations", () => {
  const packet = outputPackets(
    [graph.url],
    [{ code: `import Item from "${injected}";` }],
    [graph],
  )[0];
  verifyOutputPacket(packet);
  assert.throws(
    () => verifyOutputPacket({ ...packet, canonicalCode: packet.canonicalCode + " changed" }),
    /canonical code differs/,
  );
  assert.throws(() => verifyOutputPacket({ ...packet, hmrWitnesses: [] }), /HMR witnesses differ/);
  assert.throws(
    () => verifyOutputPacket({ ...packet, graph: { ...graph, importedModules: [] } }),
    /exactly one imported graph dependency/,
  );
  assert.throws(
    () =>
      verifyOutputPacket({
        ...packet,
        code: packet.code.replace("1795912345678", "1795912345679"),
      }),
    /differs.*graph dependency/,
  );
  assert.throws(
    () => verifyOutputPacket({ ...packet, graph: { ...graph, requestedUrl: "/src/other.ts" } }),
    /requested URL differs/,
  );
});

test("the requested URL stays bound when Vite reuses a graph node with another URL", () => {
  const reused = { ...graph, requestedUrl: "/src/alias-app.ts", url: "\0vize:existing-app" };
  const packet = outputPackets(
    [reused.requestedUrl],
    [{ code: `import Item from "${injected}";` }],
    [reused],
  )[0];
  verifyOutputPacket(packet);
  assert.equal(packet.graph?.requestedUrl, "/src/alias-app.ts");
  assert.equal(packet.graph?.url, "\0vize:existing-app");
});
