import assert from "node:assert/strict";
import test from "node:test";
import { cpuAffinityFromStatus, parseCpuList, validateHarnessTasks } from "./formatter-host.ts";

test("Linux affinity parser preserves exact allowed CPUs before harness reservation", () => {
  assert.deepEqual(parseCpuList("0-2,5,8-9"), [0, 1, 2, 5, 8, 9]);
  assert.deepEqual(
    cpuAffinityFromStatus("Name:\tnode\nCpus_allowed_list:\t4-6,9\nMems_allowed_list:\t0\n"),
    [4, 5, 6, 9],
  );
});
for (const value of ["", "1,1", "2-1", "0-2,2-3", "2,1", "-1", "1-65536", "1,,2", "1-2junk"])
  test(`invalid/ambiguous CPU mask is refused: ${JSON.stringify(value)}`, () =>
    assert.throws(() => parseCpuList(value)));
test("missing or duplicate actual affinity records are refused", () => {
  assert.throws(() => cpuAffinityFromStatus("Name:\tnode\n"));
  assert.throws(() => cpuAffinityFromStatus("Cpus_allowed_list: 0-3\nCpus_allowed_list: 0-3\n"));
});

test("every existing V8/libuv task must share the reserved harness CPU", () => {
  const task = (tid: string, mask: string) => ({ tid, status: `Cpus_allowed_list: ${mask}\n` });
  assert.doesNotThrow(() => validateHarnessTasks([task("101", "2"), task("102", "2")], 2));
  assert.throws(() => validateHarnessTasks([task("101", "2"), task("102", "0-7")], 2));
  assert.throws(() => validateHarnessTasks([task("101", "2"), task("101", "2")], 2));
  assert.throws(() => validateHarnessTasks([], 2));
});
