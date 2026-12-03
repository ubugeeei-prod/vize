import assert from "node:assert/strict";
import { test } from "node:test";
import { noAllocationRegression, noInstructionRegression, packets, samePackets } from "./evidence.ts";
import { ids } from "./protocol.ts";
function fixture() {
  return ids.map(id => ({ id, source: "<script>original</script>", packet: id.startsWith("direct-") ? "Direct { rows: [], complete: true }" : "Editor(Ok(LiteralEditorProducts { version: 31 }))", allocationCalls: id === "direct-supported-0" ? 0 : 1, peakBytes: id === "direct-supported-0" ? 0 : 8, retainedBytes: id === "direct-supported-0" ? 0 : 8 }));
}
const encode = (rows: unknown[]) => Buffer.from(rows.map(row => JSON.stringify(row)).join("\n") + "\n");
test("all twenty complete packets include legitimate zero-allocation empty syntax", () => {
  const rows = packets(encode(fixture()), "allocations");
  samePackets(rows, rows); noAllocationRegression(rows, rows);
});
test("missing cases cannot qualify", () => assert.throws(() => packets(encode(fixture().slice(1)), "allocations")));
test("duplicate and reordered cases cannot qualify", () => {
  const rows = fixture(); const first = rows[0]; if (first === undefined) throw new Error("missing fixture"); rows[1] = first;
  assert.throws(() => packets(encode(rows), "allocations"));
});
test("extra trailing frames cannot qualify", () => assert.throws(() => packets(Buffer.concat([encode(fixture()), Buffer.from("\n")]), "allocations")));
test("unclosed final lines cannot qualify", () => assert.throws(() => packets(encode(fixture()).subarray(0, -1), "allocations")));
test("zero counters cannot masquerade as a nonempty original product", () => {
  const rows = fixture(), value = rows[1]; if (value === undefined) throw new Error("missing fixture"); value.allocationCalls = 0;
  assert.throws(() => packets(encode(rows), "allocations"));
});
test("unsafe integer metrics cannot qualify", () => {
  const rows = fixture(), value = rows[1]; if (value === undefined) throw new Error("missing fixture"); value.peakBytes = Number.MAX_SAFE_INTEGER + 1;
  assert.throws(() => packets(encode(rows), "allocations"));
});
test("empty placeholders cannot replace complete public packets", () => {
  const rows = fixture(), value = rows[1]; if (value === undefined) throw new Error("missing fixture"); value.packet = "";
  assert.throws(() => packets(encode(rows), "allocations"));
});
test("whole original source and public results are compared", () => {
  const a = packets(encode(fixture()), "allocations"), b = packets(encode(fixture()), "allocations"), value = b[1]; if (value === undefined) throw new Error("missing fixture"); value.source += "changed";
  assert.throws(() => samePackets(a, b));
});
test("allocation regressions cannot qualify", () => {
  const a = packets(encode(fixture()), "allocations"), b = packets(encode(fixture()), "allocations"), value = b[1]; if (value === undefined || value.allocationCalls === null) throw new Error("missing fixture"); value.allocationCalls++;
  assert.throws(() => noAllocationRegression(a, b));
});
test("live and peak regressions cannot qualify", () => {
  for (const key of ["retainedBytes", "peakBytes"] as const) {
    const a = packets(encode(fixture()), "allocations"), b = packets(encode(fixture()), "allocations"), value = b[1]; if (value === undefined || value[key] === null) throw new Error("missing fixture"); value[key]++;
    assert.throws(() => noAllocationRegression(a, b));
  }
});
test("instruction output cannot borrow native allocation fields", () => assert.throws(() => packets(encode(fixture()), "instructions")));
test("all three complete repeats participate in every instruction comparison", () => {
  const repeat = (value: number) => ids.map(() => value);
  noInstructionRegression([repeat(100), repeat(102), repeat(102)], [repeat(99), repeat(100), repeat(100)]);
  assert.throws(() => noInstructionRegression([repeat(100), repeat(102)], [repeat(99), repeat(100), repeat(100)]));
  assert.throws(() => noInstructionRegression([repeat(100), repeat(102), repeat(102)], [repeat(99), repeat(100)]));
  assert.throws(() => noInstructionRegression([repeat(100), repeat(102), repeat(102)], [repeat(99), repeat(100), repeat(100).slice(1)]));
  assert.throws(() => noInstructionRegression([repeat(100), repeat(102), repeat(102)], [repeat(99), repeat(0), repeat(100)]));
});
test("paired success and stable one-instruction increases cannot hide cross-repeat regressions", () => {
  const repeat = (value: number) => ids.map(() => value);
  assert.throws(() => noInstructionRegression([repeat(100), repeat(102), repeat(102)], [repeat(100), repeat(101), repeat(102)]));
  assert.throws(() => noInstructionRegression([repeat(100), repeat(100), repeat(100)], [repeat(101), repeat(101), repeat(101)]));
});
