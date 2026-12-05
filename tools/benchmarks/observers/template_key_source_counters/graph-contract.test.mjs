import assert from "node:assert/strict";
import { test } from "node:test";
import { validateGraphSet } from "./graphs.mjs";

const BIG = 9007199254740993n;
const expected = {
  pid: 123,
  parent_pid: 41,
  command: "/retained/normal.elf exact-native-test",
  arm: "original",
};
const graph = (thread, cost, body) =>
  Buffer.from(
    `# callgrind format\nversion: 1\ncreator: callgrind-3.22.0\npid: 123\ncmd: ${expected.command}\npart: 1\nthread: ${thread}\n` +
      `desc: Program termination\npositions: instr line\nevents: Ir\nsummary: ${cost}\n\n${body}\ntotals: ${cost}\n`,
  );
function fixture() {
  const total = BIG + 17n;
  const files = [
    { name: "callgrind.out.123", bytes: Buffer.alloc(0) },
    {
      name: "callgrind.out.123-01",
      bytes: graph(
        1,
        BIG + 7n,
        "ob=(1) /retained/normal.elf\nfl=(1) ???\nfn=(1) main'caller-context\n" +
          `0x1000 1 ${BIG}\ncob=(1)\ncfl=(2) source.rs\ncfn=(2) callee'full-context\ncalls=2 0x2000 3\n* * 11\n` +
          "jfi=(2)\njcnd=1/2 +4 *\n* *\njump=1 0x1000 1\n* * 0\nfi=(2)\nfe=(1)\n+4 +1 7",
      ),
    },
    {
      name: "callgrind.out.123-02",
      bytes: graph(
        2,
        10,
        "ob=(1)\nfl=(2)\nfn=(2)\n0x2000 3 10\ncfn=(3) zero-callee\ncalls=0 0x3000 1\n* *\n+1 +0",
      ),
    },
  ];
  const logs = [
    {
      name: "valgrind.log.123",
      bytes: Buffer.from(
        "==123== Callgrind, a call-graph generating cache profiler\n" +
          "==123== Copyright (C) 2002-2017, and GNU GPL'd, by Josef Weidendorfer et al.\n" +
          "==123== Using Valgrind-3.22.0 and LibVEX; rerun with -h for copyright info\n" +
          `==123== Command: ${expected.command}\n==123== Parent PID: 41\n==123== \n` +
          `==123== Events    : Ir\n==123== Collected : ${total}\n==123== \n==123== I   refs: ${total}\n`,
      ),
    },
  ];
  return { files, logs, expected: { ...expected } };
}
function change(file, before, after) {
  const text = file.bytes.toString();
  assert(text.includes(before));
  file.bytes = Buffer.from(text.replace(before, after));
}
const reject = (mutate) => {
  const f = fixture();
  mutate(f);
  assert.throws(() => validateGraphSet(f.files, f.logs, f.expected));
};

