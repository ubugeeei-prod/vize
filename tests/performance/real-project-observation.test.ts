import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { deserialize } from "node:v8";
import { preserveSession, settleOriginal } from "./support/real-project-observation.ts";
import {
  observeRequests,
  snapshot,
  type RequestObservation,
  type Snapshot,
} from "./support/real-project-observation-requests.ts";
import {
  auditRssFile,
  samplerDeadlineMs,
  boundedSamplerCleanup,
  assertNoSurvivors,
  type CleanupHooks,
  type CleanupTarget,
  type Status,
} from "./support/real-project-observation-rss.ts";

type Request = Parameters<typeof observeRequests>[0]["request"];
function decoded(value: Snapshot | null | undefined): unknown {
  assert.ok(value !== undefined && value !== null);
  return deserialize(Buffer.from(value.base64, "base64")) as unknown;
}
function collector() {
  const errors: unknown[] = [];
  const rows: RequestObservation[] = [];
  const fail = (_stage: string, error: unknown) => {
    errors.push(error);
  };
  const observe = (stage: string, operation: () => void) => {
    try {
      operation();
    } catch (error) {
      fail(stage, error);
    }
  };
  return { errors, rows, fail, observe };
}

void test("all four arguments, following identity, promise identity and result identity survive", async () => {
  const data = {
    items: [{ label: "full", documentation: { kind: "markdown", value: "**complete**" } }],
  };
  const pending = Promise.resolve<unknown>(data);
  const params = {
    textDocument: { uri: "file:///fixture.vue" },
    position: { line: 1, character: 2 },
  };
  const following = (_id: number) => [];
  let called = 0;
  const target: { request: Request } = {
    request(...args) {
      assert.equal(args.length, 4);
      assert.equal(args[0], "textDocument/completion");
      assert.equal(args[1], params);
      assert.equal(args[2], 1234);
      assert.equal(args[3], following);
      called += 1;
      return pending;
    },
  };
  const log = collector();
  observeRequests(target, log.rows, log.fail, log.observe);
  const returned = target.request("textDocument/completion", params, 1234, following);
  assert.equal(returned, pending);
  assert.equal(await returned, data);
  assert.equal(called, 1);
  assert.deepEqual(log.errors, []);
  assert.deepEqual(decoded(log.rows[0].params), params);
  assert.deepEqual(decoded(log.rows[0].outcome?.value), data);
});
void test("rejection identity and all own request-error properties survive", async () => {
  const error = Object.assign(new Error("original"), {
    code: -32801,
    data: { nested: ["full", 42] },
    id: 9,
    method: "definition",
  });
  const pending = Promise.reject<unknown>(error);
  const target: { request: Request } = { request: () => pending };
  const log = collector();
  observeRequests(target, log.rows, log.fail, log.observe);
  const returned = target.request("definition", undefined);
  assert.equal(returned, pending);
  await assert.rejects(returned, (caught: unknown) => caught === error);
  const properties = log.rows[0].outcome?.value?.errorOwnProperties;
  assert.ok(properties !== undefined);
  const values = Object.fromEntries(
    properties.map((property) => [
      property.name,
      deserialize(Buffer.from(property.base64, "base64")) as unknown,
    ]),
  );
  assert.deepEqual(values.data, error.data);
  assert.equal(values.code, error.code);
  assert.equal(values.id, error.id);
  assert.equal(values.method, error.method);
  assert.deepEqual(log.errors, []);
});
void test("undefined rejection is still an original failure", async () => {
  const result = await settleOriginal(() => Promise.reject(undefined));
  assert.equal(result.failed, true);
  assert.equal(result.passed, false);
  assert.ok(result.failed);
  assert.equal(result.error, undefined);
  assert.equal(decoded(snapshot(undefined)), undefined);
});
void test("observer clone failure cannot replace fulfillment or skip the original call", async () => {
  const data = { original: true };
  const pending = Promise.resolve<unknown>(data);
  const target: { request: Request } = { request: () => pending };
  const log = collector();
  observeRequests(target, log.rows, log.fail, log.observe);
  const returned = target.request("unchanged", { unsupportedFunction: () => undefined });
  assert.equal(returned, pending);
  assert.equal(await returned, data);
  assert.ok(log.errors.length > 0);
});
void test("even a throwing observation hook cannot replace an original request", async () => {
  const data = {};
  const pending = Promise.resolve<unknown>(data);
  const target: { request: Request } = { request: () => pending };
  const log = collector();
  observeRequests(target, log.rows, log.fail, () => {
    throw new Error("observer hook");
  });
  const returned = target.request("unchanged", {});
  assert.equal(returned, pending);
  assert.equal(await returned, data);
  assert.ok(log.errors.length > 0);
});
void test("synchronous original error remains the same thrown value", () => {
  const original = { thrown: "original" };
  const target: { request: Request } = {
    request() {
      throw original;
    },
  };
  const log = collector();
  observeRequests(target, log.rows, log.fail, log.observe);
  assert.throws(
    () => target.request("unchanged", {}),
    (error: unknown) => error === original,
  );
  assert.equal(log.rows[0].outcome?.status, "threw");
});

