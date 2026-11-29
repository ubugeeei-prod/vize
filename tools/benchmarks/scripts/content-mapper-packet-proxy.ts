/** Untimed, single-transform custody observer. Never use this proxy for wall measurements. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** Keep complete frame bytes, without copying a large partial body on every read. */
export function rawFrames(onFrame: (frame: Buffer, body: Buffer) => void): (chunk: Buffer) => void {
  let chunks: Buffer[] = [];
  let size = 0;
  let needed = 0;
  return (chunk) => {
    chunks.push(chunk);
    size += chunk.length;
    if (size < needed) return;
    let bytes = chunks.length === 1 ? chunks[0]! : Buffer.concat(chunks, size);
    for (;;) {
      const end = bytes.indexOf("\r\n\r\n");
      if (end < 0) {
        assert.ok(bytes.length <= 64 * 1024, "oversized frame header");
        break;
      }
      const header = bytes.toString("ascii", 0, end);
      const lengths = [...header.matchAll(/^Content-Length:\s*(\d+)\s*$/gimu)];
      assert.equal(lengths.length, 1, "one Content-Length required");
      const length = Number(lengths[0]![1]);
      assert.ok(Number.isSafeInteger(length) && length >= 0 && length <= 512 * 1024 * 1024);
      const total = end + 4 + length;
      if (bytes.length < total) {
        needed = total;
        break;
      }
      needed = 0;
      onFrame(bytes.subarray(0, total), bytes.subarray(end + 4, total));
      bytes = bytes.subarray(total);
    }
    chunks = bytes.length ? [bytes] : [];
    size = bytes.length;
  };
}

const sha = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
function atomic(file: string, bytes: string | Uint8Array): void {
  const temporary = `${file}.pending-${process.pid}`;
  writeFileSync(temporary, bytes, { flag: "wx" });
  renameSync(temporary, file);
}

export function runPacketProxy(args: string[]): void {
  const [directory, command, ...argv] = args;
  assert.ok(directory && command, "packet directory and real default command required");
  mkdirSync(directory, { recursive: false });
  const requests: Buffer[] = [];
  const replies: Buffer[] = [];
  const pending = new Map<string, Record<string, any>>();
  let transforms = 0;
  let persisted = false;
  const child = spawn(command, argv, { stdio: ["pipe", "pipe", "pipe"] });
  const fromHost = rawFrames((frame, body) => {
    requests.push(Buffer.from(frame));
    const request = JSON.parse(body.toString("utf8"));
    if (!Object.hasOwn(request, "id")) return;
    const key = JSON.stringify(request.id);
    assert.equal(pending.has(key), false, "duplicate request id");
    if (request.method === "transform") {
      transforms += 1;
      assert.equal(transforms, 1, "this observer accepts exactly one giant transform");
    }
    pending.set(key, request);
  });
  const fromMapper = rawFrames((frame, body) => {
    replies.push(Buffer.from(frame));
    // Native and JS initialization replies put the id first. Refuse unknown dialects.
    const match = /^\{"id":("(?:[^"\\]|\\.)*"|-?\d+|null),/u.exec(
      body.toString("utf8", 0, Math.min(body.length, 1024)),
    );
    assert.ok(match, "reply must carry its leading request id");
    const key = JSON.stringify(JSON.parse(match[1]!));
    const request = pending.get(key);
    assert.ok(request, "reply has no observed request");
    pending.delete(key);
    if (request.method === "transform") {
      assert.equal(persisted, false, "duplicate transform reply");
      const reply = JSON.parse(body.toString("utf8"));
      assert.equal(Object.hasOwn(reply, "error"), false, "native transform error");
      assert.equal(typeof reply.result?.text, "string");
      assert.ok(Array.isArray(reply.result.mappings));
      assert.equal(typeof request.params?.content, "string");
      assert.equal(pending.size, 0, "final single-transform packet has unanswered requests");
      const requestBytes = Buffer.concat(requests);
      const replyBytes = Buffer.concat(replies);
      atomic(join(directory, "request.json"), `${JSON.stringify(request, null, 2)}\n`);
      atomic(join(directory, "result.json"), `${JSON.stringify(reply.result, null, 2)}\n`);
      atomic(join(directory, "requests.bin"), requestBytes);
      atomic(join(directory, "replies.bin"), replyBytes);
      atomic(join(directory, "projection.ts"), reply.result.text);
      atomic(join(directory, "authored.vue"), request.params.content);
      atomic(
        join(directory, "packet.json"),
        `${JSON.stringify(
          {
            scope: "untimed observer; all evidence flushed before exposing final transform reply",
            command: [command, ...argv],
            pid: process.pid,
            childPid: child.pid,
            transforms,
            pending: pending.size,
            requestSha256: sha(requestBytes),
            replySha256: sha(replyBytes),
            textSha256: sha(Buffer.from(reply.result.text)),
            sourceSha256: sha(Buffer.from(request.params.content)),
          },
          null,
          2,
        )}\n`,
      );
      persisted = true;
    }
    // This is deliberately after the synchronous final flush: tsrs may kill us immediately.
    if (!process.stdout.write(frame)) child.stdout.pause();
  });
  process.stdin.on("data", (chunk: Buffer) => {
    fromHost(chunk);
    if (!child.stdin.write(chunk)) process.stdin.pause();
  });
  child.stdin.on("drain", () => process.stdin.resume());
  process.stdin.on("end", () => child.stdin.end());
  child.stdin.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code !== "EPIPE") throw error;
  });
  child.stdout.on("data", fromMapper);
  process.stdout.on("drain", () => child.stdout.resume());
  child.stderr.pipe(process.stderr);
  for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => child.kill(signal));
  child.once("error", (error) => {
    throw error;
  });
  child.once("close", (code, signal) => {
    if (!persisted) throw new Error("mapper closed without a complete single-transform packet");
    process.exitCode = code ?? (signal ? 1 : 0);
  });
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
  runPacketProxy(process.argv.slice(2));
}
