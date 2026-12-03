/** One-attempt official artifact transport only; no extraction or execution.
 * Caller freezes terminal IDs/bytes/digests and supplies the ORIGINAL first-step
 * absolute 25-minute deadline. No retry, renewed budget, secret URL logging or
 * automatic upload. Failed local ZIPs stay in place; archive the safe exception
 * receipt and label their hosted ephemeral custody explicitly. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { closeSync, constants, lstatSync, openSync, realpathSync, writeSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import type { DurableMetadataSink, DurableMetadataState } from "./metadata-sink.ts";
import {
  assertAuditArtifactBinding,
  officialArtifactListUrl,
  officialArtifactUrl,
  officialJobsUrl,
  officialRunUrl,
  parseAuditContract,
  type AuditArtifactBinding,
  type AuditContract,
} from "./contract.ts";

export type AuditFetch = (url: string, init: RequestInit) => Promise<Response>;
const CHUNK_BYTES = 64 * 1024;
const METADATA_BYTES = 2 * 1024 * 1024;
const WORK_MS = 25 * 60 * 1000;
export interface SafeReceipt {
  operation: "artifact" | "metadata";
  authorityUrl: string;
  deadlineMs: number;
  phase: string;
  officialRequests: number;
  signedRequests: number;
  officialStatus: number | null;
  signedStatus: number | null;
  signedHost: string | null;
  redirectLocationSha256: string | null;
  bytes: number;
  sha256: string;
  complete: boolean;
  localOutputCreated: boolean;
  localCloseFailed: boolean;
  failureKind: string | null;
  durableMetadata?: DurableMetadataState;
}
export interface ArtifactDownloadReceipt extends SafeReceipt {
  operation: "artifact";
  artifact: AuditArtifactBinding;
  output: string;
}
export class AuditTransportError extends Error {
  readonly receipt: SafeReceipt;
  metadata?: { raw: { run?: Buffer; artifacts?: Buffer; jobs?: Buffer }; receipts: SafeReceipt[] };
  constructor(receipt: SafeReceipt) {
    super(
      `Original artifact audit transport failed during ${receipt.phase}; preserve partial evidence; no retry.`,
    );
    this.name = "AuditTransportError";
    this.receipt = receipt;
  }
}
function time(deadlineMs: number) {
  assert(
    Number.isSafeInteger(deadlineMs) && Date.now() < deadlineMs,
    "original absolute audit deadline reached",
  );
  assert(deadlineMs - Date.now() <= WORK_MS, "deadline exceeds original fixed work budget");
}
/** No new clock origin: all waits race the same unchanged absolute deadline. */
function clock(deadlineMs: number) {
  time(deadlineMs);
  const controller = new AbortController();
  let rejectDeadline: (error: Error) => void = () => {};
  const expired = new Promise<never>((_resolve, reject) => {
    rejectDeadline = reject;
  });
  const timer = setTimeout(
    () => {
      controller.abort();
      rejectDeadline(new Error("original absolute audit deadline reached"));
    },
    Math.max(1, deadlineMs - Date.now()),
  );
  return {
    signal: controller.signal,
    async wait<T>(operation: () => Promise<T>): Promise<T> {
      time(deadlineMs);
      return await Promise.race([operation(), expired]);
    },
    check() {
      time(deadlineMs);
    },
    close() {
      clearTimeout(timer);
      controller.abort();
    },
  };
}
function tokenHeaders(token: string) {
  assert(
    typeof token === "string" && token.length > 0 && !/[\s\0]/u.test(token),
    "GitHub token required",
  );
  return {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "X-GitHub-Api-Version": "2022-11-28",
    "Accept-Encoding": "identity",
  };
}
const digest = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
function receipt(
  operation: "artifact" | "metadata",
  authorityUrl: string,
  deadlineMs: number,
): SafeReceipt {
  return {
    operation,
    authorityUrl,
    deadlineMs,
    phase: "before-request",
    officialRequests: 0,
    signedRequests: 0,
    officialStatus: null,
    signedStatus: null,
    signedHost: null,
    redirectLocationSha256: null,
    bytes: 0,
    sha256: digest(""),
    complete: false,
    localOutputCreated: false,
    localCloseFailed: false,
    failureKind: null,
  };
}
function fail(result: SafeReceipt, error: unknown): AuditTransportError {
  // No upstream exception text/cause: fetch errors can contain signed locators.
  result.failureKind =
    error instanceof Error && /^[A-Za-z_]{1,64}$/u.test(error.name) ? error.name : "Error";
  return new AuditTransportError({ ...result });
}
function length(header: string | null, cap: number, required: boolean): number | null {
  assert(header !== null || !required, "Content-Length required");
  if (header === null) return null;
  assert(/^(0|[1-9]\d*)$/u.test(header), "malformed Content-Length");
  const value = Number(header);
  assert(
    Number.isSafeInteger(value) && value >= 0 && value <= cap,
    "Content-Length exceeds registered cap",
  );
  return value;
}
function responseIdentity(response: Response, requested: string) {
  assert(
    response.url === requested && !response.redirected,
    "HTTP response changed original request authority",
  );
  const encoding = response.headers.get("content-encoding");
  assert(
    encoding === null || encoding === "identity",
    "encoded HTTP body changes original archive bytes",
  );
}
/** Only signed redirects from an authenticated official per-ID endpoint enter
 * these hosts. Query strings never enter returned receipts or exception text. */
