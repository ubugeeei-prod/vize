import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";
import { LspRequestError, LspSession } from "../../tests/tooling/support/lsp/session.ts";
import type {
  JsonRpcMessage,
  LspInitializationOptions,
} from "../../tests/tooling/support/lsp/protocol.ts";
import { ownedSessionDirectory } from "../../tests/tooling/support/lsp/javascript-workspace-captures.ts";
import { decodeFrames } from "../../tests/differential/lsp-wire.ts";
import { hash } from "../../tests/performance/support/current-baseline/wire.ts";
import {
  asArray,
  asNumber,
  asRecord,
  asString,
  asStringArray,
  parseJson,
  readJson,
} from "../../tools/support/json-value.ts";
import { input, save } from "./plan.ts";

export function loadUntimed() {
  const bytes = input("untimed-cases.json"),
    corpus = asRecord(parseJson(bytes.toString("utf8")));
  assert.equal(corpus.productSource, "0e983bc4080be598825072332f45ccafcdd896e5");
  const sources = new Map<string, Buffer>();
  for (const [key, value] of Object.entries(asRecord(corpus.sources))) {
    const meta = asRecord(value);
    assert.equal(Object.hasOwn(meta, "text"), !Object.hasOwn(meta, "file"));
    const source = Object.hasOwn(meta, "text")
      ? Buffer.from(asString(meta.text))
      : input(asString(meta.file));
    assert.equal(source.length, asNumber(meta.bytes));
    assert.equal(hash(source), asString(meta.sha256));
    sources.set(key, source);
  }
  const cases = asArray(corpus.cases).map((value) => asRecord(value));
  assert.equal(cases.length, 28);
  const ids = new Set<string>();
  let executions = 0,
    rpc = 0,
    linked = 0;
  for (const item of cases) {
    const id = asString(item.id);
    assert(/^[a-z0-9-]+$/.test(id));
    assert(!ids.has(id));
    ids.add(id);
    const roles = asStringArray(item.roles);
    assert(roles.length > 0 && new Set(roles).size === roles.length);
    assert(roles.every((role) => role === "base" || role === "head"));
    const steps = asArray(item.steps).map((value) => asRecord(value)),
      shutdownId = asNumber(item.shutdownId);
    const queries = steps.filter((step) => step.kind === "query" || step.kind === "batchQuery");
    assert.equal(shutdownId, queries.length + 2);
    assert.equal(item.expectedClientRpcCount, shutdownId);
    assert.equal(item.expectedLinkedQueryCount, queries.length);
    for (const [index, step] of queries.entries()) {
      const packets = step.kind === "query" ? [step.expected] : asArray(step.expectedAlternatives);
      assert(packets.length === 1 || (step.kind === "batchQuery" && packets.length === 2));
      for (const packet of packets) {
        assert.equal(asRecord(packet).id, index + 2);
        assert.equal(asRecord(packet).jsonrpc, "2.0");
      }
    }
    for (const step of steps) {
      assert(
        ["open", "change", "close", "query", "batchQuery", "notify"].includes(asString(step.kind)),
      );
      if (step.source !== undefined) assert(sources.has(asString(step.source)));
    }
    executions += roles.length;
    rpc += roles.length * shutdownId;
    linked += roles.length * queries.length;
  }
  assert.equal(executions, 42);
  assert.equal(rpc, 255);
  assert.equal(linked, 171);
  return { cases, sources, corpusHash: hash(bytes) };
}

