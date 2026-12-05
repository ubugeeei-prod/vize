import assert from "node:assert/strict";
import { test } from "node:test";
import { bindDump, directExecution, interpretedExecution } from "./execution-proof.ts";

const guest = "/evidence/active/probe",
  engine = "/usr/libexec/valgrind/callgrind-amd64-linux";
const args = [
  "--exact",
  "observe_default_scss_cost",
  "--ignored",
  "--test-threads=1",
  "--nocapture",
];
const exec = (pid: number, program: string, argv: string[]) =>
  `${pid} execve(${JSON.stringify(program)}, ${JSON.stringify(argv)}, 0x1234 /* 6 vars */) = 0`;

test("direct execution requires the successful actual image and complete argv", () => {
  const raw = exec(23, guest, [guest, ...args]);
  assert.equal(directExecution(raw, guest, args).pid, 23);
  for (const bad of [
    "",
    raw.replace("= 0", "= -1 ENOENT"),
    exec(23, "/foreign", [guest, ...args]),
    exec(23, guest, [guest, "--list"]),
    raw + "\n" + raw,
  ])
    assert.throws(() => directExecution(bad, guest, args));
});

test("interpreted guest needs the authenticated engine and each actual dump PID/cmd", () => {
  const raw = exec(37, engine, [engine, "--tool=callgrind", guest, ...args]);
  const actual = interpretedExecution(raw, engine, guest, args);
  const dump = `pid: 37\ncmd:  ${[guest, ...args].join(" ")}\n`;
  bindDump(dump, actual, guest, args);
  for (const bad of [
    dump.replace("37", "38"),
    dump.replace(guest, "/foreign/probe"),
    dump.replace("--ignored", "--list"),
    dump + "pid: 37\n",
    "cmd: /foreign\n",
  ])
    assert.throws(() => bindDump(bad, actual, guest, args));
  assert.throws(() =>
    interpretedExecution(raw.replace(engine, "/foreign/engine"), engine, guest, args),
  );
  assert.throws(() =>
    interpretedExecution(
      exec(37, engine, [engine, "/foreign/guest", ...args]),
      engine,
      guest,
      args,
    ),
  );
});
