import { readWorkflowShell } from "./support/automation-source.ts";
import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { toolingProgram } from "./support/program-path.ts";

import {
  type Editor,
  clientCapabilities,
  completionLabels,
  lspLocations,
  workspaceEditLocations,
} from "../../tools/benchmarks/scripts/lsp-vs-volar-editors.ts";
import { diagnosticConvergenceFailures } from "../../tools/benchmarks/scripts/lsp-vs-volar-convergence.ts";
import {
  FIXTURES,
  SCRIPT_BROKEN,
  TEMPLATE_CLEAN,
  plantProbes,
  REQUEST_KINDS,
  type RequestSpec,
} from "../../tools/benchmarks/scripts/lsp-vs-volar-fixtures.ts";
import {
  killSurvivors,
  machineMemory,
  percentile,
  procEntryStillAlive,
  procStatHasAddressSpace,
  psTimeSeconds,
  readTree,
  reconcilePssSnapshot,
} from "../../tools/benchmarks/scripts/lsp-vs-volar-metrics.ts";
import {
  markdown,
  performanceTargets,
  summarize,
} from "../../tools/benchmarks/scripts/lsp-vs-volar-report.ts";
import { judge, runSession } from "../../tools/benchmarks/scripts/lsp-vs-volar-session.ts";
import { OpenDocument } from "../../tools/benchmarks/scripts/lsp-vs-volar-text.ts";
import { session } from "./support/lsp-vs-volar-sessions.ts";
import { FrameReader } from "../../tools/benchmarks/scripts/lsp-vs-volar-wire.ts";
import {
  PROBE_MAPPER_MAX_OLD_SPACE_MB,
  prepareOwnedProbe,
  probeMapperCommand,
} from "../../tools/benchmarks/scripts/typecheck-owned-pair-projection.ts";

test("owned Node mapper probes reserve heap for the full generated corpus", () => {
  assert.deepEqual(probeMapperCommand(["node", "server.js"]), [
    process.execPath,
    `--max-old-space-size=${PROBE_MAPPER_MAX_OLD_SPACE_MB}`,
    "server.js",
  ]);
  assert.deepEqual(probeMapperCommand(["mapper", "--stdio"]), ["mapper", "--stdio"]);
});

test("editor measurements confirm watched workspace inputs", () => {
  assert.deepEqual(clientCapabilities().workspace.didChangeWatchedFiles, {
    dynamicRegistration: true,
    relativePatternSupport: true,
  });
});