async function main(): Promise<void> {
  assert.equal(process.platform, "linux");
  assert.equal(process.version, "v24.14.0");
  assert.equal(
    process.env.VIZE_LSP_CURRENT_BASELINE,
    undefined,
    "untimed correctness makes no RSS/timing sample",
  );
  const file = process.argv[2];
  assert(file);
  const config = asRecord(readJson(file)),
    corpus = loadUntimed(),
    id = asString(config.caseId),
    role = asString(config.role);
  const item = corpus.cases.find((row) => row.id === id);
  assert(item);
  assert(asStringArray(item.roles).includes(role));
  assert.equal(config.corpusHash, corpus.corpusHash);
  const sourceRoot = asString(config.sourceRoot),
    workspace = asString(config.workspace),
    output = asString(config.output);
  const filename = asString(item.fileName);
  assert(path.basename(filename) === filename);
  const actual = path.join(workspace, filename),
    uri = pathToFileURL(actual).href;
  for (const value of asArray(item.workspaceFiles)) {
    const entry = asRecord(value),
      name = asString(entry.path);
    assert(path.basename(name) === name);
    const bytes = Buffer.from(asString(entry.text));
    assert.equal(bytes.length, entry.bytes);
    assert.equal(hash(bytes), entry.sha256);
    fs.writeFileSync(path.join(workspace, name), bytes, { flag: "wx" });
  }
  const captures = path.join(sourceRoot, "target/differential/lsp-sessions");
  fs.mkdirSync(captures, { recursive: true });
  const before = fs.readdirSync(captures),
    responses: JsonRpcMessage[] = [],
    notifications: unknown[] = [],
    errors: string[] = [];
  let session: LspSession | undefined;
  const remember = (error: unknown) =>
    errors.push(error instanceof Error ? (error.stack ?? error.message) : String(error));
  const available = () =>
    assert(
      Date.now() + 30_000 <= asNumber(config.workDeadline),
      "no complete original30s operation remains in this new bounded control",
    );
  try {
    available();
    session = new LspSession({
      repoRoot: sourceRoot,
      binary: path.join(sourceRoot, "target/ci/vize"),
    });
    session.responseObservers.push((message) => responses.push(message));
    session.notificationObservers.push((method, params) => notifications.push({ method, params }));
    const options = asRecord(item.initializationOptions);
    assert(
      Object.values(options).every(
        (value) => typeof value === "boolean" || typeof value === "number",
      ),
    );
    const initialized = asRecord(
      await session.initialize(workspace, options as LspInitializationOptions),
    );
    assert.equal(
      asRecord(initialized.capabilities).linkedEditingRangeProvider ?? false,
      item.linkedEditingRangeProvider,
    );
    for (const value of asArray(item.steps)) {
      available();
      const step = asRecord(value),
        kind = asString(step.kind);
      if (kind === "open" || kind === "change") {
        const bytes = corpus.sources.get(asString(step.source))!;
        fs.writeFileSync(actual, bytes);
        session.notify(
          kind === "open" ? "textDocument/didOpen" : "textDocument/didChange",
          kind === "open"
            ? {
                textDocument: {
                  uri,
                  languageId: asString(item.languageId),
                  version: asNumber(step.version),
                  text: bytes.toString("utf8"),
                },
              }
            : {
                textDocument: { uri, version: asNumber(step.version) },
                contentChanges: [{ text: bytes.toString("utf8") }],
              },
        );
      } else if (kind === "close")
        session.notify("textDocument/didClose", { textDocument: { uri } });
      else if (kind === "notify") session.notify(asString(step.method), step.params);
      else {
        assert(kind === "query" || kind === "batchQuery");
        const alternatives =
            kind === "query" ? [step.expected] : asArray(step.expectedAlternatives),
          id = asNumber(asRecord(alternatives[0]).id);
        try {
          await session.request(
            "textDocument/linkedEditingRange",
            { textDocument: { uri }, position: step.position },
            30000,
            () => (kind === "batchQuery" ? (asArray(step.following) as JsonRpcMessage[]) : []),
          );
        } catch (error) {
          assert(
            error instanceof LspRequestError,
            "transport/timeout failure cannot satisfy a product error oracle",
          );
        }
        const packet = responses.find((message) => message.id === id);
        assert(
          alternatives.some((expected) => isDeepStrictEqual(packet, expected)),
          `complete unexpected response in ${id}`,
        );
      }
    }
  } catch (error) {
    remember(error);
  } finally {
    if (session) {
      try {
        await session.shutdown();
      } catch (error) {
        remember(error);
      }
      try {
        await session.waitForClosed();
        assert(session.exitedGracefully);
      } catch (error) {
        remember(error);
      }
    }
    try {
      const owned = ownedSessionDirectory(before, fs.readdirSync(captures), process.pid),
        directory = path.join(captures, owned);
      fs.cpSync(directory, path.join(output, "raw"), { recursive: true });
      const raw = decodeFrames(fs.readFileSync(path.join(directory, "server.bin"))).messages.filter(
        (message) => message.method === undefined,
      );
      assert.deepEqual(raw, responses);
      const shutdownId = asNumber(item.shutdownId);
      assert.deepEqual(
        responses.map((message) => message.id),
        Array.from({ length: shutdownId }, (_, index) => index + 1),
      );
      for (const value of asArray(item.steps)
        .map((entry) => asRecord(entry))
        .filter((entry) => entry.kind === "query" || entry.kind === "batchQuery")) {
        const alternatives =
            value.kind === "query" ? [value.expected] : asArray(value.expectedAlternatives),
          packet = responses.find((message) => message.id === asRecord(alternatives[0]).id);
        assert(alternatives.some((expected) => isDeepStrictEqual(packet, expected)));
      }
      assert.deepEqual(responses.at(-1), { jsonrpc: "2.0", id: shutdownId, result: null });
    } catch (error) {
      remember(error);
    }
    save(path.join(output, "outcome.json"), {
      id,
      role,
      corpusHash: corpus.corpusHash,
      responses,
      notifications,
      errors,
      exitedGracefully: session?.exitedGracefully ?? false,
      scope:
        "full source-built linked/shutdown controls; no claimed-owner cancellation, RSS, timing or generic-native parity",
    });
  }
  assert.deepEqual(errors, []);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await main();
