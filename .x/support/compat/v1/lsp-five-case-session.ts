import assert from "node:assert/strict";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import type { Diagnostic } from "./lsp-five-case.ts";

type Message = {
  id?: number;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: unknown;
};
export type Publication = { uri: string; version?: number; diagnostics: Diagnostic[] };

const RESPONSE_TIMEOUT = 60_000;

/** What the checker knows about the shared label, which no parser can tell. */
export const LABEL_HOVER = "```typescript\n(alias) const label: string\n```";

/** Whether the server logged a checker's answer in the pass that completed this version. */
export function checkerAnswered(stderr: string, uri: string, version: number): boolean {
  const end = stderr.indexOf(`sent collected diagnostics for ${uri} version ${version}\n`);
  if (end < 0) return false;
  const log = stderr.slice(0, end);
  // Initial Vue reads bypass collect_async. Only count the latest attempt for this document.
  const initial = (event: string) =>
    `phase="initial_api_read" event="${event}" host_uri=${uri} version=${version} `;
  const prepared = log.lastIndexOf(initial("prepared"));
  const collected = log.lastIndexOf(`collect_async: ${uri}\n`);
  return prepared > collected
    ? log.includes(initial("complete"), prepared)
    : collected >= 0 && / corsa diagnostics count: \d+\n/u.test(log.slice(collected));
}

/** One real `vize-lsp` process spoken to over its stdio, with every message kept. */
export class LspFiveCaseSession {
  readonly publications: Publication[] = [];
  readonly serverRequests: string[] = [];
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly exit: Promise<{ code: number | null; signal: string | null }>;
  private readonly pending = new Map<number, (message: Message) => void>();
  private buffer = Buffer.alloc(0);
  private sequence = 0;
  private failure: Error | null = null;
  stderr = "";

  constructor(server: string, cwd: string) {
    const env = { ...process.env };
    // These select another checker or change what the server logs.
    for (const name of Object.keys(env))
      if (/^(?:CORSA|TSGO|TSRS|VIZE)_|^RUST_LOG$/u.test(name)) delete env[name];
    env.VIZE_TRACE_EDITOR_PREPARATION = "1";
    this.child = spawn(server, [], { cwd, env, stdio: "pipe" });
    this.exit = new Promise((resolve) => {
      this.child.once("error", (error) => {
        this.failure = error;
        resolve({ code: null, signal: null });
      });
      this.child.once("close", (code, signal) => resolve({ code, signal }));
    });
    this.child.stdin.on("error", (error) => (this.failure = error));
    this.child.stderr.on("data", (chunk: Buffer) => (this.stderr += chunk.toString("utf8")));
    this.child.stdout.on("data", (chunk: Buffer) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      this.drain();
    });
  }

  private drain() {
    for (;;) {
      const header = this.buffer.indexOf("\r\n\r\n");
      if (header < 0) return;
      const length = /^Content-Length: (\d+)$/mu.exec(this.buffer.toString("ascii", 0, header));
      assert.ok(length, "framed server message");
      const end = header + 4 + Number(length[1]);
      if (this.buffer.length < end) return;
      const message = JSON.parse(this.buffer.toString("utf8", header + 4, end)) as Message;
      this.buffer = this.buffer.subarray(end);
      this.receive(message);
    }
  }

  private receive(message: Message) {
    if (message.method === undefined) {
      this.pending.get(message.id!)?.(message);
      this.pending.delete(message.id!);
    } else if (message.id !== undefined) {
      this.serverRequests.push(message.method);
      this.send({ id: message.id, result: null });
    } else if (message.method === "textDocument/publishDiagnostics")
      this.publications.push(message.params as Publication);
  }

  private send(message: Message) {
    const body = JSON.stringify({ jsonrpc: "2.0", ...message });
    this.child.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
  }

  notify(method: string, params?: unknown) {
    this.send({ method, params });
  }

  async request(method: string, params?: unknown): Promise<unknown> {
    const id = ++this.sequence;
    const answer = new Promise<Message>((resolve) => this.pending.set(id, resolve));
    this.send({ id, method, params });
    const deadline = AbortSignal.timeout(RESPONSE_TIMEOUT);
    const message = await Promise.race([
      answer,
      this.exit.then(() => this.fail(`the server exited during ${method}`)),
      new Promise<never>((_, reject) =>
        deadline.addEventListener("abort", () => reject(this.error(`${method} timed out`))),
      ),
    ]);
    assert.equal(message.error, undefined, method);
    return message.result;
  }

  private error(reason: string) {
    return new Error(`${reason}: ${this.failure?.message ?? ""}\n${this.stderr.slice(-4000)}`);
  }

  private fail(reason: string): never {
    throw this.error(reason);
  }

  /**
   * The server's complete result for one version. It publishes what it knows
   * before the type checker answers, and logs one line after the full result.
   * That line also follows a result without a checker, so `checked` says
   * whether the checker answered in the same pass.
   */
  async complete(uri: string, version: number) {
    const sent = `sent collected diagnostics for ${uri} version ${version}\n`;
    const deadline = Date.now() + RESPONSE_TIMEOUT;
    while (!this.stderr.includes(sent)) {
      if (this.failure || this.child.exitCode !== null) this.fail("the server stopped");
      if (Date.now() > deadline) this.fail(`version ${version} was never completed`);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    // The answer to a later request follows every queued publication.
    await this.request("textDocument/documentSymbol", { textDocument: { uri } });
    const checked = checkerAnswered(this.stderr, uri, version);
    const publication = this.publications.findLast((p) => p.uri === uri && p.version === version);
    if (!publication) return this.fail(`version ${version} was never published`);
    return { diagnostics: publication.diagnostics, checked };
  }

  /** Whether the type checker resolves the alias import in the open text right now. */
  async knowsLabel(uri: string, text: string): Promise<boolean> {
    const lines = text.split("\n");
    const line = lines.findIndex((value) => value.includes("@shared/label"));
    const hover = (await this.request("textDocument/hover", {
      textDocument: { uri },
      position: { line, character: lines[line]!.indexOf("label") + 1 },
    })) as { contents?: { value?: string } } | null;
    return hover?.contents?.value === LABEL_HOVER;
  }

  async shutdown() {
    const answer = await this.request("shutdown");
    this.notify("exit");
    this.child.stdin.end();
    const timer = setTimeout(() => this.child.kill("SIGKILL"), 10_000);
    const { code, signal } = await this.exit;
    clearTimeout(timer);
    return { answer, code, signal, trailingBytes: this.buffer.length };
  }

  kill() {
    this.child.kill("SIGKILL");
  }
}
