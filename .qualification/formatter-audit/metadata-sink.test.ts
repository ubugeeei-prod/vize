/** Actual temporary FDs, with explicit actual-write/close fault controls. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  closeSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createDurableMetadataSink, type SafeMetadataFinal } from "./metadata-sink.ts";
const hash = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
const final = (complete = false): SafeMetadataFinal => ({
  phase: complete ? "complete" : "metadata-body",
  complete,
  officialRequests: 1,
  officialStatus: 200,
  failureKind: complete ? null : "Error",
});
async function temporary(effect: (owner: string) => void | Promise<void>) {
  const owner = realpathSync(mkdtempSync(join(tmpdir(), "formatter-durable-metadata-")));
  try {
    await effect(owner);
  } finally {
    rmSync(owner, { recursive: true, force: true });
  }
}
function journal(path: string): Record<string, unknown>[] {
  return readFileSync(path, "utf8")
    .trimEnd()
    .split("\n")
    .map((line) => {
      const value: unknown = JSON.parse(line);
      assert(value !== null && typeof value === "object" && !Array.isArray(value));
      return Object.fromEntries(Object.entries(value));
    });
}
test("real raw FD and safe HTTP status/header journal exist before parse and close before final semantic record", async () => {
  await temporary((owner) => {
    const sink = createDurableMetadataSink(owner, Date.now() + 5000);
    sink.begin("run");
    const initial = journal(join(owner, "run.metadata.jsonl"));
    assert.equal(initial[0]!.event, "intent");
    assert.equal(initial[0]!.httpStatus, null);
    assert.equal(initial[0]!.complete, false);
    sink.recordResponse(
      "run",
      200,
      new Headers({
        "content-type": "application/json; charset=utf-8",
        "content-length": "7",
        location: "https://signed.invalid/?sig=SECRET",
        authorization: "Bearer TOKEN",
        "transfer-encoding": "chunked",
      }),
    );
    sink.append("run", Buffer.from('{"x":1}'));
    assert.equal(
      readFileSync(join(owner, "run.raw"), "utf8"),
      '{"x":1}',
      "actual raw file precedes parser",
    );
    assert.equal(sink.state("run").rawFsynced, true);
    assert.equal(sink.state("run").rawClosed, false);
    sink.endBody("run");
    const beforeParse = sink.state("run");
    assert(
      beforeParse.rawEOF &&
        beforeParse.rawFsynced &&
        beforeParse.rawClosed &&
        beforeParse.actualFileVerified,
    );
    assert.equal(beforeParse.bytes, 7);
    assert.equal(beforeParse.sha256, hash('{"x":1}'));
    assert.equal(beforeParse.complete, false);
    sink.finish("run", final(true));
    const state = sink.state("run");
    assert(state.complete && state.finalReceiptWritten);
    assert.equal(state.authentication, "pending");
    assert.equal(state.hardKillOutcome, "unknown");
    const text = readFileSync(state.journalPath, "utf8");
    assert(!text.includes("SECRET"));
    assert(!text.includes("TOKEN"));
    assert(!text.includes("location"));
    const rows = journal(state.journalPath);
    assert.equal(rows.at(-1)!.event, "final");
    assert.equal(rows.at(-1)!.finalReceiptWritten, true);
    assert.throws(() => sink.begin("run"), /once/);
  });
});
test("unsafe whitelisted values are retained only as length/hash and fixed labels cannot escape the owner", async () => {
  await temporary((owner) => {
    const sink = createDurableMetadataSink(owner, Date.now() + 5000);
    assert.throws(() => Reflect.apply(sink.begin, sink, ["../foreign"]));
    assert.deepEqual(readdirSync(owner), []);
    sink.begin("jobs");
    sink.recordResponse(
      "jobs",
      502,
      new Headers({
        "content-type": "https://signed.invalid/?sig=SECRET",
        "content-length": "TOKEN",
        "content-encoding": "foreign-secret",
        "transfer-encoding": "signed-secret",
      }),
    );
    sink.endBody("jobs");
    sink.finish("jobs", final(false));
    const state = sink.state("jobs"),
      text = readFileSync(state.journalPath, "utf8");
    assert(
      !text.includes("SECRET") &&
        !text.includes("TOKEN") &&
        !text.includes("foreign-secret") &&
        !text.includes("signed-secret"),
    );
    assert.equal(state.httpStatus, 502);
    assert.equal(state.complete, false);
    assert.deepEqual(state.headers["content-length"], {
      rejected: true,
      bytes: 5,
      sha256: hash("TOKEN"),
    });
  });
});
test("actual partial raw write followed by failure reports actual FD bytes/hash and never transport counters", async () => {
  await temporary((owner) => {
    let fault = true;
    const sink = createDurableMetadataSink(owner, Date.now() + 5000, {
      write(fd, bytes, offset, length, kind) {
        if (kind === "raw" && fault) {
          fault = false;
          writeSync(fd, bytes, offset, 3);
          throw new Error("injected actual partial write fault");
        }
        return writeSync(fd, bytes, offset, length);
      },
    });
    sink.begin("artifacts");
    sink.recordResponse("artifacts", 200, new Headers({ "content-type": "application/json" }));
    assert.throws(() => sink.append("artifacts", Buffer.from("abcdef")));
    sink.finish("artifacts", final(false));
    const state = sink.state("artifacts");
    assert.equal(readFileSync(state.rawPath, "utf8"), "abc");
    assert.equal(state.bytes, 3);
    assert.equal(state.sha256, hash("abc"));
    assert(state.actualFileVerified && state.rawWriteFailed && state.rawFsynced && state.rawClosed);
    assert.equal(state.complete, false);
    assert.equal(state.rawEOF, false);
    assert.equal(journal(state.journalPath).at(-1)!.bytes, 3);
  });
});
test("real raw close fault and final journal failure preserve whole body but cannot complete", async () => {
  await temporary((owner) => {
    let closeFault = true;
    const sink = createDurableMetadataSink(owner, Date.now() + 5000, {
      close(fd, kind) {
        closeSync(fd);
        if (kind === "raw" && closeFault) {
          closeFault = false;
          throw new Error("injected after real raw close");
        }
      },
    });
    sink.begin("run");
    sink.append("run", Buffer.from("body"));
    assert.throws(() => sink.endBody("run"));
    sink.finish("run", final(false));
    const state = sink.state("run");
    assert.equal(statSync(state.rawPath).size, 4);
    assert(
      state.rawCloseFailed &&
        state.rawClosed &&
        state.rawEOF &&
        state.rawFsynced &&
        state.actualFileVerified,
    );
    assert.equal(state.complete, false);
  });
  await temporary((owner) => {
    let failFinal = false;
    const sink = createDurableMetadataSink(owner, Date.now() + 5000, {
      write(fd, bytes, offset, length, kind) {
        if (kind === "journal" && failFinal) throw new Error("injected journal fault");
        return writeSync(fd, bytes, offset, length);
      },
    });
    sink.begin("jobs");
    sink.append("jobs", Buffer.from("{}"));
    sink.endBody("jobs");
    failFinal = true;
    assert.throws(() => sink.finish("jobs", final(true)));
    const state = sink.state("jobs");
    assert.equal(readFileSync(state.rawPath, "utf8"), "{}");
    assert(state.rawClosed && state.rawFsynced);
    assert(state.journalFailed);
    assert.equal(state.complete, false);
    assert.equal(state.finalReceiptWritten, false);
  });
});
test("expired or aliased owners and expired pre-write boundary do not create or append evidence", async () => {
  await temporary(async (owner) => {
    assert.throws(() => createDurableMetadataSink(owner, Date.now() - 1));
    assert.deepEqual(readdirSync(owner), []);
    const alias = join(owner, "alias");
    symlinkSync(owner, alias, "dir");
    assert.throws(() => createDurableMetadataSink(alias, Date.now() + 5000));
    rmSync(alias);
    assert.throws(() => createDurableMetadataSink(owner + "/.", Date.now() + 5000));
    const sink = createDurableMetadataSink(owner, Date.now() + 35);
    sink.begin("run");
    const before = readFileSync(join(owner, "run.metadata.jsonl"));
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.throws(() => sink.append("run", Buffer.from("late")), /deadline/);
    sink.finish("run", final(false));
    assert.equal(statSync(join(owner, "run.raw")).size, 0);
    assert.deepEqual(readFileSync(join(owner, "run.metadata.jsonl")), before);
    assert.equal(sink.state("run").complete, false);
    assert.equal(sink.state("run").finalReceiptWritten, false);
  });
});

test("unreported partial FD write with expired cleanup budget stays explicitly unknown, never an empty-file claim", async () => {
  await temporary(async (owner) => {
    const end = Date.now() + 150;
    const sink = createDurableMetadataSink(owner, end, {
      write(fd, bytes, offset, length, kind) {
        if (kind === "raw") {
          writeSync(fd, bytes, offset, 3);
          throw new Error("actual unreported prefix");
        }
        return writeSync(fd, bytes, offset, length);
      },
    });
    sink.begin("run");
    assert.throws(() => sink.append("run", Buffer.from("abcdef")));
    await new Promise((resolve) => setTimeout(resolve, Math.max(1, end - Date.now() + 10)));
    sink.finish("run", final(false));
    const state = sink.state("run");
    assert.equal(readFileSync(state.rawPath, "utf8"), "abc");
    assert.equal(state.actualFileVerified, false);
    assert.equal(state.bytes, null);
    assert.equal(state.sha256, null);
    assert.equal(state.finalReceiptWritten, false);
    assert.equal(state.complete, false);
    assert.equal(state.hardKillOutcome, "unknown");
  });
});
