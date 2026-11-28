import assert from "node:assert/strict";
import test from "node:test";
import { assertRestored, normalizedCode, outputPackets } from "./dev-packets.ts";
import { compileFiles } from "./observer-types.ts";

test("restored client/SSR packet comparison checks full code and exact URL identity", () => {
  const original = outputPackets(
    ["/src/components/Item0.vue"],
    [
      {
        code: 'import { ref } from "/node_modules/.vite/deps/vue.js?v=aaa";\nexport const value = 1;',
      },
    ],
  );
  const restored = outputPackets(
    ["/src/components/Item0.vue"],
    [{ code: original[0].code.replace("?v=aaa", "?v=bbb") }],
  );
  assertRestored(restored, original);
  assert.equal(normalizedCode(original[0].code), normalizedCode(restored[0].code));
  assert.throws(
    () => assertRestored([{ ...restored[0], code: restored[0].code + " edited" }], original),
    /full transformed output/,
  );
  assert.throws(
    () => assertRestored([{ ...restored[0], url: "/src/components/Item1.vue" }], original),
    /full transformed output/,
  );
  assert.throws(
    () =>
      assertRestored(
        [{ ...restored[0], sha256: "unchanged-source-does-not-prove-output" }],
        original,
      ),
    /transformed hashes/,
  );
});

test("missing transformed module and changed non-Vue query are rejected", () => {
  assert.throws(() => outputPackets(["/src/app.ts"], [null]), /missing transformed output/);
  assert.throws(() => outputPackets(["/src/app.ts"], []), /every requested URL/);
  const original = outputPackets(["/src/app.ts"], [{ code: 'import "./other.js?v=aaa";' }]);
  const changed = outputPackets(["/src/app.ts"], [{ code: 'import "./other.js?v=bbb";' }]);
  assert.throws(() => assertRestored(changed, original), /full transformed output/);
});

test("Native compile file vectors retain exact batch and single paths", () => {
  assert.deepEqual(
    compileFiles(
      [{ path: "/src/components/Item0.vue" }, { path: "/src/components/Item1.vue" }],
      {},
    ),
    ["/src/components/Item0.vue", "/src/components/Item1.vue"],
  );
  assert.deepEqual(compileFiles("SFC source", { filename: "/src/components/Item0.vue" }), [
    "/src/components/Item0.vue",
  ]);
  assert.throws(() => compileFiles([{ filename: "/src/components/Item0.vue" }], {}), /batch input/);
  assert.throws(
    () => compileFiles("SFC source", { path: "/src/components/Item0.vue" }),
    /single compile/,
  );
});
