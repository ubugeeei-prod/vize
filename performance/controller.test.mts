/** Pure controller binding controls: no file verification, import of actual parser, or process. */
import assert from "node:assert/strict";
import test from "node:test";
import { INVOCATIONS, SCHEDULE, guestArgv, guestEnvironment } from "../tools/plan.mts";
import { cpuIdentity, invocationBuildId, parseVerifyArguments, pinnedArgv, validateCpuAffinity, validateOutputPath } from "./controller.mts";

const args = ["--protocol", "/input/protocol.json", "--manifest", "/input/manifest.json", "--images-root", "/input/images", "--parser", "/input/parser.mjs", "--output", "/future/evidence", "--cpu", "2"];
test("CLI defaults to verify-only and has no execution/approval/repetition/mode option", () => {
  const expected = { protocol: "/input/protocol.json", manifest: "/input/manifest.json", images_root: "/input/images", parser: "/input/parser.mjs", output: "/future/evidence", cpu: 2 };
  assert.deepEqual(parseVerifyArguments(args), expected); assert.deepEqual(parseVerifyArguments(["--verify-only", ...args]), expected);
  for (const forbidden of ["--execute", "--approval", "--time", "--instruction", "--repeat", "--cpu"]) assert.throws(() => parseVerifyArguments([...args, forbidden, "1"]), /rejects/);
  assert.throws(() => parseVerifyArguments([...args.slice(0, -1), "02"]), /CPU integer/);
  assert.throws(() => parseVerifyArguments(["--verify-only", "--verify-only", ...args]), /duplicate/);
});
test("output ownership uses observed canonical parent and rejects alias traversal before writes", () => {
  const owners = ["/immutable/parser-owner", "/immutable/images", "/immutable/driver"];
  assert.equal(validateOutputPath("/safe/parent/new-output", "/safe/parent", owners), "/safe/parent/new-output");
  for (const owner of owners) {
    assert.throws(() => validateOutputPath("/tmp/alias/new-output", owner, owners), /alias|canonical parent/);
    assert.throws(() => validateOutputPath(`${owner}/new-output`, owner, owners), /immutable/);
  }
  assert.throws(() => validateOutputPath("/tmp/l3-owner-perf/output", "/tmp/l3-owner-perf", owners), /guest/);
  assert.throws(() => validateOutputPath("/safe/parent/new-output", "/safe/other", owners), /canonical parent/);
});
test("all408 frozen invocations map to exact12 feature images; A1/A2 share the B native image", () => {
  assert.equal(INVOCATIONS.length, 408); assert.equal(SCHEDULE.length, 31);
  const ids = new Set(INVOCATIONS.map(invocationBuildId)); assert.equal(ids.size, 12);
  for (const invocation of INVOCATIONS) {
    const id = invocationBuildId(invocation);
    if (invocation.label === "A1" || invocation.label === "A2") assert.equal(id, `${invocation.packet}-B-native`);
    assert.equal(id.endsWith("instruction"), invocation.mode === "instruction");
  }
  for (const packet of ["D", "S", "Q"]) {
    const rows = INVOCATIONS.filter(row => row.packet === packet);
    assert.equal(rows.filter(row => row.mode === "time").length, 124);
    assert.equal(rows.filter(row => row.mode === "observe").length, 6);
    assert.equal(rows.filter(row => row.mode === "instruction").length, 6);
  }
});
test("taskset wrapper preserves every frozen guest argv and ordered environment", () => {
  for (const invocation of INVOCATIONS) {
    assert.deepEqual(pinnedArgv(invocation, 2), ["/usr/bin/taskset", "--cpu-list", "2", ...guestArgv(invocation.packet, invocation.mode)]);
    const env = guestEnvironment(invocation.mode);
    assert.deepEqual(Object.keys(env), invocation.mode === "instruction" ? ["PATH", "LANG", "LC_ALL", "VIZE_INSTRUCTION_COUNTS", "GLIBC_TUNABLES"] : ["PATH", "LANG", "LC_ALL"]);
  }
});
test("CPU must be the actual lowest allowed before first request, never a favorable included CPU", () => {
  const status = "Name:\tsynthetic\nVmRSS:\t123 kB\nCpus_allowed_list:\t2,4-6\n";
  assert.deepEqual(validateCpuAffinity(2, status).allowed, [2, 4, 5, 6]);
  assert.throws(() => validateCpuAffinity(4, status), /lowest actual/);
  assert.throws(() => validateCpuAffinity(2, status.replace("2,4-6", "1-6")), /lowest actual/);
  assert.throws(() => validateCpuAffinity(2, status + "Cpus_allowed_list:\t2\n"), /one real/);
});
test("CPU identity compares stable actual hardware fields while retaining dynamic raw source separately", () => {
  const source = "processor : 2\nvendor_id : syntheticVendor\ncpu family : 25\nmodel : 1\nmodel name : syntheticCPU\nstepping : 1\nmicrocode : 0x1\nflags : one two\ncpu MHz : 1000.0\n";
  assert.deepEqual(cpuIdentity(2, source), cpuIdentity(2, source.replace("1000.0", "2000.0")));
  assert.notDeepEqual(cpuIdentity(2, source), cpuIdentity(2, source.replace("0x1", "0x2")));
  assert.throws(() => cpuIdentity(3, source), /selected CPU/);
  assert.throws(() => cpuIdentity(2, source.replace("vendor_id : syntheticVendor\n", "")), /identity vendor_id/);
});
