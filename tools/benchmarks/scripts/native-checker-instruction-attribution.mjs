/** Diagnostic full original queries only; elapsed gates remain independent. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { LIBC_DISPATCH, parseCallgrind, parseIdentities } from "./instruction-counts-lib.mjs";

const ANCHOR = "525fe84acafe570089e891ea25fe8da974304f00";
const PROFILE =
  "crates/vize_maestro/src/source_project/script_queries/native/checker/tests/profile.rs";
const INPUTS = {
  recovery: {
    file: "recovery.vue.txt",
    source: "<script setup lang='ts'>const invalid: = ;</script>",
    roles: 1,
    calls: 11,
  },
  broken_sibling: {
    file: "broken-sibling.vue.txt",
    source:
      "<script>const bad = ;</script><script setup lang='ts'>import { ref } from 'vue'; const value = ref(1);</script>",
    roles: 0,
    calls: 21,
  },
};
const ORDERS = [
  ["control_a", "baseline_", "candidate", "control_b"],
  ["candidate", "control_b", "control_a", "baseline_"],
  ["control_b", "candidate", "baseline_", "control_a"],
  ["baseline_", "control_a", "control_b", "candidate"],
];
const median = (values) => {
  const v = [...values].sort((a, b) => a - b),
    i = Math.floor(v.length / 2);
  return v.length % 2 ? v[i] : (v[i - 1] + v[i]) / 2;
};
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const fileHash = (file) => hash(fs.readFileSync(file));

export function summarizeOriginalInstructionRuns(runs) {
  assert.equal(runs.length, 3);
  const result = {};
  for (const name of Object.keys(INPUTS)) {
    const pairs = [],
      controls = [];
    for (const run of runs) {
      assert.equal(run.rows.length, 32);
      const keys = new Set(run.rows.map((r) => `${r.caseName}/${r.block}/${r.arm}`));
      assert.equal(keys.size, 32);
      for (let block = 0; block < 4; block++) {
        const value = (arm) => {
          const found = run.rows.filter(
            (r) => r.caseName === name && r.block === block && r.arm === arm,
          );
          assert.equal(found.length, 1);
          assert.ok(Number.isSafeInteger(found[0].instructions) && found[0].instructions > 0);
          return found[0].instructions;
        };
        pairs.push(value("candidate") / value("baseline_"));
        controls.push(value("control_b") / value("control_a"));
      }
    }
    result[name] = {
      pairedRatios: pairs,
      controlRatios: controls,
      medianPairedRatio: median(pairs),
      medianControlRatio: median(controls),
    };
  }
  return result;
}

export function main(argv = process.argv.slice(2)) {
  assert.equal(process.platform, "linux");
  assert.equal(process.arch, "x64");
  const { values } = parseArgs({
    args: argv,
    options: { binary: { type: "string" }, out: { type: "string" } },
  });
  assert.ok(values.binary && values.out);
  const root = process.cwd(),
    binary = path.resolve(values.binary),
    out = path.resolve(values.out);
  const git = (...args) => {
    const r = spawnSync("git", ["-C", root, ...args], { maxBuffer: 32 * 1024 * 1024 });
    assert.ifError(r.error);
    assert.equal(r.status, 0, r.stderr?.toString());
    return r.stdout;
  };
  const source = git("rev-parse", "HEAD").toString().trim();
  assert.match(source, /^[a-f0-9]{40}$/u);
  assert.equal(source, process.env.GITHUB_SHA);
  const productionFiles = [
    "Cargo.toml",
    "Cargo.lock",
    "crates/vize_maestro/src/source_project/script_queries/native/checker.rs",
    "tools/benchmarks/crates/davinci_harness/src/paired.rs",
    "tools/ci/workflows/07-native-script-checker-products/scripts/measure-native-script-checker-products.sh",
    "tools/ci/workflows/07-native-script-checker-products/scripts/measure-native-script-checker-products.sh.pkl",
  ];
  const productionHashes = {};
  for (const file of productionFiles) {
    assert.deepEqual(fs.readFileSync(file), git("show", `${ANCHOR}:${file}`), file);
    productionHashes[file] = fileHash(file);
  }
  const originalProfile = git("show", `${ANCHOR}:${PROFILE}`);
  assert.deepEqual(
    fs.readFileSync(PROFILE),
    Buffer.concat([originalProfile, Buffer.from("\nmod instruction;\n")]),
  );
  const allowedRust = [PROFILE, PROFILE.replace(/profile\.rs$/u, "profile/instruction.rs")];
  const changedRust = git("diff", "--name-only", ANCHOR, "HEAD", "--", ":(glob)**/*.rs")
    .toString()
    .trim()
    .split("\n")
    .filter(Boolean);
  assert.deepEqual(changedRust.sort(), allowedRust.sort());
  const fixtureHashes = {};
  for (const [name, input] of Object.entries(INPUTS)) {
    const file = PROFILE.replace(/profile\.rs$/u, `profile/instruction/${input.file}`);
    assert.equal(fs.readFileSync(file, "utf8"), input.source);
    fixtureHashes[name] = {
      path: file,
      bytes: Buffer.byteLength(input.source),
      sha256: fileHash(file),
    };
  }
  const allocatorSource =
    "crates/vize_maestro/src/server/initial_diagnostics/indexed_cost_carrier.rs";
  assert.match(
    fs.readFileSync(allocatorSource, "utf8"),
    /CountingAllocator<ProfilingAllocator<System>>/u,
  );
  const binarySha256 = fileHash(binary);
  const environment = {
    PATH: "/usr/bin:/bin",
    LANG: "C",
    LC_ALL: "C",
    VIZE_INSTRUCTION_COUNTS: "1",
    GLIBC_TUNABLES: LIBC_DISPATCH,
    RUST_MIN_STACK: "16777216",
  };
  const expectedIds = Object.keys(INPUTS).flatMap((name) =>
    ORDERS.flatMap((order, block) => order.map((arm) => `native_checker_${name}_${block}_${arm}`)),
  );
  assert.ok(!fs.existsSync(path.join(out, "run-1")), "never overwrite a previous observation");
  const runs = [];
  const test =
    "source_project::script_queries::native::checker::tests::profile::instruction::native_checker_original_work_instructions";
  for (let index = 1; index <= 3; index++) {
    const dir = path.join(out, `run-${index}`);
    fs.mkdirSync(dir, { recursive: true });
    const args = [
      "--tool=callgrind",
      "--instr-atstart=no",
      "--cache-sim=no",
      "--branch-sim=no",
      "--trace-children=no",
      `--callgrind-out-file=${path.join(dir, "callgrind.out")}`,
      "--error-exitcode=97",
      binary,
      test,
      "--exact",
      "--ignored",
      "--nocapture",
      "--test-threads=1",
    ];
    const r = spawnSync("/usr/bin/valgrind", args, {
      cwd: root,
      env: environment,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      timeout: 300000,
      killSignal: "SIGKILL",
    });
    fs.writeFileSync(path.join(dir, "stdout.txt"), r.stdout ?? "");
    fs.writeFileSync(path.join(dir, "stderr.txt"), r.stderr ?? "");
    fs.writeFileSync(
      path.join(dir, "invocation.json"),
      JSON.stringify(
        {
          executable: "/usr/bin/valgrind",
          args,
          cwd: root,
          environment,
          status: r.status,
          signal: r.signal,
          error: r.error?.message ?? null,
        },
        null,
        2,
      ) + "\n",
    );
    assert.ifError(r.error);
    assert.equal(r.signal, null);
    assert.equal(r.status, 0, `instrumented original query failed; see run-${index}/stderr.txt`);
    const allocatorLines = r.stderr
      .split("\n")
      .filter((s) => s.startsWith("VIZE_INSTRUCTION_ALLOCATOR "));
    assert.equal(allocatorLines.length, 1);
    assert.deepEqual(JSON.parse(allocatorLines[0].slice("VIZE_INSTRUCTION_ALLOCATOR ".length)), {
      preinitialized_bytes: 64 * 1024 * 1024,
    });
    const fixtures = r.stderr
      .split("\n")
      .filter((s) => s.startsWith("NATIVE_CHECKER_INSTRUCTION_FIXTURE "))
      .map((s) => JSON.parse(s.slice("NATIVE_CHECKER_INSTRUCTION_FIXTURE ".length)));
    assert.equal(fixtures.length, 2);
    for (const f of fixtures) {
      const input = INPUTS[f.name];
      assert.ok(input);
      assert.equal(f.source, input.source);
      assert.equal(f.source_bytes, Buffer.byteLength(input.source));
      assert.equal(f.native_roles, input.roles);
      assert.equal(f.calls, input.calls);
      assert.equal(f.uri, "file:///native/Resources.vue");
    }
    const identities = parseIdentities(r.stderr);
    assert.deepEqual([...identities.keys()], expectedIds);
    const part = (file) => {
      const n = /\.(\d+)$/u.exec(file);
      return n ? Number(n[1]) : Infinity;
    };
    const files = fs
      .readdirSync(dir)
      .filter((f) => /^callgrind\.out(?:\.\d+)?$/u.test(f))
      .sort((a, b) => part(a) - part(b));
    const rows = [];
    for (const file of files) {
      const parsed = parseCallgrind(fs.readFileSync(path.join(dir, file), "utf8"));
      if (!parsed) continue;
      const match =
        /^native_checker_(recovery|broken_sibling)_([0-3])_(baseline_|candidate|control_a|control_b)$/u.exec(
          parsed.bench_id,
        );
      assert.ok(match);
      const identity = identities.get(parsed.bench_id);
      assert.ok(identity);
      assert.equal(identity.fixture, fixtureHashes[match[1]].path);
      assert.equal(identity.window, "hot_complete_query_and_returned_packet_drop");
      const annotation = spawnSync(
        "/usr/bin/callgrind_annotate",
        ["--auto=no", "--inclusive=no", "--threshold=100", path.join(dir, file)],
        { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
      );
      fs.writeFileSync(path.join(dir, file + ".annotation.txt"), annotation.stdout ?? "");
      fs.writeFileSync(path.join(dir, file + ".annotation.stderr.txt"), annotation.stderr ?? "");
      assert.equal(annotation.status, 0);
      rows.push({
        ...parsed,
        caseName: match[1],
        block: Number(match[2]),
        arm: match[3],
        rawFile: file,
        rawSha256: fileHash(path.join(dir, file)),
      });
    }
    assert.equal(rows.length, 32);
    assert.equal(new Set(rows.map((r) => r.bench_id)).size, 32);
    assert.deepEqual(
      rows.map((r) => r.bench_id),
      expectedIds,
    );
    runs.push({ index, fixtures, rows });
    fs.writeFileSync(path.join(out, "raw.json"), JSON.stringify(runs, null, 2) + "\n");
  }
  assert.equal(fileHash(binary), binarySha256);
  for (const f of Object.values(fixtureHashes)) assert.equal(fileHash(f.path), f.sha256);
  const report = {
    schema: "vize.native-checker-original-instruction-attribution",
    version: 1,
    source,
    productionAnchor: ANCHOR,
    productionHashes,
    changedRust,
    binary: { path: binary, sha256: binarySha256, bytes: fs.statSync(binary).size },
    allocator: {
      kind: "CountingAllocator<ProfilingAllocator<System>>",
      source: allocatorSource,
      sha256: fileHash(allocatorSource),
      preinitializedBytes: 64 * 1024 * 1024,
    },
    environment,
    fixtureHashes,
    orders: ORDERS,
    runs,
    summary: summarizeOriginalInstructionRuns(runs),
    nativeElapsedAccepted: false,
    limitations: [
      "Diagnostic build retains symbols and enables the existing instruction-count client; production Rust bytes and original resource gates are unchanged. Added ignored test changes the test ELF layout.",
      "Three fixed processes, four balanced blocks per original input, all96 named original full-query windows retained. Query and returned-packet destruction stay inside each window.",
      "The original unshared API, controlA and controlB use the same diagnostic ELF and original query; this is not a separate source baseline build.",
      "System allocator with the existing counting/profiling wrappers; this is not the historical counting-mimalloc instruction budget protocol. No budget values are introduced or changed.",
      "Ir and call graphs diagnose work only. Instrumented timing, simulated costs and this diagnostic build do not qualify native elapsed performance, global memory or whole Davinci admission.",
    ],
  };
  fs.writeFileSync(path.join(out, "report.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(
    JSON.stringify(
      { source, windows: 96, summary: report.summary, nativeElapsedAccepted: false },
      null,
      2,
    ),
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
