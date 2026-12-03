/** Fake fetch/streams and bounded temporary files only. Never real HTTP. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  closeSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { SOURCES } from "../registration/prepare-registration.ts";
import {
  AUDIT_CAMPAIGN,
  AUDIT_COHORT_ARTIFACTS,
  AUDIT_REQUIRED_ARTIFACTS,
  officialArtifactUrl,
  officialArtifactListUrl,
  officialJobsUrl,
  officialRunUrl,
  type AuditArtifactBinding,
  type AuditContract,
} from "./contract.ts";
import {
  AuditTransportError,
  downloadArtifactOnce,
  fetchAuditMetadata,
  type AuditFetch,
} from "./transport.ts";
import {
  createDurableMetadataSink,
  METADATA_JOURNAL_ALLOWANCE_BYTES,
  METADATA_JOURNAL_BYTES_PER_LABEL,
} from "./metadata-sink.ts";
const hash = (body: Uint8Array | string) => createHash("sha256").update(body).digest("hex");
const TOKEN = "ghp_SYNTHETIC_DO_NOT_LOG",
  SIGNED =
    "https://productionresultssa1.blob.core.windows.net/actions-results/synthetic.zip?sig=SIGNED_DO_NOT_LOG";
const deadline = () => Date.now() + 5_000;
function binding(body: Buffer): AuditArtifactBinding {
  return {
    id: 1234,
    name: "formatter-raw-F4",
    bytes: body.length,
    sha256: hash(body),
    expired: false,
    runId: 47007638253,
    runAttempt: 1,
    headSha: AUDIT_CAMPAIGN.headSha,
  };
}
function contract(): AuditContract {
  const names = [...AUDIT_REQUIRED_ARTIFACTS, ...AUDIT_COHORT_ARTIFACTS];
  return {
    schema: "vize.formatter-retained-raw-audit",
    version: 1,
    repository: AUDIT_CAMPAIGN.repository,
    run: {
      id: 47007638253,
      attempt: 1,
      workflowId: 398335757,
      headSha: AUDIT_CAMPAIGN.headSha,
      status: "completed",
      conclusion: "success",
    },
    sources: structuredClone(SOURCES),
    artifacts: names.map((name, index) => ({
      ...binding(Buffer.from(`fixture-${index}`)),
      id: 1000 + index,
      name,
    })),
    limits: {
      workMinutes: 25,
      jobMinutes: 30,
      archiveReserveMinutes: 5,
      maximumZipBytes: 10,
      oneNativeElfBytes: 100,
      protocolAllowanceBytes: 67108864,
    },
  };
}
function chunks(parts: readonly Uint8Array[]): ReadableStream<Uint8Array> {
  let index = 0;
  return new ReadableStream({
    pull(controller) {
      if (index < parts.length) controller.enqueue(parts[index++]!);
      else controller.close();
    },
  });
}
function response(
  url: string,
  body: ReadableStream<Uint8Array> | string | null,
  status = 200,
  headers: Record<string, string> = {},
) {
  const value = new Response(body, { status, headers });
  Object.defineProperty(value, "url", { value: url });
  return value;
}
function redirect(url: string, location = SIGNED, status = 302) {
  return response(url, null, status, { location });
}
function zip(url: string, body: ReadableStream<Uint8Array>, bytes: string) {
  return response(url, body, 200, { "content-type": "application/zip", "content-length": bytes });
}
async function temporary(effect: (owner: string, output: string) => Promise<void>) {
  const owner = realpathSync(mkdtempSync(join(tmpdir(), "formatter-audit-transport-")));
  try {
    await effect(owner, join(owner, "original.zip"));
  } finally {
    rmSync(owner, { recursive: true, force: true });
  }
}
async function failed(operation: Promise<unknown>): Promise<AuditTransportError> {
  try {
    await operation;
    assert.fail("synthetic transport must fail");
  } catch (error) {
    assert(error instanceof AuditTransportError);
    return error;
  }
}
test("one authenticated302 then streamed original ZIP200 preserves exact bytes without forwarding token", async () => {
  await temporary(async (_owner, output) => {
    const body = Buffer.from(Array.from({ length: 130_003 }, (_, index) => index % 251)),
      bound = binding(body);
    const calls: { url: string; init: RequestInit }[] = [];
    const fake: AuditFetch = async (url, init) => {
      calls.push({ url, init });
      assert.equal(init.redirect, "manual");
      assert(init.signal instanceof AbortSignal);
      return calls.length === 1
        ? redirect(url)
        : zip(url, chunks([body.subarray(0, 70_000), body.subarray(70_000)]), String(body.length));
    };
    const result = await downloadArtifactOnce(bound, output, TOKEN, deadline(), fake);
    assert.equal(calls.length, 2);
    assert.equal(calls[0]!.url, `${officialArtifactUrl(bound.id)}/zip`);
    assert.equal(new Headers(calls[0]!.init.headers).get("authorization"), `Bearer ${TOKEN}`);
    assert.equal(new Headers(calls[1]!.init.headers).get("authorization"), null);
    assert.equal(new Headers(calls[1]!.init.headers).get("x-github-api-version"), null);
    assert.deepEqual(readFileSync(output), body);
    assert.equal(result.bytes, body.length);
    assert.equal(result.sha256, hash(body));
    assert.equal(result.complete, true);
    assert.equal(result.localOutputCreated, true);
    assert.equal(result.officialRequests, 1);
    assert.equal(result.signedRequests, 1);
    assert.equal(result.redirectLocationSha256, hash(SIGNED));
    assert(!JSON.stringify(result).includes(TOKEN));
    assert(!JSON.stringify(result).includes("SIGNED_DO_NOT_LOG"));
  });
});
test("unknown malformed contracts/bindings and expired deadline cause zero network or file effects", async () => {
  await temporary(async (owner, output) => {
    let calls = 0;
    const fake: AuditFetch = async () => {
      calls++;
      throw new Error("unreachable");
    };
    const invalid = binding(Buffer.from("body"));
    Reflect.set(invalid, "bytes", "4");
    await assert.rejects(downloadArtifactOnce(invalid, output, TOKEN, deadline(), fake));
    const badContract = contract();
    Reflect.set(badContract, "extra", true);
    await assert.rejects(fetchAuditMetadata(badContract, TOKEN, deadline(), fake));
    await assert.rejects(
      downloadArtifactOnce(binding(Buffer.from("body")), output, TOKEN, Date.now() - 1, fake),
    );
    await assert.rejects(fetchAuditMetadata(contract(), TOKEN, Date.now() - 1, fake));
    assert.equal(calls, 0);
    assert.deepEqual(readdirSync(owner), []);
  });
});
test("official status/host/redirect faults make at most one attempt and never follow a foreign target", async () => {
  for (const failure of [
    "official200",
    "official503",
    "foreign",
    "credential-url",
    "unsigned",
    "signed302",
    "signed503",
    "fetch-error",
  ]) {
    await temporary(async (_owner, output) => {
      let calls = 0;
      const fake: AuditFetch = async (url) => {
        calls++;
        if (calls === 1) {
          if (failure === "official200") return response(url, null, 200);
          if (failure === "official503") return response(url, null, 503);
          if (failure === "foreign")
            return redirect(
              url,
              "https://productionresultssa1.blob.core.windows.net.evil.invalid/a?sig=SECRET",
            );
          if (failure === "credential-url")
            return redirect(
              url,
              "https://TOKEN@productionresultssa1.blob.core.windows.net/a?sig=SECRET",
            );
          if (failure === "unsigned")
            return redirect(url, "https://productionresultssa1.blob.core.windows.net/a");
          if (failure === "fetch-error") throw new Error(`${SIGNED} ${TOKEN}`);
          return redirect(url);
        }
        return response(url, null, failure === "signed302" ? 302 : 503);
      };
      const error = await failed(
        downloadArtifactOnce(binding(Buffer.from("body")), output, TOKEN, deadline(), fake),
      );
      assert.equal(calls, failure.startsWith("signed") ? 2 : 1);
      assert.equal(error.receipt.complete, false);
      assert.equal(statSync(output).size, 0);
      assert(!error.message.includes("SIGNED_DO_NOT_LOG"));
      assert(!error.message.includes(TOKEN));
      assert(!JSON.stringify(error.receipt).includes("SIGNED_DO_NOT_LOG"));
    });
  }
});
test("oversize/truncated/SHA/Content-Length failures retain only bounded original partial bytes", async () => {
  for (const failure of [
    "oversize",
    "truncated",
    "sha",
    "length-high",
    "length-malformed",
    "length-missing",
  ]) {
    await temporary(async (_owner, output) => {
      let calls = 0;
      const bound = binding(Buffer.from("abcd"));
      if (failure === "sha") bound.sha256 = "0".repeat(64);
      const fake: AuditFetch = async (url) => {
        calls++;
        if (calls === 1) return redirect(url);
        if (failure === "length-missing")
          return response(url, chunks([Buffer.from("abcd")]), 200, {
            "content-type": "application/zip",
          });
        const header =
          failure === "length-high" ? "5" : failure === "length-malformed" ? "04" : "4";
        const parts =
          failure === "oversize"
            ? [Buffer.from("abc"), Buffer.from("de")]
            : failure === "truncated"
              ? [Buffer.from("abc")]
              : [Buffer.from("abcd")];
        return zip(url, chunks(parts), header);
      };
      const error = await failed(downloadArtifactOnce(bound, output, TOKEN, deadline(), fake));
      assert.equal(calls, 2);
      assert.equal(statSync(output).size, error.receipt.bytes);
      assert(error.receipt.bytes <= 4);
      assert.equal(error.receipt.sha256, hash(readFileSync(output)));
      if (failure === "oversize" || failure === "truncated") assert.equal(error.receipt.bytes, 3);
      if (failure.startsWith("length")) assert.equal(error.receipt.bytes, 0);
      if (failure === "sha") assert.equal(error.receipt.bytes, 4);
      assert.equal(error.receipt.complete, false);
    });
  }
});
test("exclusive destination refuses overwrite before network and never removes original evidence", async () => {
  await temporary(async (_owner, output) => {
    writeFileSync(output, "retained");
    let calls = 0;
    const fake: AuditFetch = async () => {
      calls++;
      throw new Error("unreachable");
    };
    const error = await failed(
      downloadArtifactOnce(binding(Buffer.from("body")), output, TOKEN, deadline(), fake),
    );
    assert.equal(calls, 0);
    assert.equal(error.receipt.phase, "open-exclusive-output");
    assert.equal(error.receipt.localOutputCreated, false);
    assert.equal(readFileSync(output, "utf8"), "retained");
  });
});
test("same absolute deadline aborts stalled artifact body and retains its safe partial receipt", async () => {
  await temporary(async (_owner, output) => {
    let calls = 0,
      reads = 0;
    const fake: AuditFetch = async (url) => {
      calls++;
      if (calls === 1) return redirect(url);
      return zip(
        url,
        new ReadableStream({
          pull(controller) {
            if (reads++ === 0) {
              controller.enqueue(Buffer.from("abc"));
              return;
            }
            return new Promise<void>(() => {});
          },
        }),
        "4",
      );
    };
    const end = Date.now() + 40,
      error = await failed(
        downloadArtifactOnce(binding(Buffer.from("abcd")), output, TOKEN, end, fake),
      );
    assert.equal(error.receipt.deadlineMs, end);
    assert.equal(error.receipt.complete, false);
    assert.equal(error.receipt.bytes, statSync(output).size);
    assert(error.receipt.bytes <= 3);
    assert.equal(calls, 2);
  });
});
test("metadata makes exactly three officialHTTP200 requests and retains complete raw bodies", async () => {
  const requested: string[] = [],
    payloads = ['{"run":"synthetic"}\n', '{"artifacts":[]}\n', '{"jobs":[]}\n'];
  const fake: AuditFetch = async (url, init) => {
    requested.push(url);
    assert.equal(init.redirect, "manual");
    assert.equal(new Headers(init.headers).get("authorization"), `Bearer ${TOKEN}`);
    const body = payloads[requested.length - 1]!;
    return response(url, body, 200, {
      "content-type": "application/json; charset=utf-8",
      "content-length": String(Buffer.byteLength(body)),
    });
  };
  const result = await fetchAuditMetadata(contract(), TOKEN, deadline(), fake);
  assert.deepEqual(requested, [officialRunUrl(), officialArtifactListUrl(), officialJobsUrl()]);
  assert.equal(result.raw.run.toString(), payloads[0]);
  assert.equal(result.raw.artifacts.toString(), payloads[1]);
  assert.equal(result.raw.jobs.toString(), payloads[2]);
  assert(
    result.receipts.every(
      (row) => row.complete && row.officialRequests === 1 && row.signedRequests === 0,
    ),
  );
});
test("metadata redirects/malformedHTTP/JSON/length are not retried or followed", async () => {
  for (const fault of [
    "redirect",
    "status",
    "malformed-json",
    "truncated",
    "wrong-authority",
    "oversize-length",
  ]) {
    let calls = 0;
    const fake: AuditFetch = async (url) => {
      calls++;
      if (fault === "redirect") return redirect(url);
      if (fault === "status") return response(url, null, 503);
      return response(
        fault === "wrong-authority" ? "https://foreign.invalid/" : url,
        fault === "malformed-json" ? "{" : "{}",
        200,
        {
          "content-type": "application/json",
          "content-length":
            fault === "truncated"
              ? "3"
              : fault === "oversize-length"
                ? "999999999"
                : fault === "malformed-json"
                  ? "1"
                  : "2",
        },
      );
    };
    const error = await failed(fetchAuditMetadata(contract(), TOKEN, deadline(), fake));
    assert.equal(calls, 1);
    assert(error.metadata);
    assert.equal(error.metadata.receipts.length, 1);
    assert.equal(error.receipt.complete, false);
  }
});
test("metadata failure under original deadline preserves earlier authority without resetting for next request", async () => {
  let calls = 0;
  const fake: AuditFetch = async (url) => {
    calls++;
    return calls === 1
      ? response(url, '{"retained":true}', 200, { "content-type": "application/json" })
      : response(
          url,
          new ReadableStream({
            pull() {
              return new Promise<void>(() => {});
            },
          }),
          200,
          { "content-type": "application/json" },
        );
  };
  const end = Date.now() + 40,
    error = await failed(fetchAuditMetadata(contract(), TOKEN, end, fake));
  assert.equal(calls, 2);
  assert.equal(error.receipt.deadlineMs, end);
  assert(error.metadata);
  assert.equal(error.metadata.raw.run?.toString(), '{"retained":true}');
  assert.equal(error.metadata.receipts.length, 2);
  assert.equal(existsSync("/synthetic-unwritten-metadata"), false);
});

test("durable metadata intent precedes network and actual closed raw bytes precede fatal UTF8/JSON failure", async () => {
  for (const body of [Buffer.from([0xff, 0xfe]), Buffer.from("{")]) {
    await temporary(async (owner) => {
      const end = deadline(),
        sink = createDurableMetadataSink(owner, end);
      let calls = 0;
      const fake: AuditFetch = async (url) => {
        calls++;
        const intent = readFileSync(join(owner, "run.metadata.jsonl"), "utf8");
        assert(
          intent.includes('"event":"intent"') &&
            intent.includes('"httpStatus":null') &&
            intent.includes('"complete":false'),
        );
        assert.equal(statSync(join(owner, "run.raw")).size, 0, "real FD exists before HTTP starts");
        return response(url, chunks([body]), 200, {
          "content-type": "application/json",
          "content-length": String(body.length),
          location: SIGNED,
          authorization: TOKEN,
        });
      };
      const error = await failed(fetchAuditMetadata(contract(), TOKEN, end, fake, sink));
      assert.equal(calls, 1);
      assert.equal(error.receipt.phase, "parse-metadata");
      assert.deepEqual(readFileSync(join(owner, "run.raw")), body);
      const state = sink.state("run");
      assert(
        state.rawEOF &&
          state.rawFsynced &&
          state.rawClosed &&
          state.actualFileVerified &&
          state.finalReceiptWritten,
      );
      assert.equal(state.complete, false);
      assert.equal(state.bytes, body.length);
      assert.equal(state.sha256, hash(body));
      const journal = readFileSync(state.journalPath, "utf8");
      assert(journal.indexOf('"event":"response"') < journal.indexOf('"event":"body-closed"'));
      assert(journal.indexOf('"event":"body-closed"') < journal.indexOf('"event":"final"'));
      assert(
        journal.includes('"httpStatus":200') &&
          journal.includes('"content-type":"application/json"'),
      );
      assert(
        !journal.includes(TOKEN) &&
          !journal.includes("SIGNED_DO_NOT_LOG") &&
          !journal.includes("location"),
      );
      assert.deepEqual(error.receipt.durableMetadata, state);
    });
  }
});
test("HTTP status/truncation/read failures durably retain bounded complete body or actual prefix before stopping", async () => {
  for (const fault of ["status", "truncation", "read"]) {
    await temporary(async (owner) => {
      const end = deadline(),
        sink = createDurableMetadataSink(owner, end);
      let calls = 0,
        reads = 0;
      const body = fault === "read" ? Buffer.from("abc") : Buffer.from("{}");
      const fake: AuditFetch = async (url) => {
        calls++;
        const stream =
          fault === "read"
            ? new ReadableStream<Uint8Array>(
                {
                  pull(controller) {
                    if (reads++ === 0) controller.enqueue(body);
                    else controller.error(new Error(`${TOKEN} ${SIGNED}`));
                  },
                },
                { highWaterMark: 0 },
              )
            : chunks([body]);
        return response(url, stream, fault === "status" ? 503 : 200, {
          "content-type": "application/json",
          "content-length": fault === "truncation" ? "9" : String(body.length),
        });
      };
      const error = await failed(fetchAuditMetadata(contract(), TOKEN, end, fake, sink)),
        state = sink.state("run");
      assert.equal(calls, 1);
      assert.deepEqual(readFileSync(state.rawPath), body);
      assert.equal(state.bytes, body.length);
      assert.equal(state.sha256, hash(body));
      assert(
        state.rawClosed &&
          state.rawFsynced &&
          state.actualFileVerified &&
          state.finalReceiptWritten,
      );
      assert.equal(state.complete, false);
      assert.equal(state.rawEOF, fault !== "read");
      assert.equal(state.httpStatus, fault === "status" ? 503 : 200);
      assert.equal(error.receipt.bytes, body.length);
      assert.equal(error.receipt.sha256, hash(body));
      assert(!error.message.includes(TOKEN) && !error.message.includes("SIGNED_DO_NOT_LOG"));
    });
  }
});
test("actual sink write/close/content faults cannot credit received RAM bytes or continue to next metadata endpoint", async () => {
  for (const fault of ["write", "close", "content"]) {
    await temporary(async (owner) => {
      let triggered = false,
        calls = 0;
      const end = deadline(),
        body = Buffer.from('{"x":1}');
      const sink = createDurableMetadataSink(owner, end, {
        write(fd, bytes, offset, length, kind) {
          if (kind === "raw" && !triggered && fault === "write") {
            triggered = true;
            writeSync(fd, bytes, offset, 3);
            throw new Error("actual partial raw FD fault");
          }
          if (kind === "raw" && fault === "content") {
            triggered = true;
            return writeSync(fd, Buffer.alloc(length, 0x78), 0, length);
          }
          return writeSync(fd, bytes, offset, length);
        },
        close(fd, kind) {
          closeSync(fd);
          if (kind === "raw" && !triggered && fault === "close") {
            triggered = true;
            throw new Error("actual raw close fault");
          }
        },
      });
      const fake: AuditFetch = async (url) => {
        calls++;
        return response(url, chunks([body]), 200, {
          "content-type": "application/json",
          "content-length": String(body.length),
        });
      };
      const error = await failed(fetchAuditMetadata(contract(), TOKEN, end, fake, sink)),
        state = sink.state("run"),
        actual = readFileSync(state.rawPath);
      assert(triggered);
      assert.equal(calls, 1);
      assert.equal(state.complete, false);
      assert.equal(state.bytes, actual.length);
      assert.equal(state.sha256, hash(actual));
      assert.equal(error.receipt.bytes, actual.length);
      assert.equal(error.receipt.sha256, hash(actual));
      if (fault === "write") {
        assert.equal(actual.length, 3);
        assert.equal(
          error.metadata?.raw.run?.length,
          0,
          "RAM capture is not the actual partial FD authority",
        );
        assert(state.rawWriteFailed);
      }
      if (fault === "close") {
        assert.equal(error.receipt.phase, "metadata-close");
        assert(state.rawCloseFailed);
      }
      if (fault === "content") {
        assert.notDeepEqual(actual, body);
        assert.equal(error.receipt.phase, "metadata-close");
      }
    });
  }
});
test("full successful metadata bodies are durable before later endpoint and remain authentication-pending", async () => {
  await temporary(async (owner) => {
    const end = deadline(),
      sink = createDurableMetadataSink(owner, end);
    let calls = 0;
    const fake: AuditFetch = async (url) => {
      if (calls > 0) {
        const previous = calls === 1 ? "run" : "artifacts";
        assert(sink.state(previous).rawClosed && sink.state(previous).finalReceiptWritten);
      }
      calls++;
      return response(url, "{}", 200, {
        "content-type": "application/json",
        "content-length": "2",
      });
    };
    const result = await fetchAuditMetadata(contract(), TOKEN, end, fake, sink);
    assert.equal(calls, 3);
    assert.equal(result.receipts.length, 3);
    for (const label of ["run", "artifacts", "jobs"] as const) {
      const state = sink.state(label);
      assert(
        state.complete &&
          state.rawClosed &&
          state.rawFsynced &&
          state.actualFileVerified &&
          state.finalReceiptWritten,
      );
      assert.equal(state.authentication, "pending");
      assert.equal(state.hardKillOutcome, "unknown");
      assert.deepEqual(result.raw[label], readFileSync(state.rawPath));
    }
  });
});
test("invalid contract and pre-effect deadline leave mandatory sink owner empty", async () => {
  await temporary(async (owner) => {
    const end = deadline(),
      sink = createDurableMetadataSink(owner, end);
    let calls = 0;
    const fake: AuditFetch = async () => {
      calls++;
      throw new Error("unreachable");
    };
    const invalid = contract();
    Reflect.set(invalid.run, "headSha", "f".repeat(40));
    await assert.rejects(fetchAuditMetadata(invalid, TOKEN, end, fake, sink));
    await assert.rejects(fetchAuditMetadata(contract(), TOKEN, Date.now() - 1, fake, sink));
    assert.equal(calls, 0);
    assert.deepEqual(sink.states(), []);
    assert.deepEqual(readdirSync(owner), []);
  });
});
test("one-byte metadata segmentation reaches a pre-write journal cap and preserves an incomplete actual raw prefix", async () => {
  await temporary(async (owner) => {
    const end = Date.now() + 30_000,
      sink = createDurableMetadataSink(owner, end),
      body = Buffer.from(JSON.stringify({ padding: "a".repeat(2 * 1024 * 1024 - 14) }));
    assert(body.length <= 2 * 1024 * 1024);
    let calls = 0,
      pulled = 0,
      cancelled = false;
    const fake: AuditFetch = async (url) => {
      calls++;
      return response(
        url,
        new ReadableStream<Uint8Array>({
          pull(controller) {
            if (pulled === body.length) controller.close();
            else controller.enqueue(body.subarray(pulled, ++pulled));
          },
          cancel() {
            cancelled = true;
          },
        }),
        200,
        { "content-type": "application/json", "content-length": String(body.length) },
      );
    };
    const error = await failed(fetchAuditMetadata(contract(), TOKEN, end, fake, sink)),
      state = sink.state("run"),
      actual = readFileSync(state.rawPath),
      journalBeforeFinish = readFileSync(state.journalPath),
      rows = journalBeforeFinish.toString("utf8").trimEnd().split("\n");
    assert.equal(calls, 1, "no later metadata endpoint after capped prefix");
    assert(cancelled);
    assert(pulled < body.length && actual.length > 0);
    assert.deepEqual(actual, body.subarray(0, actual.length));
    assert.equal(state.bytes, actual.length);
    assert.equal(state.sha256, hash(actual));
    assert.equal(error.receipt.bytes, actual.length);
    assert(state.rawFsynced && state.rawClosed && state.actualFileVerified);
    assert(state.journalLimitReached && state.journalFailed && !state.rawWriteFailed);
    assert(!state.rawEOF && !state.complete && !state.finalReceiptWritten);
    assert.equal(state.hardKillOutcome, "unknown");
    assert(journalBeforeFinish.length <= METADATA_JOURNAL_BYTES_PER_LABEL);
    assert(rows.length <= 256);
    assert.equal(METADATA_JOURNAL_ALLOWANCE_BYTES, 3 * METADATA_JOURNAL_BYTES_PER_LABEL);
    assert(METADATA_JOURNAL_ALLOWANCE_BYTES < contract().limits.protocolAllowanceBytes);
    assert.throws(() => sink.append("run", Buffer.from("late")), /unavailable/);
    sink.finish("run", {
      phase: "metadata-body",
      complete: false,
      officialRequests: 1,
      officialStatus: 200,
      failureKind: "Error",
    });
    assert.deepEqual(readFileSync(state.journalPath), journalBeforeFinish);
    assert.deepEqual(readFileSync(state.rawPath), actual);
  });
});
