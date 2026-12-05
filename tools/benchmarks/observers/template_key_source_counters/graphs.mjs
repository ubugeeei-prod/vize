import assert from "node:assert/strict";
import { createHash } from "node:crypto";

// Adapted prospectively from the other, still-unapproved LSP proposal:
// /tmp/vize-lsp-art-counter-proposal-20261205/tree/tools/benchmarks/observers/lsp_art_counters/graphs.mjs
// Original 9611B SHA2562572e1ddbb40299ab3d9097688dd4d4da0398931ca3b2458897254eac682adc1.
// No approval transfers. This parser neither reclassifies old failed runs nor executes a guest.
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const number = (text) => {
  assert.match(text, /^\d+$/u);
  return BigInt(text);
};
const positiveId = (value) => {
  const text = String(value);
  assert.match(text, /^[1-9]\d*$/u);
  return text;
};
function utf8(bytes) {
  assert(Buffer.isBuffer(bytes));
  const text = bytes.toString("utf8");
  assert(Buffer.from(text).equals(bytes), "valid UTF8 evidence required");
  return text;
}
function single(lines, key) {
  const rows = lines.filter((line) => line.startsWith(key + ":"));
  assert.equal(rows.length, 1, key + " must occur exactly once");
  return rows[0].slice(key.length + 1).trim();
}
const definition = (line) =>
  /^(ob|cob|fl|fi|fe|cfl|cfi|jfi|fn|cfn)=\((\d+)\)(?: (.+))?$/u.exec(line);
const namespace = (kind) =>
  ["fn", "cfn"].includes(kind) ? "function" : ["ob", "cob"].includes(kind) ? "object" : "file";
function position(token, previous) {
  if (token === "*") {
    assert(previous !== null, "missing position predecessor");
    return previous;
  }
  if (/^[+-]\d+$/u.test(token)) {
    assert(previous !== null, "missing relative predecessor");
    const result = previous + BigInt(token);
    assert(result >= 0n);
    return result;
  }
  assert.match(token, /^(?:0x[0-9a-fA-F]+|\d+)$/u);
  return BigInt(token);
}
const add = (map, key, amount) => map.set(key, (map.get(key) ?? 0n) + amount);
const physicalName = (name) => {
  assert.equal(typeof name, "string");
  const match = /^callgrind\.out\.([1-9]\d*)(?:\.([1-9]\d*))?(?:-(\d+))?$/u.exec(name);
  assert(match, "canonical graph basename required");
  return match;
};
function header(file) {
  const lines = utf8(file.bytes).split(/\r?\n/u);
  assert.equal(single(lines, "version"), "1");
  const creator = single(lines, "creator");
  assert.match(creator, /^callgrind-\d+\.\d+\.\d+$/u);
  assert.equal(single(lines, "positions"), "instr line");
  assert.equal(single(lines, "events"), "Ir");
  const pid = positiveId(single(lines, "pid"));
  const thread = positiveId(single(lines, "thread")),
    part = positiveId(single(lines, "part"));
  const summary = number(single(lines, "summary")),
    totals = number(single(lines, "totals"));
  assert.equal(summary, totals);
  const significant = lines.filter((line) => line.trim() && !line.startsWith("#"));
  assert(significant.at(-1).startsWith("totals:"), "complete terminal totals required");
  const firstDefinition = lines.findIndex((line) => definition(line));
  if (firstDefinition >= 0) {
    assert(
      lines.findIndex((line) => line.startsWith("summary:")) < firstDefinition,
      "summary precedes body",
    );
  } else {
    assert.equal(summary, 0n, "a nonzero thread must have a complete symbol/body section");
    assert(
      lines.every(
        (line) =>
          !line.trim() ||
          /^(?:#|version:|creator:|pid:|cmd:|part:|thread:|desc:|positions:|events:|summary:|totals:)/u.test(
            line,
          ),
      ),
      "a symbol-free zero thread cannot contain cost or association rows",
    );
  }
  return { file, lines, pid, thread, part, summary, creator, command: single(lines, "cmd") };
}

