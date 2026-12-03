import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { closeSync, fsyncSync, fstatSync, mkdirSync, openSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  Budget,
  deadline,
  decode,
  hash,
  limits,
  remaining,
  save,
  store,
  writeFd,
} from "./state.ts";
import { repository, type ArtifactPolicy } from "./policy.ts";
const api = `https://api.github.com/repos/${repository}/`;
type Fetch = typeof globalThis.fetch;
function failure(error: unknown): string {
  return error instanceof Error && /^[A-Za-z_]{1,64}$/u.test(error.name) ? error.name : "Error";
}
function headers(response: Response) {
  return Object.fromEntries(
    [...response.headers].map(([name, value]) => [
      name,
      /location|cookie|authorization/iu.test(name)
        ? { redacted: true, bytes: Buffer.byteLength(value), sha256: hash(value) }
        : value,
    ]),
  );
}
function authentication(): Record<string, string> {
  const token = process.env.GH_TOKEN;
  assert(token, "read-only Actions token required");
  return { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" };
}
export async function request(
  path: string,
  label: string,
  out: string,
  budget: Budget,
  fetcher: Fetch = fetch,
): Promise<Buffer> {
  assert(/^[A-Za-z0-9_/-]+$/u.test(path));
  const started = Date.now(),
    attemptDeadlineMs = Math.min(started + 10_000, deadline() - 5_000);
  function admit() {
    remaining();
    assert(Date.now() < attemptDeadlineMs, "absolute metadata attempt deadline");
  }
  admit();
  const controller = new AbortController(),
    timer = setTimeout(() => controller.abort(), Math.max(0, attemptDeadlineMs - Date.now()));
  const chunks: Buffer[] = [];
  let count = 0,
    status: number | null = null,
    error: string | null = null,
    complete = false;
  try {
    admit();
    let response = await fetcher(api + path, {
      headers: authentication(),
      redirect: "manual",
      signal: controller.signal,
    });
    status = response.status;
    save(
      join(out, `${label}-http.json`),
      { stage: "API", path, status, headers: headers(response) },
      budget,
    );
    if (response.status === 302) {
      const location = response.headers.get("location");
      assert(location && new URL(location).protocol === "https:");
      admit();
      response = await fetcher(location, { redirect: "error", signal: controller.signal });
      status = response.status;
      save(
        join(out, `${label}-redirect-http.json`),
        { stage: "signed redirect", status, headers: headers(response) },
        budget,
      );
    }
    assert(response.body);
    for await (const raw of response.body) {
      admit();
      const chunk = Buffer.from(raw);
      chunks.push(chunk);
      count += chunk.length;
      assert(count <= 4 * 1024 * 1024, "small HTTP body cap");
    }
    admit();
    complete = true;
  } catch (caught: unknown) {
    error = failure(caught);
  } finally {
    clearTimeout(timer);
    const bytes = Buffer.concat(chunks);
    store(join(out, `${label}.raw`), bytes, budget);
    save(
      join(out, `${label}-transport.json`),
      {
        status,
        error,
        complete,
        bytes: bytes.length,
        sha256: hash(bytes),
        startedAtMs: started,
        attemptDeadlineMs,
        timeoutMs: attemptDeadlineMs - started,
      },
      budget,
    );
  }
  admit();
  assert.equal(error, null);
  assert.equal(status, 200);
  assert(complete);
  return Buffer.concat(chunks);
}
export async function requestJSON(
  path: string,
  label: string,
  out: string,
  budget: Budget,
  fetcher: Fetch = fetch,
): Promise<unknown> {
  const bytes = await request(path, label, out, budget, fetcher);
  return JSON.parse(decode(bytes)) as unknown;
}
export async function download(
  policy: ArtifactPolicy,
  path: string,
  out: string,
  budget: Budget,
  fetcher: Fetch = fetch,
): Promise<{ bytes: number; sha256: string }> {
  const started = Date.now(),
    attemptDeadlineMs = Math.min(started + 180_000, deadline() - 5_000),
    timeoutMs = attemptDeadlineMs - started;
  function admit() {
    remaining();
    assert(Date.now() < attemptDeadlineMs, "absolute ZIP attempt deadline");
  }
  assert(policy.bytes <= limits.zip);
  const controller = new AbortController();
  let fd: number | null = null,
    timer: ReturnType<typeof setTimeout> | undefined;
  const digest = createHash("sha256");
  let count = 0,
    status: number | null = null,
    error: string | null = null,
    complete = false;
  try {
    admit();
    mkdirSync(dirname(path), { recursive: true });
    admit();
    fd = openSync(path, "wx", 0o600);
    admit();
    timer = setTimeout(() => controller.abort(), Math.max(0, attemptDeadlineMs - Date.now()));
    admit();
    const redirect = await fetcher(api + `actions/artifacts/${policy.artifact}/zip`, {
      headers: authentication(),
      redirect: "manual",
      signal: controller.signal,
    });
    save(
      join(out, "zip-api-http.json"),
      { status: redirect.status, headers: headers(redirect) },
      budget,
    );
    assert.equal(redirect.status, 302);
    const location = redirect.headers.get("location");
    assert(location && new URL(location).protocol === "https:");
    admit();
    const response = await fetcher(location, { redirect: "error", signal: controller.signal });
    status = response.status;
    save(join(out, "zip-body-http.json"), { status, headers: headers(response) }, budget);
    assert.equal(status, 200);
    assert(response.body);
    for await (const raw of response.body) {
      admit();
      const chunk = Buffer.from(raw);
      assert(count + chunk.length <= policy.bytes, "ZIP exceeds exact declared bytes");
      budget.charge("zip", chunk.length);
      writeFd(fd, chunk);
      count += chunk.length;
      digest.update(chunk);
    }
    fsyncSync(fd);
    admit();
    complete = true;
  } catch (caught: unknown) {
    error = failure(caught);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    const actualFileBytes = fd === null ? 0 : fstatSync(fd).size;
    if (fd !== null) closeSync(fd);
    save(
      join(out, "zip-transport.json"),
      {
        artifact: policy.artifact,
        status,
        error,
        complete,
        timeoutMs,
        startedAtMs: started,
        attemptDeadlineMs,
        absoluteWorkDeadlineMs: deadline(),
        elapsedMs: Date.now() - started,
        completeChunkBytes: count,
        actualFileBytes,
        completeChunkSha256: digest.copy().digest("hex"),
        interpretation: complete
          ? "complete body, exact bytes/hash admission follows"
          : "partial compressed input retained; no member credit",
      },
      budget,
    );
  }
  admit();
  assert.equal(error, null);
  assert(complete);
  assert.equal(count, policy.bytes);
  const sha256 = digest.digest("hex");
  assert.equal(sha256, policy.sha256);
  return { bytes: count, sha256 };
}
