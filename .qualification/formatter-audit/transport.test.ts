/** Fake fetch/streams and bounded temporary files only. Never real HTTP. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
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