/** One recorded native process per arm; all graphs/logs must be accounted for. */
export function validateGraphSet(files, logs, expected) {
  assert.deepEqual(Object.keys(expected).sort(), ["pid", "parent_pid", "command", "arm"].sort());
  const pid = positiveId(expected.pid),
    parent = positiveId(expected.parent_pid);
  assert.notEqual(pid, parent, "native child cannot be its own parent");
  assert(["original", "selected"].includes(expected.arm));
  assert.equal(typeof expected.command, "string");
  assert(
    expected.command &&
      !/[\r\n]/u.test(expected.command) &&
      expected.command.trim() === expected.command,
  );
  assert(Array.isArray(files) && files.length > 0);
  const names = new Set();
  for (const file of files) {
    assert(Buffer.isBuffer(file.bytes));
    const match = physicalName(file.name);
    assert.equal(match[1], pid, "unaccounted process graph");
    assert(!names.has(file.name), "duplicate physical graph name");
    names.add(file.name);
  }
  const empty = files.filter((file) => file.bytes.length === 0);
  const graphs = files.filter((file) => file.bytes.length > 0).map(header);
  assert(graphs.length > 0, "empty-only set has no counter evidence");
  const symbols = new Map(),
    scopes = new Set();
  for (const graph of graphs) {
    assert.equal(graph.pid, pid);
    assert.equal(graph.command, expected.command);
    const match = physicalName(graph.file.name);
    assert.equal(BigInt(match[2] ?? "1"), BigInt(graph.part), "physical part scope");
    assert.equal(BigInt(match[3] ?? "1"), BigInt(graph.thread), "physical thread scope");
    const key = [pid, graph.thread, graph.part].join(":");
    assert(!scopes.has(key), "duplicate PID/thread/part");
    scopes.add(key);
    for (const line of graph.lines) {
      const found = definition(line);
      if (!found || found[3] === undefined) continue;
      const key = namespace(found[1]) + ":" + found[2],
        prior = symbols.get(key);
      assert(
        prior === undefined || prior === found[3],
        "conflicting process-global compressed symbol",
      );
      symbols.set(key, found[3]);
    }
  }
  const own = new Map(),
    calls = new Map(),
    threads = [];
  let total = 0n;
  for (const graph of graphs) {
    let owner = null,
      object = null,
      callee = null,
      calledObject = null,
      association = null,
      bodyStarted = false;
    const previous = [null, null];
    let sum = 0n;
    for (const line of graph.lines) {
      const found = definition(line);
      const isCost = /^(?:0x[0-9a-fA-F]+|[+-]?\d+|\*)(?:\s|$)/u.test(line);
      assert(!association || isCost, "call/jump must be followed immediately by its cost row");
      if (found) {
        bodyStarted = true;
        const key = namespace(found[1]) + ":" + found[2];
        assert(symbols.has(key), "unresolved process-global compressed symbol");
        if (found[1] === "fn") {
          owner = symbols.get(key);
          callee = calledObject = null;
        }
        if (found[1] === "ob") object = symbols.get(key);
        if (found[1] === "cfn") callee = symbols.get(key);
        if (found[1] === "cob") calledObject = symbols.get(key);
        continue;
      }
      if (/^(?:calls|jump|jcnd)=/u.test(line)) {
        assert(owner !== null && object !== null, "association has an owner and object");
        const match = /^(calls|jump|jcnd)=(\d+)(?:\/(\d+))?\s+(\S+)\s+(\S+)\s*$/u.exec(line);
        assert(match, "complete association count and instr/line target required");
        const count = number(match[2]);
        if (match[1] === "jcnd") {
          assert(match[3] !== undefined);
          assert(count <= number(match[3]));
        } else assert.equal(match[3], undefined);
        position(match[4], previous[0]);
        position(match[5], previous[1]);
        if (match[1] === "calls") assert(callee !== null, "call requires a resolved callee");
        association = { kind: match[1], count, callee, object: calledObject ?? object };
        continue;
      }
      if (!isCost) {
        assert(
          !line.trim() ||
            /^(?:#|version:|creator:|pid:|cmd:|part:|thread:|desc:|positions:|events:|summary:|totals:)/u.test(
              line,
            ),
          "unknown graph record",
        );
        assert(
          !bodyStarted || !line.trim() || line.startsWith("#") || line.startsWith("totals:"),
          "header metadata cannot interrupt a graph body",
        );
        continue;
      }
      assert(owner !== null && object !== null, "every cost has a function and object");
      const fields = line.trim().split(/\s+/u);
      assert(
        fields.length === 2 || fields.length === 3,
        "exact instr/line plus optional trailing zero Ir",
      );
      previous[0] = position(fields[0], previous[0]);
      previous[1] = position(fields[1], previous[1]);
      const cost = fields.length === 3 ? number(fields[2]) : 0n;
      if (association) {
        if (association.kind !== "calls")
          assert.equal(cost, 0n, "jump association cannot add self Ir");
        else {
          if (association.count === 0n)
            assert.equal(cost, 0n, "zero calls cannot attribute positive callee cost");
          const key = JSON.stringify([
            object,
            owner,
            previous[0].toString(),
            association.object,
            association.callee,
          ]);
          const value = calls.get(key) ?? { calls: 0n, inclusive_Ir: 0n };
          value.calls += association.count;
          value.inclusive_Ir += cost;
          calls.set(key, value);
        }
        association = null;
      } else {
        sum += cost;
        add(own, JSON.stringify([object, owner, previous[0].toString()]), cost);
      }
    }
    assert.equal(association, null, "dangling association");
    assert.equal(sum, graph.summary, "all body self Ir equals summary and totals");
    total += sum;
    threads.push({
      file: graph.file.name,
      pid,
      thread: graph.thread,
      part: graph.part,
      self_Ir: sum.toString(),
      summary_Ir: graph.summary.toString(),
      totals_Ir: sum.toString(),
      bytes: graph.file.bytes.length,
      sha256: sha(graph.file.bytes),
    });
  }
  assert(total > 0n);
  assert(Array.isArray(logs) && logs.length === 1, "exactly one actual process log");
  const log = logs[0];
  assert.equal(log.name, "valgrind.log." + pid);
  const text = utf8(log.bytes),
    lines = text.split(/\r?\n/u);
  assert(text.endsWith("\n"), "complete process log");
  for (const line of lines.filter(Boolean))
    assert(line.startsWith("==" + pid + "=="), "foreign or malformed process log line");
  const once = (pattern) => {
    const rows = [...text.matchAll(pattern)];
    assert.equal(rows.length, 1);
    return rows[0];
  };
  once(new RegExp(`^==${pid}== Callgrind, a call-graph generating cache profiler$`, "gmu"));
  const version = once(
    new RegExp(
      `^==${pid}== Using Valgrind-(\\d+\\.\\d+\\.\\d+) and LibVEX; rerun with -h for copyright info$`,
      "gmu",
    ),
  )[1];
  assert(
    graphs.every((graph) => graph.creator === "callgrind-" + version),
    "graph and actual tool log version agree",
  );
  assert.equal(
    lines.filter((line) => line.startsWith(`==${pid}== Command:`)).join("\n"),
    `==${pid}== Command: ${expected.command}`,
  );
  assert.equal(
    lines.filter((line) => line.startsWith(`==${pid}== Parent PID:`)).join("\n"),
    `==${pid}== Parent PID: ${parent}`,
  );
  once(new RegExp(`^==${pid}== Events    : Ir$`, "gmu"));
  assert.equal(number(once(new RegExp(`^==${pid}== Collected :\\s+(\\d+)\\s*$`, "gmu"))[1]), total);
  assert.equal(
    number(
      once(
        new RegExp(`^==${pid}== I   refs:\\s+((?:\\d+|[1-9]\\d{0,2}(?:,\\d{3})+))\\s*$`, "gmu"),
      )[1].replaceAll(",", ""),
    ),
    total,
  );
  const placeholders = empty.map((file) => {
    assert.equal(file.name, "callgrind.out." + pid, "only unsuffixed empty process base permitted");
    assert(
      graphs.some((graph) => /-\d+$/u.test(graph.file.name)),
      "empty base requires valid same-PID thread siblings",
    );
    return {
      file: file.name,
      pid,
      bytes: 0,
      sha256: sha(file.bytes),
      kind: "empty process base placeholder",
      counter_credit: false,
    };
  });
  return {
    arm: expected.arm,
    pid,
    parent_pid: parent,
    command: expected.command,
    whole_process_Ir: total.toString(),
    threads,
    placeholders,
    log: {
      file: log.name,
      bytes: log.bytes.length,
      sha256: sha(log.bytes),
      version,
      collected_Ir: total.toString(),
    },
    all_self_by_object_function_PC: Object.fromEntries(
      [...own].map(([key, value]) => [key, value.toString()]),
    ),
    call_edges: [...calls].map(([key, value]) => ({
      context: JSON.parse(key),
      calls: value.calls.toString(),
      inclusive_Ir: value.inclusive_Ir.toString(),
    })),
  };
}
