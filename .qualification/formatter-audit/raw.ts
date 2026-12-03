/** Independent raw packet/receipt/file custody joins. No product invocation. */
import assert from "node:assert/strict";
import { posix } from "node:path";
import type { FrozenFormatterState } from "../formatter-calibration.ts";
import { assertFrozenFormatterState } from "../formatter-host-state-schema.ts";
import {
  assertFormatterCohort,
  assertFormatterInventory,
  assertFormatterVariantPlan,
} from "../formatter-runtime-schema.ts";
import {
  encoded,
  exactKeys,
  natural,
  object,
  strings,
} from "../native-cache/cache-campaign-schema.ts";
import type { Cohort, Slot, VariantPlan } from "../stats-family16/statistics.ts";
import type { Inventory } from "../formatter-input-contract.ts";
import {
  archivePath,
  consumeRawTar,
  digest,
  type FileDigest,
  type ArchiveReadLimits,
} from "./archive.ts";
import type { ZipEntry } from "../../tools/support/compat/github/artifact-payload-zip.ts";

const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const canonicalHash = (value: unknown) => digest(encoded(value));
const parse = (body: Buffer | null): unknown => {
  assert(body);
  return JSON.parse(utf8.decode(body));
};
const slotKey = (row: Slot) =>
  `${row.workload}/${row.lane}/${row.stratum}/${row.block}/${row.position}`;
