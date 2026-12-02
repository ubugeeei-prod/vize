import assert from "node:assert/strict";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { writeFileSync } from "node:fs";

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type ObjectValue = { [key: string]: Json };
export function object(value: Json): ObjectValue {
  assert.ok(value !== null && typeof value === "object" && !Array.isArray(value));
  return value;
}
export function array(value: Json): Json[] {
  assert.ok(Array.isArray(value));
  return value;
}
export function parse(text: string): Json {
  return JSON.parse(text) as Json;
}
interface Message {
  id?: number | string;
  method?: string;
  params?: Json;
  result?: Json;
  error?: Json;
}
interface Pending {
  settle: (message: Message) => void;
  fail: (error: Error) => void;
}
interface Waiter {
  match: (notice: Notice) => boolean;
  settle: (message: Message) => void;
  fail: (error: Error) => void;
}
interface Notice {
  sequence: number;
  message: Message;
}
export class Session {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly pending = new Map<number, Pending>();
  private readonly notifications: Notice[] = [];
  private readonly waiters: Waiter[] = [];
  private readonly closed: Promise<number | null>;
  private buffer = Buffer.alloc(0);
  private nextId = 0;
  private receiveSequence = 0;
  private stderr = "";
  private terminalError: Error | undefined;
  private requestedExit = false;
  private readonly sent: Buffer[] = [];
  private readonly received: Buffer[] = [];
  private readonly rootUri: string;
  constructor(binary: string, cwd: string, rootUri: string) {
    this.rootUri = rootUri;
    this.child = spawn(binary, ["lsp"], {
      cwd,
      env: { ...process.env, NO_COLOR: "1", LC_ALL: "C", LANG: "C" },
      stdio: "pipe",
    });
    this.child.stdout.on("data", (chunk: Buffer) => {
      this.received.push(chunk);
      try {
        this.receive(chunk);
      } catch (error: unknown) {
        this.fail(error instanceof Error ? error : new Error(String(error)));
        this.child.kill("SIGKILL");
      }
    });
    this.child.stderr.on("data", (chunk: Buffer) => {
      this.stderr += chunk.toString("utf8");
    });
    this.closed = new Promise((resolve) =>
      this.child.once("close", (code) => {
        if (this.requestedExit && this.buffer.length > 0)
          this.fail(new Error(`truncated LSP frame at EOF: ${this.buffer.length} bytes`));
        if (this.requestedExit && (this.pending.size > 0 || this.waiters.length > 0))
          this.fail(new Error("outstanding LSP requests or notification waiters at EOF"));
        resolve(code);
      }),
    );
    this.child.once("error", (error) => this.fail(error));
    this.child.stdin.on("error", (error) => this.fail(error));
    this.child.once("exit", (code, signal) => {
      if (!(this.requestedExit && code === 0 && signal === null))
        this.fail(new Error(`LSP exit ${code}/${signal}\n${this.stderr}`));
    });
  }
  request(method: string, params?: Json, timeoutMs = 10_000): Promise<Json> {
    if (this.terminalError) return Promise.reject(this.terminalError);
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Timed out: ${method}\n${this.stderr}`));
      }, timeoutMs);
      this.pending.set(id, {
        settle: (message) => {
          clearTimeout(timer);
          if (message.error != null) reject(new Error(JSON.stringify(message.error)));
          else resolve(message.result ?? null);
        },
        fail: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      this.send({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) });
    });
  }
  notify(method: string, params: Json): void {
    this.send({ jsonrpc: "2.0", method, params });
  }
  watermark(): number {
    return this.receiveSequence;
  }
  waitFor(
    method: string,
    predicate: (params: Json) => boolean,
    after = 0,
    timeoutMs = 10_000,
  ): Promise<Json> {
    if (this.terminalError) return Promise.reject(this.terminalError);
    const match = (notice: Notice) =>
      notice.sequence > after &&
      notice.message.method === method &&
      predicate(notice.message.params ?? null);
    const found = this.notifications.findIndex(match);
    if (found >= 0)
      return Promise.resolve(this.notifications.splice(found, 1)[0].message.params ?? null);
    return new Promise((resolve, reject) => {
      const waiter: Waiter = {
        match,
        settle: (message) => {
          clearTimeout(timer);
          resolve(message.params ?? null);
        },
        fail: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      };
      const timer = setTimeout(() => {
        this.waiters.splice(this.waiters.indexOf(waiter), 1);
        reject(new Error(`Timed out: ${method}\n${this.stderr}`));
      }, timeoutMs);
      this.waiters.push(waiter);
    });
  }
  async stop(): Promise<void> {
    await this.request("shutdown");
    this.requestedExit = true;
    this.send({ jsonrpc: "2.0", method: "exit" });
    this.child.stdin.end();
    const timer = setTimeout(() => this.child.kill("SIGKILL"), 5_000);
    const code = await this.closed;
    clearTimeout(timer);
    assert.equal(code, 0, this.stderr);
    assert.equal(this.terminalError, undefined, "protocol failed before normal EOF");
    assert.equal(this.buffer.length, 0, "normal EOF must end between complete frames");
    assert.equal(this.pending.size, 0);
    assert.equal(this.waiters.length, 0);
    this.terminalError = new Error("LSP session closed");
  }
  async kill(): Promise<void> {
    this.child.kill("SIGKILL");
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        this.closed,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("LSP kill did not reach stdio EOF")), 5_000);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  save(prefix: string): void {
    writeFileSync(`${prefix}.client.lsp`, Buffer.concat(this.sent));
    writeFileSync(`${prefix}.server.lsp`, Buffer.concat(this.received));
    writeFileSync(`${prefix}.stderr`, this.stderr);
  }
  private send(message: ObjectValue): void {
    const body = Buffer.from(JSON.stringify(message));
    const header = Buffer.from(`Content-Length: ${body.length}\r\n\r\n`);
    this.sent.push(header, body);
    this.child.stdin.write(header);
    this.child.stdin.write(body);
  }
  private receive(chunk: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    for (;;) {
      const headerEnd = this.buffer.indexOf("\r\n\r\n");
      if (headerEnd < 0) return;
      const header = this.buffer.subarray(0, headerEnd).toString("ascii");
      const length = /^Content-Length:\s*(\d+)$/imu.exec(header);
      assert.ok(length, header);
      const end = headerEnd + 4 + Number(length[1]);
      if (this.buffer.length < end) return;
      const value = object(parse(this.buffer.subarray(headerEnd + 4, end).toString("utf8")));
      if (value.method !== undefined) assert.equal(typeof value.method, "string");
      if (value.id !== undefined)
        assert.ok(typeof value.id === "string" || typeof value.id === "number");
      assert.equal(value.jsonrpc, "2.0");
      const message = value as Message;
      const sequence = ++this.receiveSequence;
      this.buffer = this.buffer.subarray(end);
      if (
        message.method &&
        ["window/logMessage", "window/showMessage", "window/showMessageRequest"].includes(
          message.method,
        )
      ) {
        assert.notEqual(object(message.params ?? null).type, 1, JSON.stringify(message.params));
      }
      if (message.method !== undefined && message.id !== undefined) {
        const result: Json =
          message.method === "workspace/configuration"
            ? array(object(message.params ?? null).items).map(() => null)
            : message.method === "workspace/workspaceFolders"
              ? [{ uri: this.rootUri, name: "fixture" }]
              : null;
        this.send({ jsonrpc: "2.0", id: message.id, result });
      } else if (message.method !== undefined) {
        const notice = { sequence, message };
        const index = this.waiters.findIndex((waiter) => waiter.match(notice));
        if (index >= 0) this.waiters.splice(index, 1)[0].settle(message);
        else this.notifications.push(notice);
      } else {
        assert.equal(typeof message.id, "number");
        const id = message.id as number;
        const pending = this.pending.get(id);
        assert.ok(pending, `unexpected/duplicate response id ${id}`);
        assert.notEqual(Object.hasOwn(value, "result"), Object.hasOwn(value, "error"));
        pending.settle(message);
        this.pending.delete(id);
      }
    }
  }
  private fail(error: Error): void {
    this.terminalError ??= error;
    for (const pending of this.pending.values()) pending.fail(error);
    this.pending.clear();
    for (const waiter of this.waiters) waiter.fail(error);
    this.waiters.length = 0;
  }
}