function signedLocation(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("invalid official artifact redirect");
  }
  assert(
    url.protocol === "https:" && !url.username && !url.password && !url.port && !url.hash,
    "unsafe official artifact redirect",
  );
  const github = new Set([
    "objects.githubusercontent.com",
    "results-receiver.actions.githubusercontent.com",
  ]);
  assert(
    github.has(url.hostname) ||
      /^productionresultssa\d+\.blob\.core\.windows\.net$/u.test(url.hostname),
    "artifact redirect host outside fixed GitHub/Azure allowlist",
  );
  assert(url.search.length > 1, "signed artifact locator required");
  return url;
}

export async function fetchAuditMetadata(
  contract: AuditContract,
  token: string,
  deadlineMs: number,
  fetchImpl: AuditFetch = fetch,
  sink?: DurableMetadataSink,
): Promise<{
  fetched: { run: unknown; artifacts: unknown; jobs: unknown };
  raw: { run: Buffer; artifacts: Buffer; jobs: Buffer };
  receipts: SafeReceipt[];
}> {
  parseAuditContract(contract);
  const headers = tokenHeaders(token);
  time(deadlineMs);
  sink?.assertDeadline(deadlineMs);
  const timer = clock(deadlineMs),
    receipts: SafeReceipt[] = [],
    rawMetadata: { run?: Buffer; artifacts?: Buffer; jobs?: Buffer } = {};
  async function one(
    label: "run" | "artifacts" | "jobs",
    url: string,
  ): Promise<{ parsed: unknown; raw: Buffer }> {
    const result = receipt("metadata", url, deadlineMs),
      hash = createHash("sha256"),
      parts: Buffer[] = [];
    receipts.push(result);
    try {
      timer.check();
      result.phase = "metadata-intent";
      sink?.begin(label);
      timer.check();
      result.phase = "official-metadata";
      result.officialRequests++;
      const response = await timer.wait(() =>
        fetchImpl(url, { headers, redirect: "manual", signal: timer.signal }),
      );
      result.officialStatus = response.status;
      result.phase = "metadata-response";
      sink?.recordResponse(label, response.status, response.headers);
      if (response.body !== null) {
        const reader = response.body.getReader();
        try {
          result.phase = "metadata-body";
          for (;;) {
            timer.check();
            const part = await timer.wait(() => reader.read());
            if (part.done) break;
            assert(part.value instanceof Uint8Array, "binary metadata chunk required");
            assert(
              result.bytes + part.value.byteLength <= METADATA_BYTES,
              "official metadata exceeds fixed protocol cap",
            );
            for (let offset = 0; offset < part.value.byteLength; offset += CHUNK_BYTES) {
              timer.check();
              const chunk = part.value.subarray(
                offset,
                Math.min(offset + CHUNK_BYTES, part.value.byteLength),
              );
              // Real FD write+fsync MUST finish before transport retains this part.
              sink?.append(label, chunk);
              const retained = Buffer.from(chunk);
              parts.push(retained);
              hash.update(retained);
              result.bytes += retained.length;
            }
          }
        } finally {
          void reader.cancel().catch(() => {});
        }
      }
      timer.check();
      result.phase = "metadata-close";
      sink?.endBody(label);
      if (sink) {
        result.phase = "verify-durable-metadata";
        const durable = sink.state(label);
        assert(
          durable.rawEOF && durable.rawFsynced && durable.rawClosed && durable.actualFileVerified,
          "raw FD must be durable and closed before decode",
        );
        assert.equal(
          durable.bytes,
          result.bytes,
          "durable raw FD length differs from parser bytes",
        );
        assert.equal(
          durable.sha256,
          hash.copy().digest("hex"),
          "durable raw FD SHA differs from parser bytes",
        );
      }
      // Full bounded HTTP body and safe status/headers now precede every
      // semantic failure, including non200, Content-Length and fatal decode.
      result.phase = "validate-metadata-http";
      assert.equal(response.status, 200, "official metadata must be HTTP200 without redirects");
      responseIdentity(response, url);
      assert(
        /^application\/(?:json|vnd\.github\+json)(?:;|$)/u.test(
          response.headers.get("content-type") ?? "",
        ),
        "official JSON content type required",
      );
      const expected = length(response.headers.get("content-length"), METADATA_BYTES, false);
      assert(response.body, "official JSON body required");
      if (expected !== null) assert.equal(result.bytes, expected, "truncated official metadata");
      result.sha256 = hash.copy().digest("hex");
      result.phase = "parse-metadata";
      const raw = Buffer.concat(parts),
        parsed: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
      rawMetadata[label] = raw;
      result.phase = "complete";
      result.complete = true;
      if (sink) {
        sink.finish(label, result);
        result.durableMetadata = sink.state(label);
        result.localOutputCreated = result.durableMetadata.rawCreated;
        result.localCloseFailed = result.durableMetadata.rawCloseFailed;
        assert(
          result.durableMetadata.complete && result.durableMetadata.finalReceiptWritten,
          "durable metadata final receipt unavailable",
        );
        assert.equal(result.durableMetadata.bytes, result.bytes);
        assert.equal(result.durableMetadata.sha256, result.sha256);
      }
      return { parsed, raw };
    } catch (error) {
      rawMetadata[label] = Buffer.concat(parts);
      result.sha256 = hash.copy().digest("hex");
      result.complete = false;
      result.failureKind =
        error instanceof Error && /^[A-Za-z_]{1,64}$/u.test(error.name) ? error.name : "Error";
      if (sink && sink.states().some((state) => state.label === label)) {
        try {
          sink.finish(label, result);
        } catch {
          /* already durable prefix/flags remain authoritative */
        }
        result.durableMetadata = sink.state(label);
        result.localOutputCreated = result.durableMetadata.rawCreated;
        result.localCloseFailed = result.durableMetadata.rawCloseFailed;
        if (result.durableMetadata.bytes !== null) result.bytes = result.durableMetadata.bytes;
        if (result.durableMetadata.sha256 !== null) result.sha256 = result.durableMetadata.sha256;
      }
      throw fail(result, error);
    }
  }
  try {
    const run = await one("run", officialRunUrl()),
      artifacts = await one("artifacts", officialArtifactListUrl()),
      jobs = await one("jobs", officialJobsUrl());
    return {
      fetched: { run: run.parsed, artifacts: artifacts.parsed, jobs: jobs.parsed },
      raw: { run: run.raw, artifacts: artifacts.raw, jobs: jobs.raw },
      receipts,
    };
  } catch (error) {
    if (error instanceof AuditTransportError) error.metadata = { raw: rawMetadata, receipts };
    throw error;
  } finally {
    timer.close();
  }
}