test("one actual process,all shared-symbol thread graphs,BigInt self totals and placeholder custody", () => {
  const f = fixture(),
    result = validateGraphSet(f.files, f.logs, f.expected);
  assert.equal(result.whole_process_Ir, (BIG + 17n).toString());
  assert.equal(result.threads.length, 2);
  assert.equal(result.placeholders.length, 1);
  assert.equal(result.placeholders[0].bytes, 0);
  assert.equal(
    result.placeholders[0].sha256,
    "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  );
  assert.equal(result.placeholders[0].counter_credit, false);
  assert.equal(
    Object.values(result.all_self_by_object_function_PC).reduce((sum, n) => sum + BigInt(n), 0n),
    BIG + 17n,
  );
  assert(
    Object.keys(result.all_self_by_object_function_PC).some((key) =>
      key.includes("callee'full-context"),
    ),
  );
  assert(result.call_edges.some((edge) => edge.calls === "2" && edge.inclusive_Ir === "11"));
  assert(result.call_edges.some((edge) => edge.calls === "0" && edge.inclusive_Ir === "0"));
  assert.equal(result.log.collected_Ir, result.whole_process_Ir);
});

test("a complete zero-Ir idle thread is retained alongside positive siblings,without counter credit", () => {
  const f = fixture(),
    idle = { name: "callgrind.out.123-03", bytes: graph(3, 0, "") };
  f.files.push(idle);
  const result = validateGraphSet(f.files, f.logs, f.expected);
  assert.equal(result.whole_process_Ir, (BIG + 17n).toString());
  assert.equal(result.threads.length, 3);
  assert.equal(result.threads.find((row) => row.thread === "3").self_Ir, "0");
  assert.equal(result.placeholders.length, 1);
  for (const bytes of [
    graph(3, 1, ""),
    graph(3, 0, "0x1000 0 0"),
    graph(3, 0, "calls=0 0x1000 0"),
    graph(3, 0, "jump=0 0x1000 0"),
    graph(3, 0, "unknown=value"),
    Buffer.from(graph(3, 0, "").toString().split("totals:")[0]),
  ]) {
    const bad = fixture();
    bad.files.push({ name: idle.name, bytes });
    assert.throws(() => validateGraphSet(bad.files, bad.logs, bad.expected));
  }
  const zeroOnly = fixture();
  zeroOnly.files = [idle];
  assert.throws(() => validateGraphSet(zeroOnly.files, zeroOnly.logs, zeroOnly.expected));
});

test("all nonempty files processed;missing and forged body/header/footer/log costs reject", () => {
  reject((f) => f.files.pop());
  reject((f) => change(f.files[1], `0x1000 1 ${BIG}`, `0x1000 1 ${BIG + 1n}`));
  reject((f) => change(f.files[1], `summary: ${BIG + 7n}`, `summary: ${BIG + 8n}`));
  reject((f) => change(f.files[1], `totals: ${BIG + 7n}`, `totals: ${BIG + 8n}`));
  reject((f) => change(f.logs[0], `Collected : ${BIG + 17n}`, `Collected : ${BIG + 18n}`));
  reject((f) => change(f.logs[0], `I   refs: ${BIG + 17n}`, "I   refs: 2"));
  reject((f) => change(f.files[1], `0x1000 1 ${BIG}`, "0x1000 1 -1"));
  reject((f) => change(f.files[1], `0x1000 1 ${BIG}`, "0x1000 1 1 1"));
});

test("exact actual PID,parent,command,arm and canonical file scopes are mandatory", () => {
  reject((f) => {
    f.expected.pid = 124;
  });
  reject((f) => {
    f.expected.parent_pid = 42;
  });
  reject((f) => {
    f.expected.parent_pid = 123;
  });
  reject((f) => {
    f.expected.command += " extra";
  });
  reject((f) => {
    f.expected.arm = "native-lsp";
  });
  reject((f) => {
    f.expected.role = "native";
  });
  reject((f) => {
    f.expected.pid = "0123";
  });
  reject((f) => {
    f.files[1].name = "nested/callgrind.out.123-01";
  });
  reject((f) => {
    f.files[1].name = "callgrind.out.124-01";
  });
  reject((f) => change(f.files[1], "pid: 123", "pid: 124"));
  reject((f) => change(f.files[1], "thread: 1", "thread: 3"));
  reject((f) => change(f.files[1], "part: 1", "part: 2"));
  reject((f) => change(f.files[1], `cmd: ${expected.command}`, "cmd: other"));
});

test("duplicate physical names and normalized PID/thread/part aliases fail", () => {
  reject((f) => f.files.push({ ...f.files[1] }));
  reject((f) => f.files.push({ ...f.files[1], name: "callgrind.out.123-001" }));
  reject((f) => f.files.push({ ...f.files[1], name: "callgrind.out.123.1-01" }));
});

test("unsuffixed empty base is metadata only with valid samePIDthread siblings and actual Collected", () => {
  reject((f) => {
    f.files = [f.files[0]];
  });
  reject((f) => {
    f.files[0].name = "callgrind.out.123-03";
  });
  reject((f) => {
    f.files[0].name = "callgrind.out.124";
  });
  reject((f) => {
    f.files[0].name = "callgrind.out.123.2";
  });
  reject((f) => {
    f.files[1].bytes = Buffer.alloc(0);
  });
  reject((f) => {
    f.logs = [];
  });
  const f = fixture();
  f.files.shift();
  assert.equal(validateGraphSet(f.files, f.logs, f.expected).placeholders.length, 0);
});

test("header/truncation/unknown records and invalidUTF8 never receive graph credit", () => {
  for (const [before, after] of [
    ["events: Ir", "events: Ir Dr"],
    ["positions: instr line", "positions: line"],
    ["version: 1", "version: 2"],
    ["creator: callgrind-3.22.0", "creator: forged"],
    ["creator: callgrind-3.22.0", "creator: callgrind-3.22.1"],
    ["thread: 1", "thread: 1\nthread: 1"],
    ["summary:", "summary: 0\nsummary:"],
    ["fi=(2)", "unrecognized=9"],
    ["fi=(2)", "desc: forged midbody metadata"],
  ])
    reject((f) => change(f.files[1], before, after));
  reject((f) => {
    f.files[1].bytes = Buffer.concat([f.files[1].bytes, Buffer.from("0x1000 0 1\n")]);
  });
  reject((f) => {
    f.files[1].bytes = Buffer.from(f.files[1].bytes.toString().split("totals:")[0]);
  });
  reject((f) => {
    f.files[1].bytes = Buffer.concat([f.files[1].bytes, Buffer.from([255])]);
  });
});

test("compressed names are process-wide,fully resolved and cannot conflict across threads", () => {
  reject((f) => change(f.files[2], "fn=(2)", "fn=(2) conflicting-context"));
  reject((f) => change(f.files[2], "ob=(1)", "ob=(1) /substituted-object"));
  reject((f) => change(f.files[2], "fn=(2)", "fn=(999)"));
  reject((f) => change(f.files[2], "fl=(2)", "fl=(999)"));
  reject((f) => change(f.files[1], "cfn=(2) callee'full-context", "cfn=(999)"));
  reject((f) => change(f.files[2], "ob=(1)\n", ""));
  reject((f) => change(f.files[1], "fn=(1) main'caller-context\n", ""));
});

test("call/jump association grammar,targets,omittedzero and immediate cost ownership are strict", () => {
  for (const [before, after] of [
    ["cfn=(2) callee'full-context", "fl=(2)"],
    ["calls=2 0x2000 3", "calls=2 0x2000"],
    ["calls=2 0x2000 3", "calls=2 invalid 3"],
    ["jcnd=1/2 +4 *", "jcnd=3/2 +4 *"],
    ["jump=1 0x1000 1\n* * 0", "jump=1 0x1000 1\n* * 7"],
    ["calls=2 0x2000 3\n* * 11", "calls=2 0x2000 3\n\n* * 11"],
    ["calls=2 0x2000 3\n* * 11", "calls=2 0x2000 3\nfi=(2)\n* * 11"],
    ["jcnd=1/2 +4 *\n* *", "jcnd=1/2 +4 *\njump=1 0x1000 1\n* *"],
    [`0x1000 1 ${BIG}`, `* 1 ${BIG}`],
    ["+4 +1 7", "-99999 +1 7"],
  ])
    reject((f) => change(f.files[1], before, after));
  reject((f) => change(f.files[2], "totals: 10", "calls=1 0x3000 1\ntotals: 10"));
  reject((f) => change(f.files[2], "calls=0 0x3000 1\n* *", "calls=0 0x3000 1\n* * 1"));
});

test("exactly one complete actual process log binds PID,parent,command,events and Collected", () => {
  reject((f) => f.logs.push({ ...f.logs[0] }));
  reject((f) => f.logs.push({ ...f.logs[0], name: "valgrind.log.124" }));
  reject((f) => {
    f.logs[0].name = "valgrind.log.124";
  });
  for (const [before, after] of [
    ["Parent PID: 41", "Parent PID: 42"],
    ["Command: /retained", "Command: /other"],
    ["Events    : Ir", "Events    : Ir Dr"],
    ["==123== Collected :", "==123== Collected : 1\n==123== Collected :"],
    ["==123== Callgrind,", "==124== Callgrind,"],
  ])
    reject((f) => change(f.logs[0], before, after));
  reject((f) => {
    f.logs[0].bytes = f.logs[0].bytes.subarray(0, -1);
  });
  reject((f) =>
    change(
      f.logs[0],
      `I   refs: ${BIG + 17n}`,
      `I   refs: ${(BIG + 17n).toString().slice(0, 2)},,,${(BIG + 17n).toString().slice(2)}`,
    ),
  );
  reject((f) => {
    f.logs[0].bytes = Buffer.concat([f.logs[0].bytes, Buffer.from("==124== extra child\n")]);
  });
});
