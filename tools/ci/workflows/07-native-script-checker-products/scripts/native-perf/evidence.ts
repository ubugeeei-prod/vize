/** Source-specific raw-buffer validation; no launches or filesystem operations. */
import {
  array,
  canonical,
  equal,
  fields,
  get,
  hash,
  integer,
  parse,
  record,
  requireThat,
  sha256,
  signedInteger,
  string,
  strings,
  unique,
} from "./guards.ts";
import { requireExit, utf8 } from "../native-facts/evidence.ts";
import {
  ALLOCATOR,
  BUILDS,
  GUEST_CWD,
  INVOCATIONS,
  SCHEDULE,
  argv,
  environment,
  lane,
  source,
} from "./plan.ts";
import { CELLS } from "./fixtures.ts";
import type { Label, Mode } from "./plan.ts";
import type { Cell } from "./fixtures.ts";
import { pairedStats } from "./statistics.ts";
export interface Parsers {
  parseCallgrind(text: string): unknown;
  parseIdentities(text: string): unknown;
  validateAllocatorSetup(text: string): unknown;
}
export interface Binary {
  readonly id: string;
  readonly sha256: string;
  readonly bytes: number;
}
interface Sample {
  id: string;
  wire: string;
  elapsed: number | null;
  allocation: { calls: number; peak: number; live: number } | null;
}
interface Process {
  mode: Mode;
  label: Label;
  run: number;
  samples: Sample[];
  ir: Map<string, number>;
}
function bytes(value: unknown): Buffer {
  requireThat(Buffer.isBuffer(value), "actual retained raw Buffer required before decoding");
  return value;
}
function graph(value: unknown): void {
  const row = record(value);
  fields(row, ["debug", "edges", "summary", "cycle"], "full graph wire");
  string(row.debug);
  const edges = array(row.edges);
  for (const item of edges) {
    const edge = record(item);
    fields(edge, ["from", "to"], "ordered edge");
    string(edge.from);
    string(edge.to);
  }
  const summary = record(row.summary);
  fields(
    summary,
    ["nodeCount", "edgeCount", "cycleCount", "cycleNodeCount"],
    "complete graph summary",
  );
  for (const key of ["nodeCount", "edgeCount", "cycleCount", "cycleNodeCount"])
    integer(summary[key]);
  equal(summary.edgeCount, edges.length, "actual complete edge count");
  if (row.cycle !== null) {
    const cycle = strings(row.cycle, "ordered cycle");
    requireThat(cycle.length >= 2 && cycle[0] === cycle.at(-1), "closed full cycle required");
  }
}
function program(value: unknown, cell: Cell, role: "ordinary" | "setup"): void {
  const source = cell.fixture[role];
  if (source.length === 0) {
    equal(value, null, "absent role must be absent");
    return;
  }
  const row = record(value);
  fields(
    row,
    ["source", "span", "requested", "program", "diagnostics", "panicked", "declarations"],
    "whole original Program wire",
  );
  equal(row.source, source, "exact role source");
  equal([row.diagnostics, row.panicked], ["[]", false], "clean original parse");
  string(row.requested);
  string(row.program);
  const range = array(row.span);
  requireThat(range.length === 2, "complete original block range");
  const start = integer(range[0]),
    end = integer(range[1]);
  requireThat(start < end, "ordered original block range");
  equal(
    utf8(Buffer.from(cell.fixture.source).subarray(start, end)),
    source,
    "file-absolute original block coordinates",
  );
  for (const value of array(row.declarations)) {
    const declaration = record(value);
    fields(
      declaration,
      ["name", "span", "kind", "export", "source"],
      "complete original declaration",
    );
    string(declaration.name);
    string(declaration.kind);
    string(declaration.export);
    const span = array(declaration.span);
    requireThat(span.length === 2, "complete declaration range");
    const from = integer(span[0]),
      to = integer(span[1]);
    requireThat(from >= start && to <= end && from < to, "authored declaration coordinates");
    equal(
      declaration.source,
      utf8(Buffer.from(cell.fixture.source).subarray(from, to)),
      "raw declaration bytes",
    );
  }
  equal(
    array(row.declarations).length,
    role === "ordinary"
      ? cell.fixture.expectedOrdinaryBindings
      : cell.fixture.expectedSetupBindings,
    "all authored top-level runtime declaration occurrences required",
  );
}
function wire(value: unknown, cell: Cell): string {
  const row = record(value, "complete result wire");
  if (cell.path === "bindings") {
    fields(
      row,
      ["products", "actual_direct_calls", "ordinary", "setup"],
      "native binding products wire",
    );
    equal(
      row.actual_direct_calls,
      cell.fixture.directCalls,
      "actual original Program call-head witness",
    );
    program(row.ordinary, cell, "ordinary");
    program(row.setup, cell, "setup");
    const product = record(row.products);
    fields(product, ["ordinary", "setup", "effects"], "full products");
    for (const role of ["ordinary", "setup"]) {
      const names = strings(product[role], role);
      unique(names, role);
      equal(names, [...names].sort(), "complete sorted runtime shadow set");
      equal(
        names.length,
        role === "ordinary"
          ? cell.fixture.expectedOrdinaryBindings
          : cell.fixture.expectedSetupBindings,
        "positive actual runtime binding count",
      );
    }
    graph(product.effects);
    equal(
      array(record(product.effects).edges).length,
      cell.fixture.expectedEdges,
      "positive actual reactive edge count",
    );
  } else if (cell.path === "public-effects") {
    graph(row);
    equal(
      array(row.edges).length,
      cell.fixture.expectedEdges,
      "existing public positive edge count",
    );
  } else if (cell.path === "compile-request") {
    const keys = [
      "code",
      "css",
      "map",
      "errors",
      "warnings",
      "bindings",
      "macroArtifacts",
      ...(Object.hasOwn(row, "dependencies") ? ["dependencies"] : []),
    ];
    fields(row, keys, "whole SFC compile result");
    string(row.code);
    equal(row.errors, [], "whole compile request errors cannot be masked");
    array(row.warnings);
    array(row.macroArtifacts);
    if (row.css !== null) string(row.css, "CSS", true);
    // Source maps are a nullable public result even when requested. Preserve
    // the whole actual value; null never receives map-support credit.
    if (row.map !== null) record(row.map, "whole source map");
    if (Object.hasOwn(row, "dependencies")) strings(row.dependencies, "full dependencies");
  } else {
    fields(row, ["requested_profile", "ordinary", "setup"], "whole cache wire");
    string(row.requested_profile);
    for (const role of ["ordinary", "setup"] as const) {
      if (cell.fixture[role].length === 0) {
        equal(row[role], null, "absent cached role");
        continue;
      }
      const parse = record(row[role]);
      fields(
        parse,
        ["source", "program", "diagnostics", "same_original", "primed_original"],
        "actual cache custody",
      );
      equal(
        [parse.source, parse.diagnostics, parse.same_original, parse.primed_original],
        [cell.fixture[role], "[]", true, cell.path === "cache-warm" ? true : null],
        "actual original cache identity",
      );
      string(parse.program);
    }
  }
  return canonical(row);
}
function samples(output: Buffer, mode: Mode, affinity: number): Sample[] {
  const text = utf8(output);
  requireThat(text.endsWith("\n"), "full native stdout must end in newline");
  const lines = text.slice(0, -1).split("\n");
  requireThat(
    lines.length === 126 && lines.every((line) => line.length > 0),
    "one header and125 complete native cells required",
  );
  const header = record(parse(get(lines, 0, "native header")));
  fields(
    header,
    ["schema", "type", "mode", "allocator", "cells", "actual_affinity"],
    "native header",
  );
  equal(
    [header.schema, header.type, header.mode, header.allocator, header.cells],
    ["vize.native-script-performance.v1", "process", mode, ALLOCATOR, 125],
    "native process contract",
  );
  requireThat(
    new RegExp(`^Cpus_allowed_list:\\s+${affinity}$`, "u").test(string(header.actual_affinity)),
    "real process CPU affinity differs",
  );
  return CELLS.map((cell, index) => {
    const row = record(parse(get(lines, index + 1, "native cell")));
    fields(
      row,
      ["schema", "type", "cell", "mode", "repetitions", "wire", "metric"],
      "whole native sample",
    );
    equal(
      [row.schema, row.type, row.cell, row.mode, row.repetitions],
      [
        "vize.native-script-performance.v1",
        "sample",
        cell,
        mode,
        mode === "time" ? cell.repetitions : 1,
      ],
      "frozen actual input, options, work and repetitions",
    );
    const metric = record(row.metric);
    let elapsed: number | null = null,
      allocation: Sample["allocation"] = null;
    if (mode === "time") {
      fields(metric, ["kind", "window", "elapsed_ns"], "time metric");
      equal([metric.kind, metric.window], [mode, "routine-return"], "actual time window");
      elapsed = integer(metric.elapsed_ns, "actual elapsed", 1);
    } else if (mode === "observe") {
      fields(
        metric,
        ["kind", "window", "alloc_calls", "peak_bytes_over_start", "live_bytes_over_start"],
        "allocation metric",
      );
      equal([metric.kind, metric.window], [mode, "routine-return"], "actual allocation window");
      allocation = {
        calls: integer(metric.alloc_calls),
        peak: integer(metric.peak_bytes_over_start),
        live: signedInteger(metric.live_bytes_over_start),
      };
      requireThat(allocation.peak >= allocation.live, "peak below retained live bytes");
    } else {
      fields(metric, ["kind", "window", "id"], "instruction metric");
      equal(
        metric,
        { kind: mode, window: "routine-return", id: `native_script_${cell.id}` },
        "actual instruction window",
      );
    }
    return { id: cell.id, wire: wire(row.wire, cell), elapsed, allocation };
  });
}
function instructions(stderr: Buffer, dumpValue: unknown, parsers: Parsers): Map<string, number> {
  const text = utf8(stderr);
  parsers.validateAllocatorSetup(text);
  const parsed: unknown = parsers.parseIdentities(text);
  requireThat(parsed instanceof Map, "actual owning identity parser must return Map");
  const identities = new Map<string, string>();
  const entries: Iterable<[unknown, unknown]> = parsed.entries();
  for (const [key, value] of entries) {
    const id = string(key),
      row = record(value);
    fields(row, ["bench_id", "fixture", "window"], "actual instruction identity");
    const cell = CELLS.find((cell) => id === `native_script_${cell.id}`);
    requireThat(cell !== undefined, "undeclared instruction identity");
    equal(
      row,
      { bench_id: id, fixture: cell.id, window: "routine-return" },
      "instruction identity source",
    );
    requireThat(!identities.has(id), "duplicate identity");
    identities.set(id, cell.id);
  }
  requireThat(identities.size === 125, "all125 positive named windows required");
  let terminations = 0;
  const counts = new Map<string, number>(),
    names = new Set<string>();
  for (const value of array(dumpValue, "complete raw dump inventory")) {
    const dump = record(value);
    fields(dump, ["name", "sha256", "bytes"], "physical dump");
    const name = string(dump.name);
    requireThat(
      /^active\.callgrind(?:\.[1-9]\d*)?$/u.test(name) && !names.has(name),
      "unknown or duplicate raw dump filename",
    );
    names.add(name);
    const raw = bytes(dump.bytes);
    equal(hash(dump.sha256), sha256(raw), "actual raw dump hash");
    const parsed: unknown = parsers.parseCallgrind(utf8(raw));
    if (parsed === null) {
      terminations++;
      continue;
    }
    const row = record(parsed);
    fields(row, ["bench_id", "instructions"], "actual Callgrind result");
    const id = string(row.bench_id);
    requireThat(
      identities.has(id) && !counts.has(id),
      "unregistered or duplicate actual named dump",
    );
    counts.set(id, integer(row.instructions, "positive actual Ir", 1));
  }
  requireThat(
    terminations === 1 && counts.size === 125 && names.size === 126,
    "125 actual positive windows and exactly one zero-Ir termination required",
  );
  return counts;
}
export function validateEvidence(
  value: unknown,
  binaries: readonly Binary[],
  cpu: number,
  home: string,
  parsers: Parsers,
) {
  const receipts = array(value, "complete raw processes");
  requireThat(receipts.length === 136, "136 exact native process receipts required");
  unique(
    binaries.map((binary) => binary.id),
    "actual binary identities",
  );
  requireThat(
    binaries.length === 4 &&
      BUILDS.every((build) =>
        binaries.some((binary) => binary.id === build.id && binary.bytes > 0),
      ),
    "four actual normal/instruction binary identities required",
  );
  const processes: Process[] = [];
  let previousFinish = 0n;
  for (const [index, invocation] of INVOCATIONS.entries()) {
    const row = record(receipts[index], "native process");
    requireExit(row.status);
    fields(
      row,
      [
        "invocation",
        "launch_index",
        "build_id",
        "source_head",
        "binary_sha256",
        "argv",
        "env",
        "cwd",
        "cpu",
        "pid",
        "started_ns",
        "finished_ns",
        "status",
        "stdout",
        "stderr",
        "dumps",
      ],
      "complete process custody",
    );
    equal(
      [row.invocation, row.launch_index, row.argv, row.env, row.cwd, row.cpu],
      [
        invocation,
        index,
        argv(invocation.mode),
        environment(invocation.mode, home),
        GUEST_CWD,
        cpu,
      ],
      "frozen invocation/env/CPU order",
    );
    const sourceLane = lane(invocation.label),
      buildId = `${sourceLane}-${invocation.mode === "instruction" ? "instruction" : "normal"}`;
    const binary = binaries.find((binary) => binary.id === buildId);
    requireThat(binary !== undefined, "actual copied binary missing");
    equal(
      [row.build_id, row.source_head, row.binary_sha256],
      [buildId, source[sourceLane].head, binary.sha256],
      "actual source/build/binary identity",
    );
    integer(row.pid, "native PID", 1);
    const start = string(row.started_ns),
      finish = string(row.finished_ns);
    requireThat(
      /^\d+$/u.test(start) && /^\d+$/u.test(finish),
      "actual monotonic interval required",
    );
    requireThat(
      BigInt(start) >= previousFinish && BigInt(finish) > BigInt(start),
      "overlapping or reversed actual process interval",
    );
    previousFinish = BigInt(finish);
    const ir =
      invocation.mode === "instruction"
        ? instructions(bytes(row.stderr), row.dumps, parsers)
        : new Map<string, number>();
    if (invocation.mode !== "instruction")
      equal(row.dumps, [], "normal binary has no instruction dumps");
    processes.push({
      mode: invocation.mode,
      label: invocation.label,
      run: invocation.run,
      samples: samples(bytes(row.stdout), invocation.mode, cpu),
      ir,
    });
  }
  const wires = new Map<string, string>();
  for (const process of processes)
    for (const sample of process.samples) {
      const prior = wires.get(sample.id);
      requireThat(
        prior === undefined || prior === sample.wire,
        `${sample.id}: complete output wire differs across sources/modes/replays`,
      );
      wires.set(sample.id, sample.wire);
    }
  requireThat(wires.size === 125, "all125 complete functional witnesses required");
  for (const fixture of new Set(CELLS.map((cell) => cell.fixture.id))) {
    const binding = record(parse(string(wires.get(`bindings--${fixture}`))));
    const product = record(binding.products);
    equal(
      parse(string(wires.get(`public-effects--${fixture}`))),
      product.effects,
      "native and existing public full graph results differ",
    );
  }
  const processAt = (mode: Mode, label: Label, run: number) => {
    const matches = processes.filter(
      (process) => process.mode === mode && process.label === label && process.run === run,
    );
    requireThat(matches.length === 1, "missing or duplicated exact process");
    return get(matches, 0, "native process");
  };
  const sampleAt = (process: Process, id: string) => {
    const sample = process.samples.find((sample) => sample.id === id);
    requireThat(sample !== undefined, "actual native cell absent");
    return sample;
  };
  const results = CELLS.map((cell) => {
    const allocation = (label: "baseline" | "candidate") =>
      [0, 1, 2].map((run) => {
        const metric = sampleAt(processAt("observe", label, run), cell.id).allocation;
        requireThat(metric !== null, "actual allocation metric missing");
        return metric;
      });
    const b = allocation("baseline"),
      c = allocation("candidate"),
      firstB = get(b, 0, "baseline allocation"),
      firstC = get(c, 0, "candidate allocation");
    for (const actual of b) equal(actual, firstB, "baseline allocation exact repetition");
    for (const actual of c) equal(actual, firstC, "candidate allocation exact repetition");
    requireThat(
      firstC.calls <= firstB.calls && firstC.peak <= firstB.peak && firstC.live <= firstB.live,
      `${cell.id}: actual allocation/live/peak regression`,
    );
    const ir = (label: "baseline" | "candidate") =>
      [0, 1, 2].map((run) => {
        const count = processAt("instruction", label, run).ir.get(`native_script_${cell.id}`);
        requireThat(count !== undefined, "actual positive instruction count absent");
        return count;
      });
    const bIr = ir("baseline"),
      cIr = ir("candidate"),
      b0 = get(bIr, 0, "baseline Ir"),
      c0 = get(cIr, 0, "candidate Ir");
    requireThat(
      bIr.every((value) => value === b0) && cIr.every((value) => value === c0),
      `${cell.id}: instruction repetition instability`,
    );
    requireThat(c0 <= b0, `${cell.id}: actual instruction regression`);
    const paired = (before: Label, after: Label): [number, number][] =>
      SCHEDULE.map((block) => {
        const b = sampleAt(processAt("time", before, block.block), cell.id).elapsed,
          c = sampleAt(processAt("time", after, block.block), cell.id).elapsed;
        requireThat(b !== null && c !== null, "actual timed batch absent");
        return [b, c];
      });
    return {
      id: cell.id,
      fullWireSha256: sha256(string(wires.get(cell.id))),
      allocation: { baseline: b, candidate: c },
      instructions: { baseline: bIr, candidate: cIr },
      BC: pairedStats(paired("baseline", "candidate")),
      AA: pairedStats(paired("control-one", "control-two")),
    };
  });
  const timing = results.some((result) => result.BC.regression_detected)
    ? "regression-detected"
    : results.some((result) => result.AA.aa_control_interval.excludes_one)
      ? "inconclusive-control-instability"
      : results.every((result) => result.BC.no_increase_supported)
        ? "supports-no-increase-under-frozen-family-assumptions"
        : "inconclusive-for-zero-regression";
  return {
    schema: "vize.native-script-performance-validation.v1",
    source,
    cells: 125,
    processes: 136,
    closureEvidence: false,
    timingStatus: timing,
    performanceQualified: timing === "supports-no-increase-under-frozen-family-assumptions",
    results,
  };
}