/** Exactly one official GET and at most one signed GET per call, never retry.
 * Controller iterates each authenticated binding once and archives any failure.
 * The exclusive original local file is preserved on every transfer failure. */
export async function downloadArtifactOnce(
  binding: AuditArtifactBinding,
  output: string,
  token: string,
  deadlineMs: number,
  fetchImpl: AuditFetch = fetch,
): Promise<ArtifactDownloadReceipt> {
  // Complete unknown binding validation precedes even filesystem inspection.
  assertAuditArtifactBinding(binding);
  const headers = tokenHeaders(token);
  time(deadlineMs);
  assert(
    typeof output === "string" &&
      isAbsolute(output) &&
      output === resolve(output) &&
      !output.includes("\0"),
    "normalized absolute local ZIP path required",
  );
  const owner = dirname(output),
    info = lstatSync(owner);
  assert(
    info.isDirectory() && !info.isSymbolicLink() && realpathSync(owner) === owner,
    "physical local ZIP owner required",
  );
  const result: ArtifactDownloadReceipt = {
    ...receipt("artifact", `${officialArtifactUrl(binding.id)}/zip`, deadlineMs),
    operation: "artifact",
    artifact: binding,
    output,
  };
  const hash = createHash("sha256"),
    timer = clock(deadlineMs);
  let file: number | null = null;
  try {
    timer.check();
    result.phase = "open-exclusive-output";
    file = openSync(
      output,
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
      0o600,
    );
    result.localOutputCreated = true;
    timer.check();
    result.phase = "official-artifact-redirect";
    result.officialRequests++;
    const original = await timer.wait(() =>
      fetchImpl(result.authorityUrl, { headers, redirect: "manual", signal: timer.signal }),
    );
    result.officialStatus = original.status;
    assert.equal(original.status, 302, "official artifact must be HTTP302");
    responseIdentity(original, result.authorityUrl);
    const location = original.headers.get("location");
    assert(location, "official artifact redirect missing");
    const signed = signedLocation(location);
    result.redirectLocationSha256 = digest(location);
    result.signedHost = signed.hostname;
    void original.body?.cancel().catch(() => {});
    timer.check();
    result.phase = "signed-artifact-request";
    result.signedRequests++;
    // Authorization/API headers are deliberately absent from the signed host.
    const response = await timer.wait(() =>
      fetchImpl(signed.href, {
        headers: { Accept: "application/octet-stream", "Accept-Encoding": "identity" },
        redirect: "manual",
        signal: timer.signal,
      }),
    );
    result.signedStatus = response.status;
    assert.equal(response.status, 200, "signed artifact must be HTTP200 without another redirect");
    responseIdentity(response, signed.href);
    assert(
      /^(?:application\/zip|application\/octet-stream)(?:;|$)/u.test(
        response.headers.get("content-type") ?? "",
      ),
      "ZIP binary content type required",
    );
    assert.equal(
      length(response.headers.get("content-length"), binding.bytes, true),
      binding.bytes,
      "original ZIP Content-Length mismatch",
    );
    assert(response.body, "original ZIP body required");
    const reader = response.body.getReader();
    try {
      result.phase = "artifact-body";
      for (;;) {
        timer.check();
        const part = await timer.wait(() => reader.read());
        if (part.done) break;
        assert(part.value instanceof Uint8Array, "binary ZIP chunk required");
        // Reject the complete incoming chunk BEFORE any bytes beyond the exact
        // original length could be written, even for unexpectedly large chunks.
        assert(
          result.bytes + part.value.byteLength <= binding.bytes,
          "original ZIP body exceeds registered length",
        );
        for (let offset = 0; offset < part.value.byteLength;) {
          timer.check();
          const chunk = part.value.subarray(
            offset,
            Math.min(offset + CHUNK_BYTES, part.value.byteLength),
          );
          let written = 0;
          while (written < chunk.length) {
            timer.check();
            const count = writeSync(file, chunk, written, chunk.length - written);
            assert(
              Number.isSafeInteger(count) && count > 0 && count <= chunk.length - written,
              "incomplete local write",
            );
            hash.update(chunk.subarray(written, written + count));
            result.bytes += count;
            written += count;
          }
          offset += chunk.length;
        }
      }
    } finally {
      void reader.cancel().catch(() => {});
    }
    timer.check();
    result.phase = "verify-complete-bytes";
    assert.equal(result.bytes, binding.bytes, "truncated original ZIP");
    result.sha256 = hash.copy().digest("hex");
    result.phase = "verify-original-sha256";
    assert.equal(result.sha256, binding.sha256, "original ZIP SHA256 mismatch");
    result.phase = "close-local-output";
    closeSync(file);
    file = null;
    result.complete = true;
    result.phase = "complete";
    return result;
  } catch (error) {
    result.sha256 = hash.copy().digest("hex");
    // A close fault must not replace the retained transfer-failure receipt.
    if (file !== null) {
      try {
        closeSync(file);
      } catch {
        result.localCloseFailed = true;
      }
      file = null;
    }
    throw fail(result, error);
  } finally {
    timer.close();
  }
}
