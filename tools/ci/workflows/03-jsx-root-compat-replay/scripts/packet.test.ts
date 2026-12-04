/** Pure observer controls only; no addon is loaded by these tests. */
import assert from "node:assert/strict";
import test from "node:test";
import { captureOwnGraph } from "./packet.ts";

test("undefined, missing, null, own-key order and unknown fields remain distinct", () => {
  const full = {
    code: "module",
    map: undefined,
    errors: [],
    unknownFutureField: { value: undefined },
  };
  const absent = { code: "module", errors: [], unknownFutureField: { value: undefined } };
  const nullMap = { ...full, map: null };
  assert.notDeepEqual(captureOwnGraph(full), captureOwnGraph(absent));
  assert.notDeepEqual(captureOwnGraph(full), captureOwnGraph(nullMap));
  assert.notDeepEqual(
    captureOwnGraph(full),
    captureOwnGraph({
      map: undefined,
      code: "module",
      errors: [],
      unknownFutureField: { value: undefined },
    }),
  );
  assert.notDeepEqual(
    captureOwnGraph(full),
    captureOwnGraph({ ...full, unknownFutureField: { value: "lost" } }),
  );
  const graph = captureOwnGraph(full);
  assert.deepEqual(
    graph.nodes[0]?.ownKeys,
    ["code", "map", "errors", "unknownFutureField"].map((value) => ({ kind: "string", value })),
  );
  assert.deepEqual(JSON.parse(JSON.stringify(graph)), graph);
});

test("non-enumerable descriptors, symbol keys and array holes are retained", () => {
  const symbol = Symbol("future");
  const packet = { [symbol]: undefined };
  Object.defineProperty(packet, "hidden", {
    value: undefined,
    enumerable: false,
    writable: false,
    configurable: false,
  });
  const graph = captureOwnGraph(packet);
  assert.equal(graph.nodes[0]?.properties.length, 2);
  assert.notDeepEqual(graph, captureOwnGraph({ [symbol]: undefined }));
  assert.notDeepEqual(captureOwnGraph(new Array(1)), captureOwnGraph([undefined]));
  assert.notDeepEqual(captureOwnGraph(Symbol.iterator), captureOwnGraph(Symbol("Symbol.iterator")));
});

test("accessors are described without invocation and identity cycles are finite", () => {
  let invoked = false;
  const packet: Record<string, unknown> = {};
  Object.defineProperty(packet, "getter", {
    get() {
      invoked = true;
      return "must not run";
    },
  });
  packet.self = packet;
  const graph = captureOwnGraph(packet);
  assert.equal(invoked, false);
  assert.equal(graph.nodes[0]?.properties[0]?.kind, "accessor");
  assert.ok(graph.nodes.some((node) => node.kind === "function"));
  assert.deepEqual(JSON.parse(JSON.stringify(graph)), graph);
});

test("AggregateError errors/cause/message/stack are retained, including undefined cause", () => {
  const first = new Error("first", { cause: undefined });
  const aggregate = new AggregateError([first, undefined], "aggregate", { cause: first });
  const graph = captureOwnGraph(aggregate);
  const names = graph.nodes[0]?.ownKeys;
  assert.ok(names?.some((key) => key.kind === "string" && key.value === "errors"));
  assert.ok(names?.some((key) => key.kind === "string" && key.value === "cause"));
  assert.ok(names?.some((key) => key.kind === "string" && key.value === "message"));
  assert.ok(names?.some((key) => key.kind === "string" && key.value === "stack"));
  assert.deepEqual(JSON.parse(JSON.stringify(graph)), graph);
});
