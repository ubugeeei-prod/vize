import assert from "node:assert/strict";
import { sha } from "./common.mjs";
import { containingRange } from "./go_ranges.mjs";

const number = (text) => {
  assert.match(text, /^\d+$/u);
  return BigInt(text);
};
function single(lines, key) {
  const rows = lines.filter((line) => line.startsWith(key + ":"));
  assert.equal(rows.length, 1, key + " occurs exactly once");
  return rows[0].slice(key.length + 1).trim();
}
function header(file) {
  const text = file.bytes.toString("utf8");
  assert(Buffer.from(text).equals(file.bytes), "valid graph UTF8");
  const lines = text.split(/\r?\n/u);
  assert.equal(single(lines, "version"), "1");
  assert.match(single(lines, "creator"), /^callgrind-/u);
  assert.equal(single(lines, "positions"), "instr line");
  assert.equal(single(lines, "events"), "Ir");
  const pid = single(lines, "pid"), thread = single(lines, "thread"), part = single(lines, "part");
  for (const value of [pid, thread, part]) assert(number(value) > 0n);
  const summary = number(single(lines, "summary"));
  const totals = number(single(lines, "totals"));
  assert.equal(summary, totals);
  return { file: file.name, lines, pid, thread, part, summary, command: single(lines, "cmd") };
}
function symbolNamespace(kind) {
  if (["fn", "cfn"].includes(kind)) return "function";
  if (["ob", "cob"].includes(kind)) return "object";
  return "file";
}
function definition(line) {
  return /^(ob|cob|fl|fi|fe|jfi|cfl|cfi|fn|cfn)=\((\d+)\)(?: (.+))?$/u.exec(line);
}
function position(token, previous) {
  if (token === "*") {
    assert(previous !== null, "relative position requires a predecessor");
    return previous;
  }
  if (/^[+-]\d+$/u.test(token)) {
    assert(previous !== null);
    const result = previous + BigInt(token);
    assert(result >= 0n);
    return result;
  }
  assert.match(token, /^(?:0x[0-9a-fA-F]+|\d+)$/u);
  return BigInt(token);
}
function add(map, key, amount) { map.set(key, (map.get(key) ?? 0n) + amount); }