test("owned probe manifests retain mapper settings and pin the expanded Node command", () => {
  const project = mkdtempSync(join(os.tmpdir(), "owned-probe-command-"));
  try {
    const mapper = join(project, "node_modules/@vue/content-mapper");
    mkdirSync(mapper, { recursive: true });
    writeFileSync(
      join(mapper, "package.json"),
      JSON.stringify({
        name: "@vue/content-mapper",
        typescript: {
          contentMapper: {
            dynamicConfig: true,
            exec: ["node", "server.js"],
          },
        },
      }),
    );

    assert.equal(prepareOwnedProbe(project, "vue"), "tsconfig.vue-owned-pair-probe.json");
    const manifest = JSON.parse(
      readFileSync(join(project, "node_modules/vue-owned-pair-probe/package.json"), "utf8"),
    );
    const wrapped = manifest.typescript.contentMapper;
    assert.equal(wrapped.dynamicConfig, true);
    assert.deepEqual(wrapped.exec.slice(-3), [
      process.execPath,
      `--max-old-space-size=${PROBE_MAPPER_MAX_OLD_SPACE_MB}`,
      "server.js",
    ]);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test("frames split across chunks and tsserver's counted newline both decode", () => {
  const messages: unknown[] = [];
  const reader = new FrameReader((message) => messages.push(message));
  const lsp = JSON.stringify({ id: 1, result: "ü" });
  const frame = `Content-Length: ${Buffer.byteLength(lsp)}\r\n\r\n${lsp}`;
  const ts = `${JSON.stringify({ seq: 0, type: "event", event: "x" })}\n`;
  const bytes = Buffer.from(`${frame}Content-Length: ${Buffer.byteLength(ts)}\r\n\r\n${ts}`);
  for (let at = 0; at < bytes.length; at += 7) reader.push(bytes.subarray(at, at + 7));
  assert.deepEqual(messages, [
    { id: 1, result: "ü" },
    { seq: 0, type: "event", event: "x" },
  ]);
});

test("anchors are unique text, and edits keep UTF-16 positions in step", () => {
  const doc = new OpenDocument("/a.vue", "file:///a.vue", "<template>\n  {{ ü.x }}\n</template>\n");
  assert.deepEqual(doc.resolve({ find: "ü.x", at: 2 }), { line: 1, character: 7 });
  assert.throws(() => doc.resolve({ find: "template" }), /not unique/);
  assert.throws(() => doc.resolve({ find: "missing" }), /not found/);
  const edit = doc.replace("ü.x", "ü.yy");
  assert.deepEqual(edit.range, {
    start: { line: 1, character: 5 },
    end: { line: 1, character: 8 },
  });
  assert.equal(doc.version, 2);
  assert.equal(doc.text, "<template>\n  {{ ü.yy }}\n</template>\n");
  assert.equal(doc.offsetAt(doc.positionAt(17)), 17);
});

test("probes plant once per fixture and refuse ambiguous anchors", () => {
  const [spec] = FIXTURES;
  const source = `${spec.scriptProbeAfter}const a = 1;\n</script>\n<template>\n${spec.templateProbeAfter}</template>\n`;
  const planted = plantProbes(spec, source);
  assert.equal(planted.split(SCRIPT_BROKEN).length, 2);
  assert.equal(planted.split(TEMPLATE_CLEAN).length, 2);
  assert.throws(() => plantProbes(spec, `${source}${spec.scriptProbeAfter}`), /exactly once/);
  for (const fixture of FIXTURES) {
    assert.equal(
      new Set(fixture.requests.map((request) => `${request.kind}:${request.name}`)).size,
      fixture.requests.length,
    );
  }
});

test("a fast empty or wrong answer is a failure, not a sample", () => {
  const hover: RequestSpec = { kind: "hover", name: "h", anchor: { find: "x" }, expect: ["x:"] };
  assert.equal(judge(hover, "", "/w").ok, false);
  assert.equal(judge(hover, "const x: number", "/w").ok, true);
  const definition: RequestSpec = {
    kind: "definition",
    name: "d",
    anchor: { find: "x" },
    expectPath: "src/B.vue",
  };
  assert.equal(
    judge(definition, [{ path: "/w/src/A.vue", line: 0, character: 0 }], "/w").ok,
    false,
  );
  assert.equal(judge(definition, [{ path: "/w/src/B.vue", line: 0, character: 0 }], "/w").ok, true);
  const references: RequestSpec = { kind: "references", name: "r", anchor: { find: "x" }, min: 2 };
  const same = { path: "/w/a", line: 1, character: 2 };
  assert.equal(
    judge(references, [same, { ...same }], "/w").ok,
    false,
    "duplicates from two providers count once",
  );
  assert.equal(judge(references, [same, { ...same, character: 9 }], "/w").ok, true);
});

test("a location reached through a workspace symlink is the file it links to", () => {
  const workspace = mkdtempSync(join(os.tmpdir(), "lsp-judge-"));
  try {
    mkdirSync(join(workspace, "packages/board/src"), { recursive: true });
    writeFileSync(join(workspace, "packages/board/src/Level.vue"), "");
    mkdirSync(join(workspace, "node_modules/@mono"), { recursive: true });
    symlinkSync("../../packages/board", join(workspace, "node_modules/@mono/board"), "dir");
    const linked = {
      path: join(workspace, "node_modules/@mono/board/src/Level.vue"),
      line: 0,
      character: 0,
    };
    const definition: RequestSpec = {
      kind: "definition",
      name: "d",
      anchor: { find: "x" },
      expectPath: "packages/board/src/Level.vue",
    };
    assert.equal(judge(definition, [linked], workspace).ok, true);
    const elsewhere = { ...linked, path: join(workspace, "packages/board/src/Other.vue") };
    assert.equal(judge(definition, [elsewhere], workspace).ok, false);
    const references: RequestSpec = {
      kind: "references",
      name: "r",
      anchor: { find: "x" },
      min: 2,
    };
    const real = { ...linked, path: join(workspace, "packages/board/src/Level.vue") };
    assert.equal(judge(references, [linked, real], workspace).ok, false, "one file, two spellings");
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});

test("survivors of a shutdown are killed and named", async () => {
  const child = spawn(process.execPath, [toolingProgram("process/hold-process-open.js")], {
    stdio: "ignore",
  });
  const exit = new Promise((resolve) => child.once("exit", (_, signal) => resolve(signal)));
  const reading = readTree([child.pid!], false, true);
  assert.deepEqual(killSurvivors(reading), [reading.members![0].name]);
  assert.equal(await exit, "SIGKILL");
  assert.deepEqual(killSurvivors(reading), [], "a dead process is not a survivor");
});

const meminfo = machineMemory();
test(
  "below the machine's memory reserve the session is killed and says where memory went",
  { skip: meminfo == null && "no /proc/meminfo" },
  async () => {
    let child: ChildProcess | undefined;
    const never = () => new Promise<never>(() => {});
    const editor: Editor = {
      label: "hog",
      kind: "vize",
      pids: () => (child?.pid ? [child.pid] : []),
      start: async () => {
        child = spawn(process.execPath, [toolingProgram("process/hold-process-open.js")], {
          stdio: "ignore",
        });
      },
      open: () => {},
      change: () => {},
      diagnostics: never,
      hover: never,
      completion: never,
      definition: never,
      references: never,
      rename: never,
      semanticTokens: never,
      // A server that ignores shutdown: only the reserve can end it.
      stop: async () => {},
      stderr: () => "",
      exited: () => null,
    };
    const [fixture] = FIXTURES;
    const source = `${fixture.scriptProbeAfter}\n${fixture.templateProbeAfter}`;
    const options = {
      cycles: 1,
      coldTimeoutMs: 60_000,
      diagnosticsTimeoutMs: 60_000,
      requestTimeoutMs: 60_000,
      warmBudgetMs: 60_000,
      sampleIntervalMs: 20,
      idleMs: 0,
    };
    const exit = () =>
      new Promise((resolve) => child!.once("exit", (_, signal) => resolve(signal)));
    const killed = runSession(
      editor,
      fixture,
      "/w",
      "/w/a.vue",
      plantProbes(fixture, source),
      { ...options, memoryReserveBytes: Number.MAX_SAFE_INTEGER },
      1,
    );
    const signal = exit();
    await assert.rejects(
      killed,
      /machine memory available fell to [\d.]+ GiB \(reserve [\d.]+ GiB\): the tree held [\d.]+ GiB in 1 processes, shmem [\d.]+ GiB, largest outside the tree \(MiB\): .+; the tree was killed/,
    );
    assert.equal(await signal, "SIGKILL");
  },
);

test("protocol answers normalize across both editors' shapes", () => {
  assert.deepEqual(
    completionLabels({
      items: [
        { label: "a" },
        { label: { label: "b" } },
        { label: "channel?", filterText: "channel", insertText: "channel" },
      ],
    }),
    ["a", "b", "channel"],
  );
  const range = { start: { line: 3, character: 4 }, end: { line: 3, character: 5 } };
  assert.deepEqual(
    lspLocations([
      { targetUri: "file:///w/a.ts", targetRange: range, targetSelectionRange: range },
    ]),
    [{ path: "/w/a.ts", line: 3, character: 4 }],
  );
  assert.deepEqual(
    workspaceEditLocations({
      documentChanges: [
        { textDocument: { uri: "file:///w/b.vue" }, edits: [{ range, newText: "y" }] },
      ],
    }),
    [{ path: "/w/b.vue", line: 3, character: 4 }],
  );
});

test("statistics use nearest rank and ps CPU time parses every width", () => {
  assert.equal(percentile([5, 1, 3, 2, 4], 50), 3);
  assert.equal(percentile([5, 1, 3, 2, 4], 99), 5);
  assert.equal(percentile([], 50), null);
  assert.equal(psTimeSeconds("0:01.50"), 1.5);
  assert.equal(psTimeSeconds("1-02:03:04"), 93784);
});

test("PSS snapshots drop only members that exited during the memory read", () => {
  const members = [{ pid: 1 }, { pid: 2 }, { pid: 3 }];
  const pss = new Map([
    [1, 10],
    [2, null],
    [3, null],
  ]);
  const snapshot = reconcilePssSnapshot(
    members,
    (pid) => pss.get(pid) ?? null,
    (pid) => pid !== 2,
  );
  assert.deepEqual(snapshot, {
    members: [
      { member: { pid: 1 }, pssBytes: 10 },
      { member: { pid: 3 }, pssBytes: null },
    ],
    exited: 1,
  });
});

test("zombies no longer invalidate an otherwise complete PSS snapshot", () => {
  assert.equal(procStatHasAddressSpace(procMemoryStat()), true);
  assert.equal(procStatHasAddressSpace(procMemoryStat({ state: "Z", released: true })), false);
  assert.equal(procStatHasAddressSpace(procMemoryStat({ state: "X", released: true })), false);
});

/** Fields emitted by Linux do_task_stat, including values beyond the state letter. */
function procMemoryStat(
  options: {
    state?: string;
    threads?: string;
    flags?: string;
    released?: boolean;
    replace?: readonly [number, string];
  } = {},
): string {
  const fields = Array.from({ length: 25 }, () => "0");
  fields[0] = options.state ?? "R";
  fields[1] = "1";
  fields[6] = options.flags ?? "4194304";
  fields[17] = options.threads ?? "1";
  fields[19] = "100";
  fields[20] = options.released ? "0" : "1048576";
  fields[21] = options.released ? "0" : "256";
  fields[22] = "18446744073709551615";
  fields[23] = options.released ? "0" : "4194304";
  fields[24] = options.released ? "0" : "4202496";
  if (options.replace) fields[options.replace[0]] = options.replace[1];
  return `42 (node ) worker) ${fields.join(" ")}`;
}

test("PSS distinguishes exit_mm from a live unreadable address space", () => {
  const exiting = procMemoryStat({ flags: "4194308", released: true });
  assert.equal(procStatHasAddressSpace(exiting), false);
  const members = [
    { pid: 1, cpuTicks: 7 },
    { pid: 42, cpuTicks: 9 },
  ];
  assert.deepEqual(
    reconcilePssSnapshot(
      members,
      (pid) => (pid === 1 ? 1000 : null),
      (pid) => pid === 1 || procStatHasAddressSpace(exiting),
    ),
    { members: [{ member: members[0], pssBytes: 1000 }], exited: 1 },
  );

  for (const stat of [
    procMemoryStat({ flags: "4194308" }),
    procMemoryStat({ released: true }),
    procMemoryStat({ replace: [21, "0"] }),
    procMemoryStat({ flags: "4194308", released: true, replace: [23, "1"] }),
    procMemoryStat({ flags: "4194308", released: true, replace: [24, "1"] }),
  ]) {
    assert.equal(procStatHasAddressSpace(stat), true, stat);
    assert.deepEqual(
      reconcilePssSnapshot(
        members,
        (pid) => (pid === 1 ? 1000 : null),
        (pid) => pid === 1 || procStatHasAddressSpace(stat),
      ),
      {
        members: [
          { member: members[0], pssBytes: 1000 },
          { member: members[1], pssBytes: null },
        ],
        exited: 0,
      },
      "live or permission-restricted memory stays incomplete",
    );
  }
});

test("an exited leader cannot hide the address space of another thread", () => {
  for (const state of ["R", "S", "Z", "X"]) {
    const stat = procMemoryStat({ state, flags: "4194308", threads: "2", released: true });
    assert.equal(procStatHasAddressSpace(stat), true, stat);
    assert.deepEqual(
      reconcilePssSnapshot(
        [{ pid: 42 }],
        () => null,
        () => procStatHasAddressSpace(stat),
      ),
      { members: [{ member: { pid: 42 }, pssBytes: null }], exited: 0 },
    );
  }
});

test("incomplete and malformed proc memory state never proves a process exited", () => {
  for (const stat of [
    "42 (node worker) Z 1 0 0",
    procMemoryStat({ state: "?", flags: "4194308", released: true }),
    ...["0", "-1", "1e0", "unknown"].map((threads) =>
      procMemoryStat({ state: "Z", threads, released: true }),
    ),
    ...[
      [6, "4294967300"],
      [6, "4x"],
      [20, "NaN"],
      [21, "-1"],
      [23, ""],
      [24, "0x0"],
    ].map(([index, value]) =>
      procMemoryStat({ state: "Z", released: true, replace: [Number(index), String(value)] }),
    ),
  ])
    assert.equal(procStatHasAddressSpace(stat), true, stat);
});

test("unreadable process state keeps PSS incomplete unless the PID is known to be gone", () => {
  const members = [
    { pid: 1, cpuTicks: 7, rssPages: 1 },
    { pid: 42, cpuTicks: 9, rssPages: 10 },
  ];
  const sample = (failure: unknown) => {
    const reads: number[] = [];
    const snapshot = reconcilePssSnapshot(
      members,
      (pid) => (pid === 1 ? 1000 : null),
      (pid) =>
        procEntryStillAlive(pid, (reading) => {
          reads.push(reading);
          throw failure;
        }),
    );
    return { snapshot, reads };
  };
  for (const failure of [
    ...["EACCES", "EPERM", "EIO", "UNKNOWN"].map((code) =>
      Object.assign(new Error(code), { code }),
    ),
    new Error("unclassified read failure"),
    null,
    undefined,
    "unclassified failure",
  ]) {
    const { snapshot, reads } = sample(failure);
    assert.deepEqual(snapshot, {
      members: [
        { member: members[0], pssBytes: 1000 },
        { member: members[1], pssBytes: null },
      ],
      exited: 0,
    });
    assert.deepEqual(reads, [42, 42], "the existing single retry remains bounded");
  }
  for (const code of ["ENOENT", "ESRCH"]) {
    const { snapshot, reads } = sample(Object.assign(new Error(code), { code }));
    assert.deepEqual(reads, [42]);
    assert.deepEqual(snapshot, {
      members: [{ member: members[0], pssBytes: 1000 }],
      exited: 1,
    });
  }
});

test("PSS retries one transient live read and retains persistent failures", () => {
  const reads = new Map<number, number>();
  const alive = new Map<number, number>();
  const snapshot = reconcilePssSnapshot(
    [1, 2, 3, 4].map((pid) => ({ pid })),
    (pid) => {
      const count = (reads.get(pid) ?? 0) + 1;
      reads.set(pid, count);
      return pid === 1 ? 10 : pid === 2 && count === 2 ? 20 : null;
    },
    (pid) => {
      const count = (alive.get(pid) ?? 0) + 1;
      alive.set(pid, count);
      return pid !== 4 || count === 1;
    },
  );
  assert.deepEqual(snapshot, {
    members: [
      { member: { pid: 1 }, pssBytes: 10 },
      { member: { pid: 2 }, pssBytes: 20 },
      { member: { pid: 3 }, pssBytes: null },
    ],
    exited: 1,
  });
  assert.deepEqual(
    [...reads],
    [
      [1, 1],
      [2, 2],
      [3, 2],
      [4, 2],
    ],
  );
});

test("reports exclude failed samples from latency and say so", () => {
  const sessions = [session("vize head", 5, true), session("volar 3", 1, false)];
  const [vize, volar] = summarize(sessions);
  assert.equal(vize.diagnostics.script.p50, 5);
  assert.equal(volar.diagnostics.script.p50, null);
  assert.equal(volar.diagnostics.script.ok, 0);
  const text = markdown("fixture", [vize, volar], sessions, { head: "abc" });
  assert.match(
    text,
    /\| diagnostics after script edit \| 5\.0 \/ 5\.0 \(1\) \| – \/ – \(\*\*0\/1 ok\*\*\) \|/,
  );
  assert.match(text, /a \\\| b/);
  assert.match(text, /- volar 3, round 1: cycle 1/);
});

test("the 5k gate requires every Vize diagnostic edit to converge", () => {
  const complete = session("vize head", 5, true);
  complete.edits = [
    { cycle: 0, probe: "script", phase: "repair", ms: 1, ok: true, cpuSeconds: 0 },
    { cycle: 1, probe: "script", phase: "break", ms: 1, ok: true, cpuSeconds: 0 },
    { cycle: 1, probe: "script", phase: "repair", ms: 1, ok: true, cpuSeconds: 0 },
    { cycle: 1, probe: "template", phase: "break", ms: 1, ok: true, cpuSeconds: 0 },
    { cycle: 1, probe: "template", phase: "repair", ms: 1, ok: true, cpuSeconds: 0 },
  ];
  const run = {
    options: { cycles: 1 },
    runs: {
      "scale-5k": {
        sessions: [complete, { ...complete, editor: "vize compare", edits: [] }],
        crashes: ["vize compare, round 1: session aborted: expected historical failure"],
      },
    },
  };
  assert.deepEqual(diagnosticConvergenceFailures(run, "scale-5k"), []);

  complete.edits[3].ok = false;
  complete.edits.length = 4;
  assert.deepEqual(diagnosticConvergenceFailures(run, "scale-5k"), [
    "scale-5k: vize head, round 1: recorded 4/5 required edit samples",
    "scale-5k: vize head, round 1: cycle 1 template break diagnostics did not converge",
  ]);
});

test("performance targets require every correct p50 and p99 plus cold and warm memory", () => {
  const candidate = session("vize head", 1, true);
  const reference = session("volar 3", 10, true);
  for (const value of [candidate, reference]) {
    const fast = value.kind === "vize";
    const requestMs = fast ? 1 : 10;
    value.cold.totalMs = fast ? 1 : 100;
    value.cold.reading.rssBytes = (fast ? 1 : 10) * 1048576;
    value.cold.reading.pssBytes = (fast ? 1 : 10) * 1048576;
    value.warm.peakRssBytes = (fast ? 1 : 10) * 1048576;
    value.warm.peakPssBytes = (fast ? 1 : 10) * 1048576;
    value.edits.push(
      { ...value.edits[0], probe: "template", ms: fast ? 1 : 10 },
      { ...value.edits[0], phase: "repair", ms: fast ? 1 : 10 },
    );
    value.requests = REQUEST_KINDS.map((kind) => ({
      cycle: 1,
      kind,
      name: kind,
      ms: requestMs,
      ok: true,
      size: 1,
    }));
  }
  const summaries = summarize([candidate, reference]);
  const [target] = performanceTargets(summaries);
  assert.equal(target?.met, true);
  assert.equal(target?.coldSpeedup, 100);
  assert.equal(target?.warmMemoryReduction, 10);
  assert.ok(target?.operations.every((operation) => operation.met));

  candidate.requests[0].ok = false;
  const [failed] = performanceTargets(summarize([candidate, reference]));
  assert.equal(failed?.met, false);
  assert.ok(failed?.missing.includes("accuracy"));
  assert.match(markdown("fixture", summaries, [candidate, reference], {}), /cold wall/u);
});

test("the workflow keeps evidence after failure and measures the checked-out source", () => {
  const workflow = readWorkflowShell("05-lsp-vs-volar");
  const upload = workflow
    .split(/^      - /m)
    .find((step) => step.startsWith("uses: actions/upload-artifact@"));
  assert.match(upload ?? "", /^        if: always\(\)$/m);
  assert.match(workflow, /--meta "head=\$\(git rev-parse HEAD\)"/);
  assert.match(
    workflow,
    /\[ "\$GITHUB_EVENT_NAME" = pull_request \] && \[ "\$JOB" = scale-giant-sfc \]/,
  );
  assert.match(workflow, /--rounds "\$rounds" --cycles "\$cycles"/);
  assert.match(workflow, /lsp-vs-volar-convergence\.ts/);
  assert.match(workflow, /--vize "head-tsrs-fast=\$RUNNER_TEMP\/vize-head"/);
  assert.match(workflow, /head-tsrs-fast:CORSA_PATH=\$tsrs_fast/);
  assert.match(workflow, /export TSRS_FAST=1/);
  assert.match(workflow, /exec "%s" "\$@"/);
  assert.doesNotMatch(workflow, /exec "%s" --fast "\$@"/);
  assert.match(workflow, /--tsserver-plugin "head=\$RUNNER_TEMP\/tsserver-plugin"/);
  assert.match(workflow, /--tsserver-plugin "compare=\$RUNNER_TEMP\/tsserver-plugin-compare"/);
  assert.match(workflow, /\$RUNNER_TEMP\/compare\/npm\/typescript-plugin/);
  assert.match(workflow, /vize-vitrine-compare\.node/);
  const tsserver = readFileSync(
    new URL("../../tools/benchmarks/scripts/lsp-vs-volar-tsserver.ts", import.meta.url),
    "utf8",
  );
  const runner = readFileSync(
    new URL("../../tools/benchmarks/scripts/lsp-vs-volar.ts", import.meta.url),
    "utf8",
  );
  assert.match(tsserver, /VIZE_TYPESCRIPT_PLUGIN_DIAGNOSTIC_PROFILE/);
  assert.match(runner, /round\$\{round\}-diagnostic-phases\.json/);
  // Versions come from the workspace catalog, not from the workflow.
  assert.doesNotMatch(workflow, /@vue\/language-server@\d/);
});
