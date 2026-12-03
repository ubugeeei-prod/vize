import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { json, record, save, sha, type Json } from "./common.ts";
import { decode, message, type Message, type Session } from "./packets.ts";

export type Event =
  | {
      seq: number;
      type: "server";
      ordinal: number;
      start: number;
      end: number;
      hash: string;
      packet: Message;
    }
  | {
      seq: number;
      type: "call";
      phase: string;
      role: string;
      request: boolean;
      method: string;
      params: Json;
    }
  | { seq: number; type: "begin"; phase: string; uri: string; version: number; cursor: number }
  | { seq: number; type: "selected"; phase: string; notificationOrdinal: number }
  | { seq: number; type: "end"; phase: string };
export type Evidence = { version: 1; events: Event[] };

export function evidence(value: unknown): asserts value is Evidence {
  record(value);
  assert.equal(value.version, 1);
  assert.ok(Array.isArray(value.events));
  for (const [seq, event] of value.events.entries()) {
    record(event);
    assert.equal(event.seq, seq);
    if (event.type === "server") {
      for (const key of ["ordinal", "start", "end"])
        assert.ok(Number.isSafeInteger(event[key]) && Number(event[key]) >= 0);
      assert.ok(typeof event.hash === "string" && /^[a-f0-9]{64}$/.test(event.hash));
      message(event.packet);
    } else {
      assert.ok(typeof event.phase === "string");
      if (event.type === "call") {
        assert.equal(typeof event.request, "boolean");
        assert.equal(typeof event.method, "string");
        assert.equal(typeof event.role, "string");
        json(event.params);
      } else if (event.type === "begin") {
        assert.equal(typeof event.uri, "string");
        assert.ok(Number.isSafeInteger(event.version) && Number(event.version) > 0);
        assert.ok(Number.isSafeInteger(event.cursor) && Number(event.cursor) >= 0);
      } else if (event.type === "selected") {
        assert.ok(
          Number.isSafeInteger(event.notificationOrdinal) && Number(event.notificationOrdinal) >= 0,
        );
      } else assert.equal(event.type, "end");
    }
  }
}

// A passive complete-frame decoder runs after durable raw-byte retention and
// before the unchanged original parser. Call markers describe synchronous
// authored enqueue completion, never OS delivery or diagnostic completion.
export class CausalJournal {
  private readonly fd: number;
  private readonly directory: string;
  private readonly write: (fd: number, bytes: Buffer) => number;
  private readonly events: Event[] = [];
  private readonly errors: string[] = [];
  private pending = Buffer.alloc(0);
  private offset = 0;
  private ordinal = 0;
  private sealed = false;
  constructor(
    directory: string,
    write: (fd: number, bytes: Buffer) => number = (fd, bytes) => fs.writeSync(fd, bytes),
  ) {
    this.directory = directory;
    fs.mkdirSync(directory, { recursive: true });
    this.write = write;
    this.fd = fs.openSync(path.join(directory, "events.jsonl"), "wx");
  }
  private append(event: Event): void {
    assert.equal(this.sealed, false);
    assert.equal(event.seq, this.events.length);
    assert.ok(this.events.length < 100_000);
    this.events.push(event);
    const bytes = Buffer.from(JSON.stringify(event) + "\n");
    try {
      let offset = 0;
      while (offset < bytes.length) {
        const count = this.write(this.fd, bytes.subarray(offset));
        assert.ok(count > 0 && count <= bytes.length - offset);
        offset += count;
      }
      fs.fsyncSync(this.fd);
    } catch (error) {
      this.errors.push(`durable event append: ${String(error)}`);
      throw error;
    }
  }
  receive(chunk: Buffer): void {
    this.pending = Buffer.concat([this.pending, chunk]);
    assert.ok(this.pending.length <= 32 * 1024 * 1024);
    for (;;) {
      const separator = this.pending.indexOf("\r\n\r\n");
      if (separator < 0) return;
      const lengths = [
        ...this.pending
          .subarray(0, separator)
          .toString("ascii")
          .matchAll(/^Content-Length: (\d+)$/gim),
      ];
      assert.equal(lengths.length, 1);
      const length = Number(lengths[0]?.[1]);
      assert.ok(Number.isSafeInteger(length) && length >= 0);
      const end = separator + 4 + length;
      if (this.pending.length < end) return;
      const bytes = this.pending.subarray(0, end);
      const packet = decode(bytes)[0];
      assert.ok(packet);
      this.append({
        seq: this.events.length,
        type: "server",
        ordinal: this.ordinal++,
        start: this.offset,
        end: this.offset + end,
        hash: sha(bytes),
        packet,
      });
      this.offset += end;
      this.pending = this.pending.subarray(end);
    }
  }
  begin(phase: string, uri: string, version: number, cursor: number): void {
    this.append({ seq: this.events.length, type: "begin", phase, uri, version, cursor });
  }
  selected(phase: string, notificationOrdinal: number): void {
    this.append({ seq: this.events.length, type: "selected", phase, notificationOrdinal });
  }
  end(phase: string): void {
    this.append({ seq: this.events.length, type: "end", phase });
  }
  request(
    client: Session,
    method: string,
    params: Json,
    phase: string,
    role: string,
  ): Promise<unknown> {
    const pending = client.request(method, params);
    this.append({
      seq: this.events.length,
      type: "call",
      phase,
      role,
      request: true,
      method,
      params,
    });
    return pending;
  }
  notify(client: Session, method: string, params: Json, phase: string, role: string): void {
    client.notify(method, params);
    this.append({
      seq: this.events.length,
      type: "call",
      phase,
      role,
      request: false,
      method,
      params,
    });
  }
  finish(bytes: Buffer): Evidence {
    const errors: string[] = [...this.errors];
    if (!this.sealed) {
      this.sealed = true;
      try {
        fs.fsyncSync(this.fd);
      } catch (error) {
        errors.push(String(error));
      }
      try {
        fs.closeSync(this.fd);
      } catch (error) {
        errors.push(String(error));
      }
    }
    const result: Evidence = { version: 1, events: this.events };
    save(path.join(this.directory, "evidence.json"), result);
    const retained = fs.readFileSync(path.join(this.directory, "events.jsonl"));
    const expected = Buffer.from(this.events.map((event) => JSON.stringify(event) + "\n").join(""));
    save(path.join(this.directory, "terminal.json"), {
      errors,
      pendingBytes: this.pending.length,
      receivedBytes: this.offset,
      rawBytes: bytes.length,
      journalSha256: sha(retained),
      journalBytes: retained.length,
    });
    assert.deepEqual(errors, []);
    assert.deepEqual(retained, expected);
    assert.equal(this.pending.length, 0);
    assert.equal(this.offset, bytes.length);
    let ordinal = 0;
    for (const event of this.events)
      if (event.type === "server") {
        assert.equal(event.ordinal, ordinal++);
        const raw = bytes.subarray(event.start, event.end);
        assert.equal(sha(raw), event.hash);
        assert.deepEqual(decode(raw), [event.packet]);
      }
    assert.equal(ordinal, decode(bytes).length);
    evidence(result);
    return result;
  }
}