// Inspect all nonempty files in a process before resolving compressed names:
// Callgrind shares those numeric namespaces across its thread files.
function validateGraphSet(files, logs, expected, nativeRanges, rootOnly = false) {
  assert(files.length > 0 && expected.length === (rootOnly ? 1 : 2));
  const names = new Set();
  for (const file of files) {
    assert(!names.has(file.name), "duplicate physical graph name");
    names.add(file.name);
    assert(Buffer.isBuffer(file.bytes));
    assert.match(file.name, /^callgrind\.out\.\d+(?:(?:\.\d+)?-\d+|\.\d+)?$/u);
  }
  const empty = files.filter((file) => file.bytes.length === 0);
  const graphs = files.filter((file) => file.bytes.length > 0).map(header);
  assert(graphs.length > 0, "empty placeholders provide no graph credit");
  const processes = new Map(), scopes = new Set();
  for (const graph of graphs) {
    const physicalName = /^callgrind\.out\.(\d+)(?:\.(\d+))?(?:-(\d+))?$/u.exec(graph.file);
    assert(physicalName);
    assert.equal(physicalName[1], graph.pid);
    if (physicalName[2]) assert.equal(BigInt(physicalName[2]), BigInt(graph.part));
    if (physicalName[3]) assert.equal(BigInt(physicalName[3]), BigInt(graph.thread));
    const scope = [graph.pid, graph.thread, graph.part].join(":");
    assert(!scopes.has(scope), "duplicate PID/thread/part");
    scopes.add(scope);
    let process = processes.get(graph.pid);
    if (!process) {
      const guest = expected.find((row) => row.command === graph.command);
      assert(guest, "graph command is not one of the two exact guest invocations");
      assert.equal(String(guest.pid), graph.pid);
      process = { ...guest, graphs: [], symbols: new Map(), summary: 0n, own: new Map(), native: new Map(), nativeByName: new Map(), nativeUnknown: new Map() };
      processes.set(graph.pid, process);
    }
    assert.equal(process.command, graph.command);
    process.graphs.push(graph);
    process.summary += graph.summary;
    for (const line of graph.lines) {
      const found = definition(line);
      if (!found || found[3] === undefined) continue;
      const key = symbolNamespace(found[1]) + ":" + found[2];
      const prior = process.symbols.get(key);
      assert(prior === undefined || prior === found[3], "conflicting process-global symbol");
      process.symbols.set(key, found[3]);
    }
  }
  assert.equal(processes.size, expected.length, "exact counted process set");
  assert.deepEqual([...processes.values()].map((p) => p.role).sort(), rootOnly ? ["cli"] : ["cli", "native"]);
  assert.equal(logs.length, expected.length, "one exact log per counted process");
  assert.equal(new Set(logs.map((row) => row.name)).size, expected.length);
  assert.deepEqual(logs.map((row) => {
    const match = /^valgrind\.log\.(\d+)$/u.exec(row.name);
    assert(match);
    return match[1];
  }).sort(), [...processes.keys()].sort());
  const threads = [];
  for (const process of processes.values()) {
    for (const graph of process.graphs) {
      let owner = null, object = null, association = null;
      const previous = [null, null];
      let sum = 0n;
      for (const line of graph.lines) {
        const found = definition(line);
        if (found) {
          assert.equal(association, null, "association must immediately reach its cost row");
          const key = symbolNamespace(found[1]) + ":" + found[2];
          assert(process.symbols.has(key), "unresolved shared symbol");
          if (found[1] === "fn") owner = process.symbols.get(key);
          if (found[1] === "ob") object = process.symbols.get(key);
          continue;
        }
        if (/^calls=/u.test(line)) {
          assert.equal(association, null);
          assert.match(line, /^calls=\d+\s+(?:0x[0-9a-fA-F]+|[+-]?\d+|\*)\s+(?:[+-]?\d+|\*)\s*$/u);
          association = "call";
          continue;
        }
        if (/^(?:jcnd|jump)=/u.test(line)) {
          assert.equal(association, null);
          const jump = /^jump=(\d+)\s+(?:0x[0-9a-fA-F]+|[+-]?\d+|\*)\s+(?:[+-]?\d+|\*)\s*$/u.exec(line);
          const conditional = /^jcnd=(\d+)\/(\d+)\s+(?:0x[0-9a-fA-F]+|[+-]?\d+|\*)\s+(?:[+-]?\d+|\*)\s*$/u.exec(line);
          assert(jump || conditional, "exact jump target positions required");
          if (conditional) assert(BigInt(conditional[1]) <= BigInt(conditional[2]));
          association = "jump";
          continue;
        }
        if (!/^(?:0x[0-9a-fA-F]+|[+-]?\d+|\*)(?:\s|$)/u.test(line)) {
          assert(!association || line.trim() === "", "association must be followed by its cost row");
          assert(line.trim() === "" || /^(?:#|version:|creator:|pid:|cmd:|part:|thread:|desc:|positions:|events:|summary:|totals:)/u.test(line), "unknown graph record");
          continue;
        }
        const fields = line.trim().split(/\s+/u);
        assert(fields.length === 3 || (fields.length === 2 && association === "jump"), "exact instr/line/Ir row");
        previous[0] = position(fields[0], previous[0]);
        previous[1] = position(fields[1], previous[1]);
        const cost = fields.length === 3 ? number(fields[2]) : 0n;
        if (association) {
          if (association === "jump") assert.equal(cost, 0n, "jump association has no self Ir");
          association = null;
          continue;
        }
        assert(owner !== null && object !== null, "cost row has a function and object");
        sum += cost;
        add(process.own, object + "\n" + previous[0].toString(), cost);
        if (process.role === "native" && object === process.image) {
          assert(previous[0] <= BigInt(Number.MAX_SAFE_INTEGER));
          const range = containingRange(nativeRanges, Number(previous[0]));
          if (range) {
            const key = range.start + ":" + range.end;
            let row = process.native.get(key);
            if (!row) { row = { ...range, Ir: 0n }; process.native.set(key, row); }
            row.Ir += cost;
            add(process.nativeByName, range.name, cost);
          } else add(process.nativeUnknown, "0x" + previous[0].toString(16), cost);
        }
      }
      assert.equal(association, null, "incomplete call/jump association");
      assert.equal(sum, graph.summary, "body self Ir equals header summary and footer totals");
      threads.push({
        file: graph.file, pid: graph.pid, thread: graph.thread, part: graph.part,
        self_Ir: sum.toString(), summary_Ir: graph.summary.toString(),
        bytes: files.find((row) => row.name === graph.file).bytes.length,
        sha256: sha(files.find((row) => row.name === graph.file).bytes),
      });
    }
    const log = logs.find((row) => row.name === "valgrind.log." + process.pid);
    assert(log, "every process has its actual Valgrind log");
    const text = log.bytes.toString("utf8"), pid = String(process.pid);
    const collected = [...text.matchAll(/^==(\d+)== Collected :\s+(\d+)\s*$/gmu)];
    assert.equal(collected.length, 1);
    assert.equal(collected[0][1], pid);
    assert.equal(number(collected[0][2]), process.summary);
    assert.equal((text.match(new RegExp("^==" + pid + "== Callgrind,", "gmu")) ?? []).length, 1);
    assert(text.includes("==" + pid + "== Command: " + process.command + "\n"));
    assert(text.includes("==" + pid + "== Parent PID: " + process.parent_pid + "\n"));
    assert(process.summary > 0n, "each counted guest process collects instructions");
  }
  const placeholders = empty.map((file) => {
    const match = /^callgrind\.out\.(\d+)$/u.exec(file.name);
    assert(match, "only an unsuffixed zero-byte base may be a placeholder");
    const process = processes.get(match[1]);
    assert(process && process.graphs.length > 0, "placeholder requires valid same-PID thread siblings");
    return { file: file.name, bytes: 0, sha256: sha(file.bytes), pid: match[1], kind: "empty base placeholder; no counter credit" };
  });
  if (!rootOnly) {
    const native = [...processes.values()].find((process) => process.role === "native");
    assert([...native.native.values()].some((row) => row.Ir > 0n), "at least one actual Go function has positive self Ir");
  }
  return {
    threads, placeholders,
    processes: [...processes.values()].map((p) => ({
      role: p.role, pid: String(p.pid), parent_pid: p.parent_pid, command: p.command,
      collected_Ir: p.summary.toString(), graphs: p.graphs.length,
      all_self_by_object_and_PC: Object.fromEntries([...p.own].map(([k, v]) => [k, v.toString()])),
      native_self_by_exact_Go_range: [...p.native.values()].sort((a, b) => a.start - b.start).map((row) => ({ ...row, Ir: row.Ir.toString() })),
      native_self_by_name: Object.fromEntries([...p.nativeByName].map(([k, v]) => [k, v.toString()])),
      native_unmapped_self_by_PC: Object.fromEntries([...p.nativeUnknown].map(([k, v]) => [k, v.toString()])),
    })),
  };
}

// Historical whole-tree contract stays intact for its original controls. This
// new caller never turns a failed whole-tree attempt into a root-scope PASS.
export function validateGraphs(files, logs, expected, nativeRanges) {
  return validateGraphSet(files, logs, expected, nativeRanges);
}

export function validateCliGraphs(files, logs, root, nativePath) {
  assert.equal(root.role, "cli");
  const names = new Set(), excluded = [], rootFiles = [], rootLogs = [];
  for (const [kind, list] of [["graph", files], ["log", logs]]) {
    for (const file of list) {
      assert(!names.has(file.name), "duplicate physical counter artifact");
      names.add(file.name);
      const match = (kind === "graph"
        ? /^callgrind\.out\.(\d+)(?:\.\d+)?(?:-\d+)?$/u
        : /^valgrind\.log\.(\d+)$/u).exec(file.name);
      assert(match, "exact counter artifact filename grammar");
      if (match[1] === String(root.pid)) {
        (kind === "graph" ? rootFiles : rootLogs).push(file);
        continue;
      }
      const text = file.bytes.toString("utf8");
      assert(Buffer.from(text).equals(file.bytes));
      const commands = kind === "graph"
        ? [...text.matchAll(/^cmd:\s*(.*)$/gmu)].map((row) => row[1])
        : [...text.matchAll(/^==\d+== Command: (.*)$/gmu)].map((row) => row[1]);
      assert(commands.every((command) => command === root.command),
        "a traced non-CLI guest contradicts the CLI-only exec scope");
      if (kind === "log")
        assert([...text.matchAll(/^==(\d+)== Command: /gmu)].every((row) => row[1] === match[1]),
          "non-root command log filename and observed PID disagree");
      const observedHeaders = kind === "graph"
        ? [...text.matchAll(/^(pid|thread|part|summary|totals):\s*(.*)$/gmu)].map((row) => ({ key: row[1], value: row[2] }))
        : [];
      assert(observedHeaders.filter((row) => row.key === "pid").every((row) => row.value === match[1]),
        "non-root graph filename and observed PID disagree");
      const parents = kind === "log"
        ? [...text.matchAll(/^==(\d+)== Parent PID: (\d+)$/gmu)].map((row) => ({ pid: row[1], parent_pid: row[2] }))
        : [];
      assert(parents.every((row) => row.pid === match[1]), "non-root log filename and observed PID disagree");
      const collected = kind === "log"
        ? [...text.matchAll(/^==(\d+)== Collected :\s+(\d+)\s*$/gmu)].map((row) => ({ pid: row[1], Ir: row[2] }))
        : [];
      assert(collected.every((row) => row.pid === match[1]));
      excluded.push({
        file: file.name, pid: match[1], kind, bytes: file.bytes.length, sha256: sha(file.bytes),
        observed_commands: commands, observed_parents: parents, observed_headers: observedHeaders,
        observed_collected: collected,
        status: commands.length ? "CLI-labelled non-root artifact; fork data may overlap root; outside counted PID"
          : "incomplete or empty non-root artifact; outside counted root PID",
        inherited_or_partial_Ir_is_not_added: true,
        successful_native_exec_or_exit_proved: false,
      });
    }
  }
  const checked = validateGraphSet(rootFiles, rootLogs, [root], [], true);
  const counted = checked.processes[0];
  assert.equal(counted.pid, String(root.pid));
  for (const [key, cost] of Object.entries(counted.all_self_by_object_and_PC))
    assert(key.split("\n")[0] !== nativePath || BigInt(cost) === 0n,
      "Go guest instructions are outside the counted root CLI scope");
  return {
    scope: "all threads of one instrumented root CLI PID, from start to termination",
    root: {
      role: counted.role, pid: counted.pid, parent_pid: counted.parent_pid, command: counted.command,
      collected_Ir: counted.collected_Ir, graphs: counted.graphs,
      all_self_by_object_and_PC: counted.all_self_by_object_and_PC,
    },
    threads: checked.threads, placeholders: checked.placeholders, excluded_fork_artifacts: excluded,
    Go_cost_measured: false, fork_child_cost_measured: false, whole_process_tree_cost_measured: false,
    source_function_or_revision_guard_exclusive_cost_measured: false,
  };
}
