import assert from "node:assert/strict";
import test from "node:test";
import { auditInvocation, type InvocationContext } from "./raw.ts";
import { object } from "../native-cache/cache-campaign-schema.ts";

const owner = "formatter-F4",
  name = owner + "/calibration/c2/1t/warmup-0/invocation.json";
function fixture() {
  const context: InvocationContext = {
    baseline: "/home/runner/_work/vize/vize/binaries/base/vize",
    candidate: "/home/runner/_work/vize/vize/binaries/head/vize",
    singleCpu: "1",
    maximumCpu: "1,2,3",
    input: {
      c2: "/home/runner/_work/vize/vize/formatter-F4/inputs/c2",
      "optional-observer": "/home/runner/_work/vize/vize/formatter-F4/inputs/optional-observer",
    },
  };
  const args = ["--cpu-list", "1", context.baseline, "fmt", "*.vue", "--check"],
    root = "/tmp/invocation-cache-one";
  const roots = {
    VIZE_CANON_CACHE_ROOT: root + "/canon",
    XDG_CACHE_HOME: root + "/xdg",
    TMPDIR: root + "/tmp",
    TMP: root + "/tmp",
    TEMP: root + "/tmp",
  };
  const receipt = {
    startedAt: "2026-12-03T01:00:00.000Z",
    finishedAt: "2026-12-03T01:00:00.025Z",
    command: {
      executable: "/usr/bin/taskset",
      args,
      cwd: context.input.c2,
      env: {
        HOME: "/home/runner",
        PATH: "/usr/bin:/bin",
        NO_COLOR: "1",
        VIZE_BENCH: "1",
        LC_ALL: "C",
        LANG: "C",
        RAYON_NUM_THREADS: "1",
        ...roots,
      },
    },
    supervisor: {
      executable: "/usr/bin/timeout",
      args: ["--signal=TERM", "--kill-after=2s", "120s", "/usr/bin/taskset", ...args],
      timeoutMs: 120000,
      processGroupTimeout: true,
      noNewInvocationAfterMonotonicMs: null,
    },
    status: 1,
    signal: null,
    error: null,
    wallMs: 25,
    maxRssBytes: null,
    rawDir: "/home/runner/_work/vize/vize/" + name.slice(0, -"/invocation.json".length),
    streamEncoding: "raw bytes; never decode before retention",
    cache: {
      policy: "per-invocation-supported-roots-v1",
      root,
      cwdPhysical: context.input.c2,
      roots,
      emptyBefore: true,
    },
  };
  return { context, receipt };
}
test("whole original direct CLI receipt retains status/args/environment/root and supervisor joins", () => {
  const { receipt, context } = fixture(),
    roots = new Map<string, number>(),
    environments: string[] = [];
  const value = auditInvocation(receipt, name, owner, context, roots, environments);
  assert.equal(value.wallMs, 25);
  assert.equal(value.rss, null);
  assert.equal(value.binary, context.baseline);
  assert.equal(value.write, false);
  assert.deepEqual(auditInvocation(receipt, name, owner, context, roots, environments), value);
  assert.equal(
    roots.get(receipt.cache.root),
    2,
    "reused spelling after cleanup is counted rather than falsely claiming simultaneous cache sharing",
  );
});
test("raw receipt resource/semantic faults cannot become a product result", () => {
  const mutations: ((value: Record<string, unknown>) => void)[] = [
    (v) => {
      v.status = 0;
    },
    (v) => {
      v.status = null;
    },
    (v) => {
      v.signal = "SIGKILL";
    },
    (v) => {
      v.error = "capture failed";
    },
    (v) => {
      v.wallMs = NaN;
    },
    (v) => {
      v.maxRssBytes = 1;
    },
    (v) => {
      object(v.command, "command");
      v.command.cwd = "/wrong-corpus";
    },
    (v) => {
      object(v.command, "command");
      object(v.command.env, "env");
      v.command.env.RUSTFLAGS = "-Copt-level=0";
    },
    (v) => {
      object(v.command, "command");
      object(v.command.env, "env");
      v.command.env.HOME = "/tmp/changed-home";
    },
    (v) => {
      object(v.command, "command");
      assert(Array.isArray(v.command.args));
      v.command.args[1] = "0,1,2";
    },
    (v) => {
      object(v.command, "command");
      assert(Array.isArray(v.command.args));
      v.command.args[2] = "/tmp/unregistered-binary";
    },
    (v) => {
      object(v.cache, "cache");
      v.cache.emptyBefore = false;
    },
    (v) => {
      object(v.cache, "cache");
      object(v.command, "command");
      v.cache.root = v.command.cwd;
    },
    (v) => {
      object(v.cache, "cache");
      object(v.cache.roots, "roots");
      v.cache.roots.VIZE_CANON_CACHE_ROOT = "/tmp/shared";
    },
    (v) => {
      object(v.supervisor, "supervisor");
      v.supervisor.processGroupTimeout = false;
    },
    (v) => {
      object(v.supervisor, "supervisor");
      v.supervisor.timeoutMs = 999999;
    },
    (v) => {
      v.rawDir = "/home/runner/_work/vize/vize/foreign/raw";
    },
    (v) => {
      v.startedAt = "not-a-date";
    },
    (v) => {
      v.finishedAt = "2026-12-03T00:00:00.000Z";
    },
    (v) => {
      v.extra = "unreported field";
    },
  ];
  for (const mutate of mutations) {
    const { receipt, context } = fixture();
    const value: unknown = structuredClone(receipt);
    object(value, "fixture");
    mutate(value);
    assert.throws(() => auditInvocation(value, name, owner, context, new Map(), []));
  }
});

test("a normal stratum warmup cannot forge a consistent write argv/status/cwd receipt", () => {
  const { receipt, context } = fixture();
  const warmup = `${owner}/collection/stratum-warmup/c2/1t/0/invocation.json`;
  const value: unknown = structuredClone(receipt);
  object(value, "synthetic changed warmup");
  object(value.command, "command");
  object(value.supervisor, "supervisor");
  object(value.cache, "cache");
  assert(Array.isArray(value.command.args) && Array.isArray(value.supervisor.args));
  value.command.args[value.command.args.length - 1] = "--write";
  value.supervisor.args[value.supervisor.args.length - 1] = "--write";
  value.status = 0;
  value.rawDir = `/home/runner/_work/vize/vize/${warmup.slice(0, -"/invocation.json".length)}`;
  assert(typeof value.rawDir === "string");
  value.command.cwd = `${value.rawDir.slice(0, -"/raw".length)}/input`;
  value.cache.cwdPhysical = value.command.cwd;
  value.supervisor.noNewInvocationAfterMonotonicMs = 4_200_000;
  assert.throws(
    () => auditInvocation(value, warmup, owner, context, new Map(), []),
    /receipt mode differs from its registered raw packet path/u,
  );
});