export function independentPacket(bytes: Buffer, ordered: boolean, write: boolean) {
  const files = Array.from(
    { length: 1000 },
    (_, i) => `Component${String(i).padStart(4, "0")}.vue`,
  );
  const prefix = "Found 1000 file(s)\n";
  const suffix = write
    ? "\nFormatted 1000 file(s)\n  1000 file(s) reformatted\n"
    : "\nChecked 1000 file(s)\n  1000 file(s) would be reformatted\n";
  const text = utf8.decode(bytes);
  assert(text.startsWith(prefix) && text.endsWith(suffix), "entire raw framing changed");
  const body = text.slice(prefix.length, -suffix.length);
  assert(body.endsWith("\n"), "unterminated atomic record");
  const records = body.slice(0, -1).split("\n"),
    marker = write ? "Reformatted: " : "Would reformat: ";
  assert.equal(records.length, 1000);
  const paths = records.map((line) => {
    assert(line.startsWith(marker), "unknown/multiline record");
    return line.slice(marker.length);
  });
  assert.deepEqual([...paths].sort(), files, "full file multiplicities differ");
  if (ordered) assert.deepEqual(paths, files, "one-thread full ordering differs");
  return {
    interpretation: ordered
      ? "complete stdout/stderr bytes equal the deterministic sorted 1T contract"
      : "complete streams retained; only these known atomic per-file records may reorder",
    prefix,
    records,
    suffix,
    changedFiles: files,
  };
}
interface InvocationSummary {
  canonical: string;
  wallMs: number;
  rss: number | null;
  binary: string;
  write: boolean;
  startedAt: string;
  finishedAt: string;
  deadlineMs: number | null;
}
export interface InvocationContext {
  baseline: string;
  candidate: string;
  singleCpu: string;
  maximumCpu: string;
  input: { c2: string; "optional-observer": string };
}
interface EmbeddedReceipt {
  phase: string;
  receipt: string;
  stdout: FileDigest;
  stderr: FileDigest;
  packet: string;
}
interface RoleSummary {
  image: FileDigest;
  slot: Slot;
  receipts: EmbeddedReceipt[];
}
function fileDigest(value: unknown): asserts value is FileDigest {
  object(value, "file image required");
  exactKeys(value, ["bytes", "sha256"], "file image keys");
  natural(value.bytes, "file length");
  assert(typeof value.sha256 === "string" && /^[a-f0-9]{64}$/u.test(value.sha256));
}
function positive(value: unknown): asserts value is number {
  assert(typeof value === "number" && Number.isFinite(value) && value > 0);
}
function originalPath(raw: unknown, owner: string): string {
  assert(typeof raw === "string");
  const prefix = `/home/runner/_work/vize/vize/${owner}/`;
  assert(raw.startsWith(prefix), "foreign original raw path");
  return owner + "/" + archivePath(raw.slice(prefix.length));
}
export function auditInvocation(
  value: unknown,
  name: string,
  owner: string,
  context: InvocationContext,
  roots: Map<string, number>,
  environment: string[],
): InvocationSummary {
  object(value, "raw invocation required");
  exactKeys(
    value,
    [
      "startedAt",
      "finishedAt",
      "command",
      "supervisor",
      "status",
      "signal",
      "error",
      "wallMs",
      "maxRssBytes",
      "rawDir",
      "streamEncoding",
      "cache",
    ],
    "raw receipt keys",
  );
  for (const key of ["startedAt", "finishedAt"] as const) {
    assert(typeof value[key] === "string");
    assert.equal(new Date(value[key]).toISOString(), value[key]);
  }
  assert(typeof value.startedAt === "string" && typeof value.finishedAt === "string");
  assert(Date.parse(value.finishedAt) >= Date.parse(value.startedAt));
  positive(value.wallMs);
  object(value.command, "original command required");
  exactKeys(value.command, ["executable", "args", "cwd", "env"], "command keys");
  strings(value.command.args, "command args");
  const args = value.command.args;
  const write = args[5] === "--write",
    memory = name.endsWith("/rss/invocation.json");
  const registeredWrite =
    (name.includes("/calibration/") && name.endsWith("/write-raw/invocation.json")) ||
    name.includes("/collection/write-witnesses/");
  assert.equal(write, registeredWrite, "receipt mode differs from its registered raw packet path");
  assert(
    args.length === 6 &&
      args[0] === "--cpu-list" &&
      args[3] === "fmt" &&
      args[4] === "*.vue" &&
      (write || args[5] === "--check"),
  );
  assert.equal(value.command.executable, "/usr/bin/taskset");
  assert(args[2] === context.baseline || args[2] === context.candidate);
  const lane = name.includes("/1t/") ? "1t" : "max";
  assert(name.includes("/1t/") || name.includes("/max/"));
  assert.equal(args[1], lane === "1t" ? context.singleCpu : context.maximumCpu);
  assert.equal(value.status, write ? 0 : 1);
  assert.equal(value.signal, null);
  assert.equal(value.error, null);
  if (memory) {
    natural(value.maxRssBytes, "actual peak RSS");
    assert(value.maxRssBytes > 0);
  } else assert.equal(value.maxRssBytes, null);
  assert.equal(value.streamEncoding, "raw bytes; never decode before retention");
  const directory = name.slice(0, -"/invocation.json".length);
  assert.equal(originalPath(value.rawDir, owner), directory);
  const workload = name.includes("/c2/") ? "c2" : "optional-observer";
  assert(name.includes("/c2/") || name.includes("/optional-observer/"));
  const expectedCwd = !write
    ? context.input[workload]
    : name.includes("/calibration/")
      ? `/home/runner/_work/vize/vize/${owner}/calibration/${workload}/${lane}/baseline-write`
      : `/home/runner/_work/vize/vize/${directory.slice(0, -"/raw".length)}/input`;
  assert.equal(value.command.cwd, expectedCwd, "original exact corpus/write cwd changed");
  object(value.command.env, "original env");
  const env = value.command.env;
  const allowed = [
    "NO_COLOR",
    "VIZE_BENCH",
    "LC_ALL",
    "LANG",
    "PATH",
    "HOME",
    "GOMAXPROCS",
    "RAYON_NUM_THREADS",
    "VIZE_CANON_CACHE_ROOT",
    "XDG_CACHE_HOME",
    "TMPDIR",
    "TMP",
    "TEMP",
  ];
  for (const [key, item] of Object.entries(env))
    assert(allowed.includes(key) && typeof item === "string" && item.length > 0);
  for (const [key, expected] of Object.entries({
    HOME: "/home/runner",
    NO_COLOR: "1",
    VIZE_BENCH: "1",
    LC_ALL: "C",
    LANG: "C",
  }))
    assert.equal(env[key], expected);
  if (lane === "1t") assert.equal(env.RAYON_NUM_THREADS, "1");
  else assert(!Object.hasOwn(env, "RAYON_NUM_THREADS"));
  object(value.cache, "fresh cache roots");
  exactKeys(value.cache, ["policy", "root", "cwdPhysical", "roots", "emptyBefore"], "cache keys");
  assert.equal(value.cache.policy, "per-invocation-supported-roots-v1");
  assert.equal(value.cache.emptyBefore, true);
  assert(
    typeof value.cache.root === "string" &&
      posix.isAbsolute(value.cache.root) &&
      posix.normalize(value.cache.root) === value.cache.root,
  );
  assert(typeof value.command.cwd === "string" && posix.isAbsolute(value.command.cwd));
  const relative = posix.relative(value.command.cwd, value.cache.root);
  assert(relative.startsWith("../") || posix.isAbsolute(relative), "cache physically inside cwd");
  assert.equal(value.cache.cwdPhysical, value.command.cwd);
  const expectedRoots = {
    VIZE_CANON_CACHE_ROOT: value.cache.root + "/canon",
    XDG_CACHE_HOME: value.cache.root + "/xdg",
    TMPDIR: value.cache.root + "/tmp",
    TMP: value.cache.root + "/tmp",
    TEMP: value.cache.root + "/tmp",
  };
  assert.deepEqual(value.cache.roots, expectedRoots);
  for (const [key, expected] of Object.entries(expectedRoots)) assert.equal(env[key], expected);
  roots.set(value.cache.root, (roots.get(value.cache.root) ?? 0) + 1);
  const fingerprint = canonicalHash(
    Object.fromEntries(
      Object.entries(env).filter(
        ([key]) => key !== "RAYON_NUM_THREADS" && !Object.hasOwn(expectedRoots, key),
      ),
    ),
  );
  if (environment.length)
    assert.equal(fingerprint, environment[0], "non-root ordinary environment changed");
  else environment.push(fingerprint);
  object(value.supervisor, "actual supervisor");
  exactKeys(
    value.supervisor,
    ["executable", "args", "timeoutMs", "processGroupTimeout", "noNewInvocationAfterMonotonicMs"],
    "supervisor keys",
  );
  const normal = ["--signal=TERM", "--kill-after=2s", "120s", "/usr/bin/taskset", ...args];
  assert.equal(value.supervisor.executable, memory ? "/usr/bin/time" : "/usr/bin/timeout");
  assert.deepEqual(
    value.supervisor.args,
    memory ? ["-v", "-o", value.rawDir + "/gnu-time.txt", "/usr/bin/timeout", ...normal] : normal,
  );
  assert.equal(value.supervisor.timeoutMs, 120000);
  assert.equal(value.supervisor.processGroupTimeout, true);
  if (name.includes("/calibration/"))
    assert.equal(value.supervisor.noNewInvocationAfterMonotonicMs, null);
  else positive(value.supervisor.noNewInvocationAfterMonotonicMs);
  return {
    canonical: canonicalHash(value),
    wallMs: value.wallMs,
    rss: memory ? value.maxRssBytes : null,
    binary: args[2],
    write,
    startedAt: value.startedAt,
    finishedAt: value.finishedAt,
    deadlineMs:
      typeof value.supervisor.noNewInvocationAfterMonotonicMs === "number"
        ? value.supervisor.noNewInvocationAfterMonotonicMs
        : null,
  };
}
function sameSlot(value: unknown, slot: Slot): asserts value is Slot {
  object(value, "complete original slot");
  exactKeys(value, ["workload", "lane", "stratum", "block", "position", "role"], "slot keys");
  assert.deepEqual(value, slot);
}
export async function auditRaw(options: {
  zip: string;
  entry: ZipEntry;
  plan: VariantPlan;
  state: FrozenFormatterState;
  cohort: Cohort | null;
  limits: ArchiveReadLimits;
  frozenFiles: Map<string, FileDigest>;
}) {
  assertFormatterVariantPlan(options.plan);
  assertFrozenFormatterState(options.state);
  const { plan, state } = options;
  assert.equal(plan.variant, state.variant);
  const invocationContext: InvocationContext = {
    baseline: state.baseline.path,
    candidate: state.candidate.path,
    singleCpu: state.host.singleThreadCpuList,
    maximumCpu: state.host.maximumCpuList,
    input: {
      c2: state.inputs.contexts.c2.input,
      "optional-observer": state.inputs.contexts["optional-observer"].input,
    },
  };
  if (options.cohort !== null) assertFormatterCohort(options.cohort, plan);
  const owner = `formatter-${plan.variant}`,
    slots = new Map(
      plan.slots.map((s) => [`${owner}/collection/roles/${slotKey(s)}/role-evidence.json`, s]),
    );
  const roles = new Map<string, RoleSummary>(),
    invocations = new Map<string, InvocationSummary>(),
    packets = new Map<string, string>(),
    rss = new Map<string, number>();
  const roots = new Map<string, number>(),
    environment: string[] = [],
    errors: { path: string; message: string }[] = [];
  let errorCount = 0,
    journal: unknown = null,
    embeddedCohort: Buffer | null = null,
    stdoutPackets = 0;
  const providerMarkers = new Set<string>(),
    writes: {
      workload: string;
      lane: string;
      role: string;
      directory: string;
      receipt: string;
      packet: string;
    }[] = [];
  const expectedFiles = new Map<string, FileDigest>(),
    snapshotRoots: string[] = [];
  function snapshot(path: string, inventory: Inventory): void {
    snapshotRoots.push(path + "/");
    for (const file of inventory.files) {
      const key = path + "/" + file.path;
      assert(!expectedFiles.has(key));
      expectedFiles.set(key, { bytes: file.bytes, sha256: file.sha256 });
    }
  }
  for (const context of Object.values(state.inputs.contexts))
    snapshot(originalPath(context.input, owner), context.inventory);
  snapshot(originalPath(state.inputs.provider, owner), state.inputs.manifest.vue.inventory);
  for (const cell of plan.cells) {
    const reference: unknown = state.references[`${cell.workload}/${cell.lane}`];
    object(reference, "frozen reference");
    object(reference.baselineWrite, "frozen write");
    assertFormatterInventory(reference.baselineWrite.inventory, "corpus");
    snapshot(
      `${owner}/calibration/${cell.workload}/${cell.lane}/baseline-write`,
      reference.baselineWrite.inventory,
    );
    for (const role of ["A2", "B"])
      snapshot(
        `${owner}/collection/write-witnesses/${cell.workload}/${cell.lane}/${role}/input`,
        reference.baselineWrite.inventory,
      );
  }
  assert.equal(expectedFiles.size, 14111);
  const result = await consumeRawTar({
    zip: options.zip,
    entry: options.entry,
    owner,
    limits: options.limits,
    retain: (name) =>
      name.endsWith(".json") ||
      name.endsWith("observations.jsonl") ||
      name.endsWith("stdout.bin") ||
      name.endsWith("stderr.bin") ||
      name.endsWith("gnu-time.txt"),
    onMember(name, image, data) {
      try {
        if (name.endsWith("stdout.bin")) {
          assert.equal(image.bytes, 0, "entire formatter stdout must remain empty");
          stdoutPackets++;
        } else if (name.endsWith("stderr.bin")) {
          assert(data);
          const write = name.includes("/write-raw/") || name.includes("/write-witnesses/");
          packets.set(
            posix.dirname(name),
            canonicalHash(independentPacket(data, name.includes("/1t/"), write)),
          );
        } else if (name.endsWith("invocation.json"))
          invocations.set(
            posix.dirname(name),
            auditInvocation(parse(data), name, owner, invocationContext, roots, environment),
          );
        else if (name.endsWith("gnu-time.txt")) {
          assert(data);
          const matches = [
            ...utf8.decode(data).matchAll(/Maximum resident set size \(kbytes\):\s*(\d+)/gu),
          ];
          assert.equal(matches.length, 1);
          const bytes = Number(matches[0]![1]) * 1024;
          assert(Number.isSafeInteger(bytes) && bytes > 0);
          rss.set(posix.dirname(name), bytes);
        } else if (
          name.endsWith("collection/provider-before-B.json") ||
          name.endsWith("collection/provider-after.json")
        ) {
          const value = parse(data);
          assertFormatterInventory(value, "provider");
          assert.equal(value.root, state.inputs.provider);
          assert.equal(value.sha256, state.inputs.manifest.vue.inventory.sha256);
          assert.deepEqual(value.files, state.inputs.manifest.vue.inventory.files);
          providerMarkers.add(name);
        } else if (name.endsWith("collection/correctness.json")) {
          const values = parse(data);
          assert(Array.isArray(values) && values.length === 8);
          const seen = new Set<string>();
          for (const value of values) {
            object(value, "whole write witness");
            exactKeys(value, ["cell", "role", "receipt", "output", "packet"], "write witness keys");
            object(value.cell, "frozen write cell");
            const requestedCell = value.cell;
            const cell = plan.cells.find(
              (c) => c.workload === requestedCell.workload && c.lane === requestedCell.lane,
            );
            assert(cell);
            assert.deepEqual(value.cell, cell);
            assert(value.role === "A2" || value.role === "B");
            const key = `${cell.workload}/${cell.lane}/${value.role}`;
            assert(!seen.has(key));
            seen.add(key);
            const reference: unknown = state.references[`${cell.workload}/${cell.lane}`];
            object(reference, "frozen output reference");
            object(reference.baselineWrite, "frozen write output");
            assertFormatterInventory(reference.baselineWrite.inventory, "corpus");
            assertFormatterInventory(value.output, "corpus");
            assert.equal(
              originalPath(value.output.root, owner),
              `${owner}/collection/write-witnesses/${key}/input`,
            );
            assert.deepEqual(value.output.files, reference.baselineWrite.inventory.files);
            assert.equal(value.output.sha256, reference.baselineWrite.inventory.sha256);
            object(value.receipt, "whole write receipt");
            const directory = originalPath(value.receipt.rawDir, owner);
            assert.equal(directory, `${owner}/collection/write-witnesses/${key}/raw`);
            writes.push({
              workload: cell.workload,
              lane: cell.lane,
              role: value.role,
              directory,
              receipt: canonicalHash(value.receipt),
              packet: canonicalHash(value.packet),
            });
          }
        } else if (name.endsWith("role-evidence.json")) {
          const slot = slots.get(name);
          assert(slot, "role outside entire registered schedule");
          const value = parse(data);
          object(value, "role evidence");
          exactKeys(
            value,
            [
              "slot",
              "normalBinary",
              "immutableCorpusSha256Before",
              "immutableCorpusSha256After",
              "requestedCpuList",
              "fileDiscoveryContract",
              "rssScope",
              "receipts",
            ],
            "role evidence keys",
          );
          sameSlot(value.slot, slot);
          const binary = slot.role === "B" ? state.candidate : state.baseline;
          assert.deepEqual(value.normalBinary, { path: binary.path, sha256: binary.sha256 });
          assert.equal(
            value.immutableCorpusSha256Before,
            state.inputs.contexts[slot.workload].inventory.sha256,
          );
          assert.equal(value.immutableCorpusSha256After, value.immutableCorpusSha256Before);
          assert.equal(
            value.requestedCpuList,
            slot.lane === "1t" ? state.host.singleThreadCpuList : state.host.maximumCpuList,
          );
          assert.equal(
            value.fileDiscoveryContract,
            "normal CLI sorts/deduplicates selected paths before Rayon; 1T stream is ordered",
          );
          assert.equal(
            value.rssScope,
            "GNU time process/waited-descendant maximum; separate fresh CLI invocation after latency session",
          );
          assert(Array.isArray(value.receipts));
          const receipts: EmbeddedReceipt[] = [];
          for (const r of value.receipts) {
            object(r, "embedded whole receipt");
            exactKeys(r, ["phase", "receipt", "stdout", "stderr", "packet"], "embedded keys");
            assert(typeof r.phase === "string");
            fileDigest(r.stdout);
            fileDigest(r.stderr);
            receipts.push({
              phase: r.phase,
              receipt: canonicalHash(r.receipt),
              stdout: r.stdout,
              stderr: r.stderr,
              packet: canonicalHash(r.packet),
            });
          }
          roles.set(name, { image, slot, receipts });
        } else if (name.endsWith("collection/observations.jsonl")) {
          assert(data && data[data.length - 1] === 10, "truncated journal");
          journal = utf8
            .decode(data)
            .trimEnd()
            .split("\n")
            .map((line) => JSON.parse(line));
        } else if (name.endsWith("collection/cohort.json")) {
          assert(data);
          embeddedCohort = data;
        }
        if (expectedFiles.has(name))
          assert.deepEqual(
            image,
            expectedFiles.get(name),
            "source/provider/write snapshot bytes changed",
          );
        else
          assert(!snapshotRoots.some((prefix) => name.startsWith(prefix)), "extra snapshot file");
        const frozen = options.frozenFiles.get(name);
        if (frozen)
          assert.deepEqual(
            image,
            frozen,
            "in-place plan/state differs from original pre-B artifact",
          );
      } catch (error: unknown) {
        errorCount++;
        if (errors.length < 1000)
          errors.push({
            path: name,
            message: error instanceof Error ? error.message : String(error),
          });
      }
    },
  });
  for (const [name, image] of expectedFiles)
    assert.deepEqual(
      result.memberDigests.get(name),
      image,
      "missing or mismatched complete snapshot file",
    );
  for (const [name, image] of options.frozenFiles)
    assert.deepEqual(result.memberDigests.get(name), image, "missing original pre-B file");
  const retainedJournalRows = Array.isArray(journal) ? journal.length : 0;
  let candidateStart: number | null = null;
  for (const r of invocations.values())
    if (r.binary === state.candidate.path)
      candidateStart =
        candidateStart === null
          ? Date.parse(r.startedAt)
          : Math.min(candidateStart, Date.parse(r.startedAt));
  const firstBStartedAt = candidateStart === null ? null : new Date(candidateStart).toISOString();
  if (options.cohort === null)
    return {
      status: "HOLD",
      scope: "complete raw retention audit of incomplete campaign; no subset inference",
      files: result.files,
      expandedBytes: result.expandedBytes,
      compressed: result.compressed,
      invocations: invocations.size,
      validStderrPackets: packets.size,
      stdoutPackets,
      roles: roles.size,
      retainedJournalRows,
      expectedRows: plan.slots.length,
      snapshotFiles: expectedFiles.size,
      errorCount,
      firstErrors: errors,
      firstBStartedAt,
      performanceInference: false,
    };
  assert.equal(errorCount, 0, "raw domain audit has failures");
  assert.equal(providerMarkers.size, 2, "complete before/after provider observations required");
  assert.equal(writes.length, 8, "entire A2/B write witness matrix required");
  for (const write of writes) {
    const actual = invocations.get(write.directory);
    assert(actual);
    assert.equal(actual.canonical, write.receipt);
    assert.equal(actual.write, true);
    assert.equal(actual.binary, write.role === "B" ? state.candidate.path : state.baseline.path);
    assert.equal(packets.get(write.directory), write.packet);
  }
  const deadlineValues = new Set(
    [...invocations.values()].filter((r) => r.deadlineMs !== null).map((r) => r.deadlineMs),
  );
  assert.equal(
    deadlineValues.size,
    1,
    "whole collection changed its one original monotonic deadline",
  );
  assert.equal(
    result.memberDigests.get(originalPath(state.host.manifest, owner))?.sha256,
    state.host.manifestSha256,
    "original host manifest missing or changed",
  );
  assert(embeddedCohort);
  assert.deepEqual(parse(embeddedCohort), options.cohort);
  assert.deepEqual(journal, options.cohort.observations);
  assert.equal(roles.size, 1728);
  assert.equal(rss.size, 1728);
  const expectedInvocations = new Map<string, string>();
  for (const row of options.cohort.observations) {
    const name = `${owner}/collection/roles/${slotKey(row)}/role-evidence.json`,
      role = roles.get(name);
    assert(role);
    assert.equal(role.image.sha256, row.evidenceSha256);
    const cell = plan.cells.find(
      (cell) => cell.workload === row.workload && cell.lane === row.lane,
    );
    assert(cell);
    assert.deepEqual(
      role.receipts.map((r) => r.phase),
      [...Array.from({ length: cell.repetitions }, (_, i) => `latency-${i}`), "rss"],
    );
    const durations: number[] = [];
    for (const embedded of role.receipts) {
      const directory = posix.dirname(name) + "/" + embedded.phase,
        actual = invocations.get(directory);
      assert(actual);
      const binary = row.role === "B" ? state.candidate.path : state.baseline.path;
      expectedInvocations.set(directory, binary);
      assert.equal(actual.canonical, embedded.receipt);
      assert.equal(actual.binary, binary);
      assert.equal(actual.write, false);
      assert.deepEqual(result.memberDigests.get(directory + "/stdout.bin"), embedded.stdout);
      assert.deepEqual(result.memberDigests.get(directory + "/stderr.bin"), embedded.stderr);
      assert.equal(packets.get(directory), embedded.packet);
      if (embedded.phase === "rss") {
        assert.equal(actual.rss, row.peakRssBytes);
        assert.equal(rss.get(directory), row.peakRssBytes);
      } else {
        assert.equal(actual.rss, null);
        durations.push(actual.wallMs);
      }
    }
    assert.deepEqual(durations, row.latencyDurationsMs);
    assert.deepEqual(row.latencyExitCodes, Array(cell.repetitions).fill(1));
    assert.equal(row.rssExitCode, 1);
  }
  for (const cell of plan.cells) {
    const reference: unknown = state.references[`${cell.workload}/${cell.lane}`];
    object(reference, "calibration reference");
    assert(Array.isArray(reference.receipts));
    object(reference.baselineWrite, "baseline write receipt");
    const receipts: unknown[] = reference.receipts.map((r) => {
      object(r, "calibration receipt");
      return r.receipt;
    });
    receipts.push(reference.baselineWrite.receipt);
    for (const value of receipts) {
      object(value, "original A-only receipt");
      const directory = originalPath(value.rawDir, owner),
        actual = invocations.get(directory);
      assert(actual);
      assert.equal(actual.canonical, canonicalHash(value));
      expectedInvocations.set(directory, state.baseline.path);
    }
    for (let stratum = 0; stratum < 24; stratum++)
      expectedInvocations.set(
        `${owner}/collection/stratum-warmup/${cell.workload}/${cell.lane}/${stratum}`,
        state.baseline.path,
      );
    for (const role of ["A2", "B"])
      expectedInvocations.set(
        `${owner}/collection/write-witnesses/${cell.workload}/${cell.lane}/${role}/raw`,
        role === "B" ? state.candidate.path : state.baseline.path,
      );
  }
  assert.deepEqual([...invocations.keys()].sort(), [...expectedInvocations.keys()].sort());
  assert.deepEqual([...packets.keys()].sort(), [...expectedInvocations.keys()].sort());
  assert.equal(stdoutPackets, expectedInvocations.size);
  for (const [directory, binary] of expectedInvocations)
    assert.equal(invocations.get(directory)?.binary, binary);
  assert.equal(
    invocations.size,
    plan.cells.reduce((n, cell) => n + 432 * cell.repetitions, 1860),
  );
  return {
    status: "PASS",
    scope:
      "whole archived raw custody only; independent statistics and product readiness remain separate",
    files: result.files,
    expandedBytes: result.expandedBytes,
    compressed: result.compressed,
    invocations: invocations.size,
    validStderrPackets: packets.size,
    stdoutPackets,
    roles: roles.size,
    retainedJournalRows,
    expectedRows: 1728,
    rss: rss.size,
    snapshotFiles: expectedFiles.size,
    errorCount,
    firstErrors: errors,
    firstBStartedAt,
    rootNames: roots.size,
    reusedNamesAfterCleanup: [...roots.values()].reduce((n, count) => n + count - 1, 0),
    performanceInference: false,
  };
}