void test("observer setup failure cannot prevent original finally cleanup", async () => {
  let cleaned = 0;
  const session = {
    shutdown() {
      cleaned += 1;
    },
  };
  const errors: unknown[] = [];
  const result = await settleOriginal(async () => {
    const actual = preserveSession(
      () => session,
      () => {
        throw new Error("observer setup");
      },
      (_stage, error) => {
        errors.push(error);
      },
    );
    assert.equal(actual, session);
    try {
      return "original result";
    } finally {
      actual.shutdown();
    }
  });
  assert.ok(result.passed);
  assert.equal(result.value, "original result");
  assert.equal(cleaned, 1);
  assert.equal(errors.length, 1);
});

void test("raw RSS accepts positive exact custody and rejects corruption", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "rss-observer-format-"));
  const destination = path.join(directory, "rss.jsonl");
  const anchor = { pid: 101, startTicks: "10", spawnNs: "1000000000" };
  const root = { path: "/fixture/vize", sha256: "1".repeat(64) };
  const native = { path: "/fixture/typescript", sha256: "2".repeat(64) };
  const rootMember = {
    pid: 101,
    parentPid: 1,
    startTicks: "10",
    state: "S",
    rssKiB: 100,
    executable: root.path,
    executableSha256: root.sha256,
  };
  const nativeMember = {
    pid: 102,
    parentPid: 101,
    startTicks: "11",
    state: "S",
    rssKiB: 200,
    executable: native.path,
    executableSha256: native.sha256,
  };
  const rows: Array<Record<string, unknown>> = [
    {
      kind: "start",
      pid: 101,
      startTicks: "10",
      ns: "1050000000",
      intervalMs: 50,
      deadlineMs: samplerDeadlineMs,
      clock: "CLOCK_MONOTONIC",
    },
    { kind: "sample", ns: "1100000000", scanMs: 1.25, members: [rootMember, nativeMember] },
    { kind: "sample", ns: "1150000000", scanMs: 0.5, members: [] },
    {
      kind: "finish",
      ns: "1200000000",
      stopped: true,
      deadlineMs: samplerDeadlineMs,
      failure: null,
      survivorsBeforeForcedCleanup: [],
    },
  ];
  const write = (values: unknown[]) =>
    fs.writeFileSync(destination, values.map((value) => JSON.stringify(value)).join("\n") + "\n");
  try {
    write(rows);
    assert.throws(() => auditRssFile({ destination, anchor }, root, root), /native/u);
    assert.throws(
      () =>
        auditRssFile({ destination, anchor }, root, { path: "/copied-root", sha256: root.sha256 }),
      /native/u,
    );
    const result = auditRssFile({ destination, anchor }, root, native);
    assert.equal(result.sampledRootMaxKiB, 100);
    assert.equal(result.sampledTreeMaxKiB, 300);
    assert.deepEqual(result.rawSampleGapsMs, [50, 50]);
    assert.deepEqual(result.rawScanMs, [1.25, 0.5]);
    for (const invalid of [
      { ...nativeMember, parentPid: 999 },
      { ...rootMember, rssKiB: 0 },
      { ...rootMember, executableSha256: "3".repeat(64) },
      { ...rootMember, startTicks: "99" },
    ]) {
      write([rows[0], { ...rows[1], members: [invalid] }, rows[2], rows[3]]);
      assert.throws(() => auditRssFile({ destination, anchor }, root, native));
    }
    write([
      rows[0],
      rows[1],
      rows[2],
      { ...rows[3], failure: "RSS sampler exceeded finite deadline" },
    ]);
    assert.throws(() => auditRssFile({ destination, anchor }, root, native));
    write(rows.slice(0, -1));
    assert.throws(() => auditRssFile({ destination, anchor }, root, native));
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

void test("request startedNs and elapsedNs use one exact dispatch clock", async () => {
  const log = collector();
  const pending = Promise.resolve<unknown>("original");
  const target: { request: Request } = { request: () => pending };
  const instants = [100n, 140n];
  let reads = 0;
  observeRequests(target, log.rows, log.fail, log.observe, () => {
    const value = instants[reads];
    assert.ok(value !== undefined);
    reads += 1;
    return value;
  });
  assert.equal(target.request("clock", {}), pending);
  await pending;
  assert.equal(reads, 2);
  assert.equal(log.rows[0].startedNs, "100");
  assert.equal(log.rows[0].elapsedNs, "40");
  assert.deepEqual(log.errors, []);
});
function cleanupFixture(mode: "graceful" | "killed" | "survivor", initialNow = 0) {
  let now = initialNow;
  let killed = false;
  const waits: number[] = [];
  const failures: string[] = [];
  const status: Status = { code: 0, signal: null };
  const closed = new Promise<Status>(() => undefined);
  const target: CleanupTarget = {
    closed,
    anchor: { pid: 501, startTicks: "50" },
    stop() {},
    killSampler() {
      killed = true;
    },
  };
  const hooks: CleanupHooks = {
    now: () => now,
    async wait(_closed, milliseconds) {
      waits.push(milliseconds);
      if (mode === "graceful" || (mode === "killed" && killed)) {
        now += 10;
        return mode === "graceful" ? status : { code: null, signal: "SIGKILL" };
      }
      now += milliseconds;
      return null;
    },
    read(pid) {
      if (mode !== "survivor") throw Object.assign(new Error("gone"), { code: "ENOENT" });
      return { pid, parentPid: 1, startTicks: "50", state: "S", userTicks: "1", systemTicks: "1" };
    },
  };
  return { target, hooks, waits, failures, now: () => now, killed: () => killed };
}
void test("sampler cleanup reserves kill confirmation inside the same three seconds", async () => {
  for (const mode of ["graceful", "killed", "survivor"] as const) {
    const fixture = cleanupFixture(mode);
    const result = await boundedSamplerCleanup(
      fixture.target,
      (stage) => {
        fixture.failures.push(stage);
      },
      fixture.hooks,
    );
    assert.ok(fixture.now() <= 3_000);
    assert.equal(fixture.waits[0], 2_000);
    assert.equal(result.forcedStop, mode !== "graceful");
    assert.equal(fixture.killed(), mode !== "graceful");
    assert.equal(result.cleanupFailed, mode === "survivor");
    assert.equal(result.deathConfirmed, mode !== "survivor");
    if (mode === "survivor") {
      assert.deepEqual(fixture.waits, [2_000, 1_000]);
      assert.ok(fixture.failures.includes("sampler-cleanup-failed"));
    }
  }
  const shared = cleanupFixture("survivor", 2_500);
  const result = await boundedSamplerCleanup(shared.target, () => undefined, shared.hooks, 0);
  assert.deepEqual(shared.waits, [0, 500]);
  assert.equal(shared.now(), 3_000);
  assert.equal(result.cleanupFailed, true);
});
void test("known root and sampler are both inspected even after RSS rejection", () => {
  const visited: number[] = [];
  assert.throws(() => {
    try {
      throw new Error("raw RSS rejected");
    } finally {
      assertNoSurvivors(
        [
          { pid: 101, startTicks: "10" },
          { pid: 501, startTicks: "50" },
        ],
        (pid) => {
          visited.push(pid);
          return {
            pid,
            parentPid: 1,
            startTicks: pid === 101 ? "10" : "50",
            state: "S",
            userTicks: "1",
            systemTicks: "1",
          };
        },
      );
    }
  }, /custody failures/u);
  assert.deepEqual(visited, [101, 501]);
});
