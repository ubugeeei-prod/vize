import assert from "node:assert/strict";
import { test } from "node:test";
import { authenticateDumpOwnership } from "./patina-callgrind-process.ts";
import type { ProcessDump, ProcessTrace } from "./patina-callgrind-process.ts";

const argv = ["/usr/bin/valgrind", "--tool=callgrind", "/tmp/fixed-bench"];
function primary(child = true): ProcessTrace {
  return { pid: 101, text: [
    `1.000000 execve("/usr/bin/valgrind", ${JSON.stringify(argv).replaceAll(",", ", ")}, 0xabc /* 8 vars */) = 0`,
    `1.010000 execve("/usr/bin/valgrind.bin", ${JSON.stringify(["/usr/bin/valgrind.bin", ...argv.slice(1)]).replaceAll(",", ", ")}, 0xabc /* 11 vars */) = 0`,
    `1.020000 execve("/usr/libexec/valgrind/callgrind-amd64-linux", ${JSON.stringify(["/usr/bin/valgrind.bin", ...argv.slice(1)]).replaceAll(",", ", ")}, 0xabc /* 12 vars */) = 0`,
    ...(child ? ["1.100000 clone(child_stack=NULL, flags=SIGCHLD) = 102"] : []),
    "2.000000 exit_group(0) = ?", "2.000001 +++ exited with 0 +++", "",
  ].join("\n") };
}
function installedQuery(): ProcessTrace {
  return { pid: 102, text: [
    '1.200000 execve("/usr/bin/gnuplot", ["gnuplot", "--version"], 0xabc /* 8 vars */) = 0',
    "1.400000 exit_group(0) = ?", "1.400001 +++ exited with 0 +++", "",
  ].join("\n") };
}
const dumps: ProcessDump[] = [
  { file: "raw.101.1", pid: 101, namedId: "original_case" },
  { file: "raw.101", pid: 101, namedId: null },
  { file: "raw.102", pid: 102, namedId: null },
];

test("only the primary zero dump is admitted without auxiliary traces", () => {
  const receipt = authenticateDumpOwnership([primary(false)], dumps.slice(0, 2), argv, 101);
  assert.equal(receipt.primaryPid, 101); assert.deepEqual(receipt.auxiliary, []);
});
test("an installed exact Criterion gnuplot query is bound by modeled fork/exec/exit receipts", () => {
  const receipt = authenticateDumpOwnership([primary(), installedQuery()], dumps, argv, 101);
  assert.deepEqual(receipt.auxiliary, [{ pid: 102, parentPid: 101, exit: 0, execs: ["/usr/bin/gnuplot"], dumps: ["raw.102"] }]);
});
test("a successful exact version query may exec outside Callgrind without a child dump", () => {
  const child = { pid: 102, text: '1.200000 execve("/usr/bin/gnuplot", ["gnuplot", "--version"], 0xabc /* 8 vars */) = 0\n1.400000 exit_group(0) = ?\n1.400001 +++ exited with 0 +++\n' };
  assert.equal(authenticateDumpOwnership([primary(), child], dumps.slice(0, 2), argv, 101).auxiliary[0]?.exit, 0);
});
test("strace unfinished/resumed creation is preserved rather than discarded", () => {
  const root = primary(); root.text = root.text.replace("clone(child_stack=NULL, flags=SIGCHLD) = 102", "clone(child_stack=NULL, flags=SIGCHLD <unfinished ...>\n1.100001 <... clone resumed>) = 102");
  assert.equal(authenticateDumpOwnership([root, installedQuery()], dumps, argv, 101).auxiliary[0]?.pid, 102);
});

const refuse = (traces: ProcessTrace[], inputDumps = dumps, inputArgv = argv, pid = 101): void => {
  assert.throws(() => authenticateDumpOwnership(traces, inputDumps, inputArgv, pid));
};
test("an unknown zero dump cannot be excused by a known primary", () => refuse([primary(), installedQuery()], [...dumps, { file: "raw.999", pid: 999, namedId: null }]));
test("missing auxiliary fork receipt refuses", () => refuse([primary(false), installedQuery()]));
test("a child of an unrelated process refuses", () => { const root = primary(); root.text = root.text.replace("= 102", "= 999"); refuse([root, installedQuery()]); });
test("a differently named executable cannot borrow the GNU attribution", () => { const child = installedQuery(); child.text = child.text.replaceAll("gnuplot", "cargo"); refuse([primary(), child]); });
test("different version arguments refuse", () => { const child = installedQuery(); child.text = child.text.replaceAll("--version", "--help"); refuse([primary(), child]); });
test("a successful version exec with a nonzero exit refuses", () => { const child = installedQuery(); child.text = child.text.replace("exit_group(0)", "exit_group(17)").replace("exited with 0", "exited with 17"); refuse([primary(), child]); });
test("a child named measured window refuses", () => refuse([primary(), installedQuery()], dumps.map((dump) => dump.pid === 102 ? { ...dump, namedId: "original_case" } : dump)));
test("duplicate auxiliary zero dumps refuse", () => refuse([primary(), installedQuery()], [...dumps, { file: "raw.102.2", pid: 102, namedId: null }]));
test("a primary without its own zero dump refuses", () => refuse([primary(), installedQuery()], dumps.filter((dump) => dump.file !== "raw.101")));
test("missing, truncated and signalled traces refuse", () => {
  refuse([primary()]);
  const truncated = installedQuery(); truncated.text = truncated.text.trimEnd(); refuse([primary(), truncated]);
  const signal = installedQuery(); signal.text = signal.text.replace("+++ exited with 0 +++", "+++ killed by SIGKILL +++"); refuse([primary(), signal]);
});
test("wrong primary argv and PID refuse", () => {
  refuse([primary(), installedQuery()], dumps, [...argv, "--other"]);
  refuse([primary(), installedQuery()], dumps, argv, 999);
});
test("an execveat or truncated argv cannot evade exact exec attribution", () => {
  const other = installedQuery(); other.text = other.text.replace("execve(", "execveat("); refuse([primary(), other]);
  const short = installedQuery(); short.text = short.text.replace('["gnuplot", "--version"]', '["gnuplot", "--version", ...]'); refuse([primary(), short]);
});
test("kernel-invisible or failed exec attempts cannot be inferred from child exit127", () => {
  const invisible = { pid: 102, text: "1.400000 exit_group(127) = ?\n1.400001 +++ exited with 127 +++\n" };
  refuse([primary(), invisible]);
  const failed = installedQuery(); failed.text = failed.text.replace(") = 0\n", ") = -1 ENOENT (No such file or directory)\n").replace("exit_group(0)", "exit_group(127)").replace("exited with 0", "exited with 127"); refuse([primary(), failed]);
});
test("unknown, extra or changed primary execs refuse", () => {
  const unknown = primary(); unknown.text = unknown.text.replace("/usr/libexec/valgrind/callgrind-amd64-linux", "/tmp/unknown"); refuse([unknown, installedQuery()]);
  const extra = primary(); extra.text = extra.text.replace("2.000000 exit_group", '1.900000 execve("/bin/true", ["true"], 0xabc /* 8 vars */) = 0\n2.000000 exit_group'); refuse([extra, installedQuery()]);
  const wrongArgv = primary(); wrongArgv.text = wrongArgv.text.replace('"--tool=callgrind", "/tmp/fixed-bench"], 0xabc /* 12 vars */', '"--tool=callgrind", "/tmp/other-bench"], 0xabc /* 12 vars */'); refuse([wrongArgv, installedQuery()]);
});
