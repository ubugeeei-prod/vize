import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { EVIDENCE, RECIPE, type Json, json, record, readJson, save, sha } from "./common.ts";

export type Message = { [key: string]: Json };
export type Session = {
  initialize(roots: string | readonly string[], options: Record<string, boolean>): Promise<unknown>;
  request(method: string, params: unknown, timeout?: number): Promise<unknown>;
  notify(method: string, params: unknown): void;
  notificationObservers: Array<(method: string, params: unknown) => void>;
  responseObservers: Array<(message: unknown) => void>;
  shutdown(): Promise<void>;
  waitForClosed(timeout?: number): Promise<void>;
  kill(): Promise<void>;
  readonly exitedGracefully: boolean;
};
function session(value: unknown): asserts value is Session {
  record(value, "original source client");
  for (const key of ["initialize", "request", "notify", "shutdown", "waitForClosed", "kill"])
    assert.ok(typeof value[key] === "function", key);
  for (const key of ["notificationObservers", "responseObservers"])
    assert.ok(Array.isArray(value[key]));
  assert.equal(typeof value.exitedGracefully, "boolean");
}
export async function openSession(source: string): Promise<Session> {
  const module: unknown = await import(
    pathToFileURL(path.join(source, "tests/tooling/support/lsp/session.ts")).href
  );
  record(module);
  assert.ok(typeof module.LspSession === "function");
  const value: unknown = Reflect.construct(module.LspSession, [
    { repoRoot: source, binary: path.join(source, "target/ci/vize") },
  ]);
  session(value);
  return value;
}
export function message(value: unknown): asserts value is Message {
  record(value, "whole JSON-RPC packet");
  json(value);
  assert.equal(value.jsonrpc, "2.0");
  assert.ok(
    typeof value.method === "string" ||
      typeof value.id === "number" ||
      typeof value.id === "string",
  );
  if (Object.hasOwn(value, "id"))
    assert.ok(
      typeof value.id === "string" ||
        (typeof value.id === "number" && Number.isSafeInteger(value.id)),
      "complete supported JSON-RPC id domain",
    );
  if (typeof value.method === "string")
    assert.ok(
      !Object.hasOwn(value, "result") && !Object.hasOwn(value, "error"),
      "request/notification cannot also be a response",
    );
  else
    assert.ok(
      Object.hasOwn(value, "id") &&
        Object.hasOwn(value, "result") !== Object.hasOwn(value, "error"),
      "one complete response outcome",
    );
}
export function wireInventory(
  client: Message[],
  server: Message[],
): { clientRequests: number; serverRequests: number } {
  const key = (packet: Message) => `${typeof packet.id}:${JSON.stringify(packet.id)}`;
  function direction(requestWire: Message[], responseWire: Message[], label: string): number {
    const requests = requestWire.filter(
      (packet) => typeof packet.method === "string" && Object.hasOwn(packet, "id"),
    );
    const responses = responseWire.filter(
      (packet) => packet.method === undefined && Object.hasOwn(packet, "id"),
    );
    const ids = requests.map(key);
    assert.equal(new Set(ids).size, ids.length, `${label}: duplicate request id`);
    const responseIds = responses.map(key);
    assert.equal(new Set(responseIds).size, responseIds.length, `${label}: duplicate response id`);
    assert.deepEqual(
      [...responseIds].sort(),
      [...ids].sort(),
      `${label}: orphan or missing whole response, including string ids`,
    );
    return requests.length;
  }
  return {
    clientRequests: direction(client, server, "client request/server response"),
    serverRequests: direction(server, client, "server request/client response"),
  };
}
export function decode(bytes: Buffer): Message[] {
  const messages: Message[] = [];
  let offset = 0;
  while (offset < bytes.length) {
    const separator = bytes.indexOf("\r\n\r\n", offset);
    assert.ok(separator >= offset, "complete frame header");
    const headers = [
      ...bytes
        .subarray(offset, separator)
        .toString("ascii")
        .matchAll(/^Content-Length: (\d+)$/gim),
    ];
    assert.equal(headers.length, 1);
    const header = headers[0];
    assert.ok(header);
    const length = Number(header[1]);
    assert.ok(Number.isSafeInteger(length) && length >= 0);
    const end = separator + 4 + length;
    assert.ok(end <= bytes.length, "whole frame body");
    const packet: unknown = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(separator + 4, end)),
    );
    message(packet);
    messages.push(packet);
    offset = end;
  }
  assert.equal(offset, bytes.length);
  return messages;
}
export class Journal {
  readonly notifications: Message[] = [];
  readonly responses: Message[] = [];
  private readonly listeners = new Set<() => void>();
  private readonly rawNotifications: unknown[] = [];
  private readonly rawResponses: unknown[] = [];
  constructor(client: Session, tracePath?: string) {
    const retain = () => {
      if (tracePath)
        save(tracePath, { notifications: this.rawNotifications, responses: this.rawResponses });
    };
    client.notificationObservers.push((method, params) => {
      const packet: unknown = {
        jsonrpc: "2.0",
        method,
        ...(params === undefined ? {} : { params }),
      };
      this.rawNotifications.push(packet);
      retain();
      message(packet);
      this.notifications.push(packet);
      for (const listener of [...this.listeners]) listener();
    });
    client.responseObservers.push((packet) => {
      this.rawResponses.push(packet);
      retain();
      message(packet);
      this.responses.push(packet);
    });
  }
  cursor(): number {
    return this.notifications.length;
  }
  async publication(cursor: number, uri: string, version: number): Promise<Message> {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.listeners.delete(check);
        reject(
          new Error(`no fresh publication for ${uri} version ${version} after cursor ${cursor}`),
        );
      }, 30_000);
      const check = () => {
        const found = this.notifications.slice(cursor).find((packet) => {
          if (packet.method !== "textDocument/publishDiagnostics") return false;
          const params = packet.params;
          if (!params || Array.isArray(params) || typeof params !== "object") return false;
          return params.uri === uri && params.version === version;
        });
        if (found) {
          clearTimeout(timeout);
          this.listeners.delete(check);
          resolve(found);
        }
      };
      this.listeners.add(check);
      check();
    });
  }
}
export function diagnostic(packet: Message, uri: string, version: number): Message {
  assert.equal(packet.method, "textDocument/publishDiagnostics");
  const value = packet.params;
  record(value);
  json(value);
  assert.equal(value.uri, uri);
  assert.equal(value.version, version);
  assert.ok(Array.isArray(value.diagnostics));
  const found = value.diagnostics.find((entry) => {
    if (!entry || Array.isArray(entry) || typeof entry !== "object") return false;
    return entry.source === "vize/lint" && entry.code === "vue/no-multi-spaces";
  });
  assert.ok(found, "original positive lint diagnostic survives codeActions disable");
  record(found);
  json(found);
  return found;
}
export function captureDirectories(source: string): string[] {
  const root = path.join(source, "target/differential/lsp-sessions");
  return fs.existsSync(root) ? fs.readdirSync(root).map((entry) => path.join(root, entry)) : [];
}
export function reconcile(
  directory: string,
  revision: string,
  binarySha256: string,
  journal?: Journal,
): { client: Buffer; server: Message[]; serverBytes: Buffer; stderrBytes: Buffer } {
  const observation = readJson(path.join(directory, "observation.json"));
  record(observation);
  assert.equal(observation.schema, "vize.lsp.session.observation");
  assert.equal(observation.version, 1);
  assert.equal(observation.state, "process-closed");
  assert.equal(observation.sourceRevision, revision);
  record(observation.binary);
  assert.equal(observation.binary.sourceRevision, revision);
  assert.equal(observation.binary.binarySha256, binarySha256);
  assert.equal(observation.binary.binaryPath, "target/ci/vize");
  record(observation.buildReceipt);
  assert.equal(observation.buildReceipt.schema, "vize.differential.build");
  assert.equal(observation.buildReceipt.version, 1);
  assert.equal(observation.buildReceipt.recipe, RECIPE);
  assert.equal(observation.buildReceipt.sourceRevision, revision);
  assert.equal(observation.buildReceipt.binarySha256, binarySha256);
  assert.equal(observation.buildReceipt.binaryPath, "target/ci/vize");
  record(observation.versionProbe);
  assert.equal(observation.versionProbe.exitStatus, 0);
  assert.equal(observation.versionProbe.signal, null);
  assert.equal(observation.versionProbe.processError, null);
  assert.ok(typeof observation.versionProbe.stdoutBase64 === "string");
  assert.equal(
    Buffer.from(observation.versionProbe.stdoutBase64, "base64").toString("utf8").trim(),
    observation.binary.cliVersion,
  );
  record(observation.process);
  assert.deepEqual(observation.process, { exitStatus: 0, signal: null, error: null });
  record(observation.streams);
  const buffers = new Map<string, Buffer>();
  for (const name of ["client", "server", "stderr"]) {
    const stream: unknown = observation.streams[name];
    record(stream);
    assert.equal(stream.path, `${name}.bin`);
    const bytes = fs.readFileSync(path.join(directory, `${name}.bin`));
    assert.equal(stream.sha256, sha(bytes));
    assert.equal(stream.capturedBytes, bytes.length);
    assert.equal(stream.observedBytes, bytes.length);
    assert.equal(stream.truncated, false);
    buffers.set(name, bytes);
    if (name !== "stderr") {
      record(stream.framing);
      assert.equal(stream.framing.state, "complete");
      assert.equal(stream.framing.messageCount, decode(bytes).length);
    }
  }
  const client = buffers.get("client");
  const serverBytes = buffers.get("server");
  assert.ok(client && serverBytes);
  const clientPackets = decode(client);
  const requests = clientPackets.filter(
    (packet) => typeof packet.method === "string" && Object.hasOwn(packet, "id"),
  );
  const server = decode(serverBytes);
  wireInventory(clientPackets, server);
  const responses = server.filter(
    (packet) => Object.hasOwn(packet, "id") && packet.method === undefined,
  );
  assert.equal(
    new Set(requests.map((packet) => packet.id)).size,
    requests.length,
    "no duplicate client request id",
  );
  for (const request of requests)
    assert.equal(
      responses.filter((response) => response.id === request.id).length,
      1,
      "every original request has exactly one complete terminal response",
    );
  assert.equal(responses.length, requests.length, "no unmatched server response");
  const shutdown = requests.filter((packet) => packet.method === "shutdown");
  assert.equal(shutdown.length, 1);
  const shutdownId = shutdown[0]?.id;
  assert.deepEqual(
    responses.find((packet) => packet.id === shutdownId),
    { jsonrpc: "2.0", id: shutdownId, result: null },
  );
  assert.ok(decode(client).some((packet) => packet.method === "exit"));
  if (journal) {
    assert.deepEqual(
      responses.filter((packet) => typeof packet.id === "number"),
      journal.responses,
      "passive full response journal reconciles with all received bytes",
    );
    assert.deepEqual(
      server.filter((packet) => typeof packet.method === "string" && typeof packet.id !== "number"),
      journal.notifications,
      "passive notification journal reconciles with all received bytes",
    );
  }
  const stderrBytes = buffers.get("stderr");
  assert.ok(stderrBytes);
  return { client, server, serverBytes, stderrBytes };
}
export async function closeAndRetain(
  client: Session,
  journal: Journal,
  source: string,
  previous: string[],
  lane: string,
  revision: string,
  priorErrors: unknown[],
): Promise<{ client: Buffer; server: Message[]; serverBytes: Buffer; stderrBytes: Buffer }> {
  const errors = [...priorErrors];
  let forcedCleanup = false;
  try {
    await client.shutdown();
    await client.waitForClosed();
    assert.equal(client.exitedGracefully, true);
  } catch (error) {
    errors.push(error);
    forcedCleanup = true;
    try {
      await client.kill();
      await client.waitForClosed();
    } catch (cleanup) {
      errors.push(cleanup);
    }
  }
  const directories = captureDirectories(source).filter((entry) => !previous.includes(entry));
  const output = path.join(EVIDENCE, "sessions", lane);
  fs.mkdirSync(output, { recursive: true });
  // Save all actual source captures before any packet or terminal verdict assertion.
  for (const directory of directories)
    fs.cpSync(directory, path.join(output, path.basename(directory)), { recursive: true });
  save(path.join(output, "passive-journal.json"), {
    responses: journal.responses,
    notifications: journal.notifications,
  });
  save(path.join(output, "terminal.json"), {
    forcedCleanup,
    exitedGracefully: client.exitedGracefully,
    errors: errors.map((error) =>
      error instanceof Error ? `${error.name}: ${error.message}` : String(error),
    ),
  });
  assert.equal(forcedCleanup, false, "forced cleanup never qualifies");
  assert.equal(directories.length, 1, "one source capture per actual session");
  const directory = directories[0];
  assert.ok(directory);
  const reconciled = reconcile(
    directory,
    revision,
    sha(fs.readFileSync(path.join(source, "target/ci/vize"))),
    journal,
  );
  if (errors.length) throw new AggregateError(errors, lane);
  return reconciled;
}
