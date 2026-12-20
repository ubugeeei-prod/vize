import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { completionNativeProducer } from "../differential/lsp-completion-native-witness.ts";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { sha256 } from "../differential/sha256.ts";
import { decodeFrames, frameMessage } from "../differential/lsp-wire.ts";
import { withCompletionResolveDataSuccessor } from "../differential/lsp-completion-resolve-successor.ts";
import type { JsonRpcMessage, LspFixture, WireObservation } from "../differential/lsp-types.ts";

const raw = fs.readFileSync(
  new URL(
    "../_fixtures/differential/lsp-history/completion-origin-successor-14471/native-issued.json.gz",
    import.meta.url,
  ),
);
assert.equal(sha256(raw), "dcf4c7c42b289cdc1dc0e464e54984c031d8a3464c87e07deddac1d1d16bb7fb");
const retained = JSON.parse(
  gunzipSync(raw, { maxOutputLength: 16 * 1024 * 1024 }).toString("utf8"),
);
assert.equal(retained.schema, "vize.editor.completion-issued-successor.v1");
assert.equal(retained.run, 47496071476);
assert.equal(retained.source, "85d48c54d25ef5f3f018601b0ddb2b8189db3005");
assert.equal(
  retained.producer.sha256,
  "4f2de678286401759b3fb4475bafe35b8f32b4b3a07d92642bbf37eadc9b34a4",
);
assert.deepEqual(retained.credit, { wholeProductNative: false, parity: false });
const manifest = JSON.parse(
  fs.readFileSync(new URL("../_fixtures/differential/lsp/manifest.json", import.meta.url), "utf8"),
);
const context = { build: retained.build, producer: retained.producer };

function fixture(record: (typeof retained.cases)[number]): LspFixture {
  assert.equal(sha256(Buffer.from(record.caseBytesBase64, "base64")), record.caseSha256);
  assert.equal(
    sha256(Buffer.from(record.previousBytesBase64, "base64")),
    record.fixture.expected.sha256,
  );
  const planned = manifest.cases.find((item: { id: string }) => item.id === record.fixture.id);
  assert(planned);
  const files = record.inputs.map(
    (input: { runtimePath: string; bytesBase64: string; sha256: string }) => {
      const bytes = Buffer.from(input.bytesBase64, "base64");
      assert.equal(sha256(bytes), input.sha256);
      return { runtimePath: input.runtimePath, bytes };
    },
  );
  return {
    ...planned,
    data: record.fixture,
    entry: record.fixture.entry,
    files,
    requests: [{ params: record.fixture.request.params, result: record.previous }],
  };
}

function rewrite(
  object: Record<string, unknown>,
  stream: "client" | "server",
  mutate: (messages: JsonRpcMessage[]) => void,
) {
  const field = `${stream}WireBase64`;
  const messages = decodeFrames(Buffer.from(object[field] as string, "base64")).messages;
  mutate(messages);
  const bytes = Buffer.concat(messages.map(frameMessage));
  object[field] = bytes.toString("base64");
  object[`${stream}WireSha256`] = sha256(bytes);
}

function verify(record: (typeof retained.cases)[number]) {
  const observation = record.observation as WireObservation;
  for (const stream of ["client", "server"] as const)
    assert.equal(
      sha256(Buffer.from(observation[`${stream}WireBase64`], "base64")),
      observation[`${stream}WireSha256`],
    );
  const expected = withCompletionResolveDataSuccessor(
    fixture(record),
    {
      jsonrpc: "2.0",
      id: 2,
      result: record.previous,
    },
    observation,
    context,
  );
  const actual = decodeFrames(Buffer.from(observation.serverWireBase64, "base64")).messages.find(
    (message) => message.id === 2 && !message.method,
  );
  assert.deepEqual(actual, expected);
}

test("the two closed successors retain every old field and exactly replay native issued values", () => {
  assert.deepEqual(
    retained.cases.map((record: { previous: unknown[] }) => record.previous.length),
    [30, 2],
  );
  for (const record of retained.cases) verify(record);
});

