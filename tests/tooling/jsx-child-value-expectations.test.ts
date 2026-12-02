import assert from "node:assert/strict";
import { test } from "node:test";
import { expectation } from "./jsx-vapor-oracle/inventory.ts";

test("Babel shares matching VDOM fields while each explicit reference stays authoritative", () => {
  const spec = {
    expectedText: ["Vapor"],
    expectedVdomText: ["VDOM"],
    expectedBabelDom: ["independent Babel"],
    expectedVdomDom: ["VDOM DOM"],
    expectedDom: ["Vapor DOM"],
  };
  assert.deepEqual(expectation(spec, "Babel", "text"), ["VDOM"]);
  assert.deepEqual(expectation(spec, "Babel", "dom"), ["independent Babel"]);
  assert.deepEqual(expectation(spec, "Vdom", "dom"), ["VDOM DOM"]);
  assert.deepEqual(expectation(spec, "Reference", "text"), ["Vapor"]);
  assert.deepEqual(expectation(spec, "", "text"), ["Vapor"]);
  assert.equal(expectation(spec, "Babel", "events"), undefined);
});