for (const [name, mutate] of [
  [
    "source",
    (record: (typeof retained.cases)[number]) => {
      record.observation.nativeCompletionWitness.sourceRevision = "0".repeat(40);
    },
  ],
  [
    "source binary",
    (record: (typeof retained.cases)[number]) => {
      record.observation.nativeCompletionWitness.binarySha256 = "0".repeat(64);
    },
  ],
  [
    "native producer",
    (record: (typeof retained.cases)[number]) => {
      record.observation.nativeCompletionWitness.processes[0].launch.sha256 = "0".repeat(64);
    },
  ],
  [
    "client URI",
    (record: (typeof retained.cases)[number]) =>
      rewrite(record.observation, "client", (messages) => {
        const opened = messages.find((message) => message.method === "textDocument/didOpen")!;
        (opened.params!.textDocument as { uri: string }).uri += ".other";
      }),
  ],
  [
    "client version",
    (record: (typeof retained.cases)[number]) =>
      rewrite(record.observation, "client", (messages) => {
        const opened = messages.find((message) => message.method === "textDocument/didOpen")!;
        (opened.params!.textDocument as { version: number }).version = 2;
      }),
  ],
  [
    "issued native value",
    (record: (typeof retained.cases)[number]) => {
      const label = record.previous[0].label;
      const native = record.observation.nativeCompletionWitness.processes[0];
      rewrite(native, "server", (messages) => {
        for (const message of messages) {
          const items = Array.isArray(message.result)
            ? message.result
            : (message.result as { items?: { label: string; data: unknown }[] })?.items;
          const item = items?.find((item: { label: string }) => item.label === label);
          if (item) item.data = { changedNativeIdentity: true };
        }
      });
    },
  ],
  [
    "extra returned opaque value",
    (record: (typeof retained.cases)[number]) =>
      rewrite(record.observation, "server", (messages) => {
        const response = messages.find((message) => message.id === 2 && !message.method)!;
        (
          response.result as {
            data: { vizeCompletion: { item: { data: Record<string, unknown> } } };
          }[]
        )[0].data.vizeCompletion.item.data.extra = "unissued";
      }),
  ],
  [
    "candidate count",
    (record: (typeof retained.cases)[number]) =>
      rewrite(record.observation, "server", (messages) => {
        const response = messages.find((message) => message.id === 2 && !message.method)!;
        (response.result as unknown[]).pop();
      }),
  ],
  [
    "old ranking",
    (record: (typeof retained.cases)[number]) =>
      rewrite(record.observation, "server", (messages) => {
        const response = messages.find((message) => message.id === 2 && !message.method)!;
        (response.result as { sortText: string }[])[0].sortText = "changed";
      }),
  ],
  [
    "candidate order",
    (record: (typeof retained.cases)[number]) =>
      rewrite(record.observation, "server", (messages) => {
        const response = messages.find((message) => message.id === 2 && !message.method)!;
        (response.result as unknown[]).reverse();
      }),
  ],
  [
    "native request URI",
    (record: (typeof retained.cases)[number]) =>
      rewrite(record.observation.nativeCompletionWitness.processes[0], "client", (messages) => {
        for (const message of messages.filter(
          (message) => message.method === "textDocument/completion",
        ))
          (message.params!.textDocument as { uri: string }).uri += ".other";
      }),
  ],
] as const) {
  test(`the relational oracle rejects changed ${name}`, () => {
    for (const original of retained.cases) {
      const record = structuredClone(original);
      mutate(record);
      assert.throws(() => verify(record));
    }
  });
}

test("unknown issued opaque fields survive and cannot be dropped from the returned item", () => {
  const record = structuredClone(retained.cases[0]);
  const label = record.previous[0].label;
  const unknown = { nested: [1, "issued opaque", { flag: true }] };
  rewrite(record.observation.nativeCompletionWitness.processes[0], "server", (messages) => {
    for (const message of messages) {
      const items = Array.isArray(message.result)
        ? message.result
        : (message.result as { items?: { label: string; data: Record<string, unknown> }[] })?.items;
      const item = items?.find((item: { label: string }) => item.label === label);
      if (item) item.data.newNativeField = unknown;
    }
  });
  rewrite(record.observation, "server", (messages) => {
    for (const message of messages) {
      const items = message.result;
      if (!Array.isArray(items)) continue;
      const item = items.find((item) => item.label === label);
      if (item) item.data.vizeCompletion.item.data.newNativeField = unknown;
    }
  });
  verify(record);
  rewrite(record.observation, "server", (messages) => {
    const response = messages.find((message) => message.id === 2 && !message.method)!;
    delete (
      response.result as { data: { vizeCompletion: { item: { data: Record<string, unknown> } } } }[]
    )[0].data.vizeCompletion.item.data.newNativeField;
  });
  assert.throws(() => verify(record));
});

test("original case bytes and unrelated complete responses receive no relaxation", () => {
  const record = retained.cases[0];
  const source = fixture(record);
  assert.throws(() =>
    withCompletionResolveDataSuccessor(
      { ...source, case: { ...source.case, sha256: "0".repeat(64) } },
      { jsonrpc: "2.0", id: 2, result: record.previous },
      record.observation,
      context,
    ),
  );
  const expected = { jsonrpc: "2.0", id: 2, result: [{ label: "foreign", data: { keep: true } }] };
  assert.equal(
    withCompletionResolveDataSuccessor(
      { ...source, id: "lsp/other-case" },
      expected,
      record.observation,
    ),
    expected,
  );
});

test("closed completions require the original checker independently of the workspace pin", () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const provider = completionNativeProducer(root, {});
  assert.equal(provider.version, "Version 7.0.2");
  const original = path.join(
    root,
    "tests/node_modules",
    `historical-checker-${process.platform}-${process.arch}`,
    "lib",
    process.platform === "win32" ? "tsc.exe" : "tsc",
  );
  assert.equal(provider.executable, fs.realpathSync(original));
  assert.equal(provider.sha256, sha256(fs.readFileSync(original)));
  assert.equal(completionNativeProducer(root, { CORSA_PATH: original }).sha256, provider.sha256);
  assert.throws(
    () => completionNativeProducer(root, { CORSA_PATH: process.execPath }),
    /locked original SDK/,
  );
  assert.throws(
    () => completionNativeProducer(root, { TSGO_PATH: process.execPath }),
    /explicit original/,
  );
});
