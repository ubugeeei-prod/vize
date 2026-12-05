import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { decodeFrames } from "../differential/lsp-wire.ts";

function sha256(bytes: Buffer) {
  return createHash("sha256").update(bytes).digest("hex");
}

type NativeItem = {
  label: unknown;
  data: Record<string, unknown>;
  [field: string]: unknown;
};
const captured = fs.readFileSync(
  new URL(
    "../_fixtures/differential/lsp-history/completion-origin-successor-14471/native-issued.json.gz",
    import.meta.url,
  ),
);
assert.equal(sha256(captured), "dcf4c7c42b289cdc1dc0e464e54984c031d8a3464c87e07deddac1d1d16bb7fb");
const history = JSON.parse(
  gunzipSync(captured, { maxOutputLength: 16 * 1024 * 1024 }).toString("utf8"),
);
const bytes = fs.readFileSync(
  new URL(
    "../_fixtures/differential/lsp/template-string-literal-completion/native-issued.expected.json",
    import.meta.url,
  ),
);
assert.equal(sha256(bytes), "d68f0ba7bc04415f1982f28f217f2670df9ce63efff0aff4be1dcf425881ae96");
const fixture = JSON.parse(bytes.toString("utf8"));

test("the complete literal native oracle comes from both independent pinned wire replies", () => {
  assert.equal(fixture.schema, "vize.literal-completion.native-issued.v1");
  assert.equal(fixture.origin.source, history.source);
  assert.equal(fixture.origin.run, history.run);
  assert.equal(fixture.origin.qualificationCredit, false);
  assert.equal(fixture.origin.fixtureSha256, sha256(captured));
  assert.equal(fixture.origin.nativeSha256, history.producer.sha256);
  assert.equal(history.producer.version, "Version 7.0.2");
  const record = history.cases.find(
    (record: { fixture: { id: string } }) =>
      record.fixture.id === "lsp/regression/template-string-literal-completion",
  );
  assert(record);
  assert.equal(record.observation.nativeCompletionWitness.processes.length, 1);
  const process = record.observation.nativeCompletionWitness.processes[0];
  assert.deepEqual(process.launch.args, ["--lsp", "--stdio"]);
  assert.equal(process.launch.parentSha256, history.build.binarySha256);
  assert.equal(process.launch.sha256, fixture.origin.nativeSha256);
  const client = Buffer.from(process.clientWireBase64, "base64");
  const server = Buffer.from(process.serverWireBase64, "base64");
  assert.equal(sha256(client), fixture.origin.clientWireSha256);
  assert.equal(sha256(server), fixture.origin.serverWireSha256);
  const requests = decodeFrames(client).messages.filter(
    (message) => message.method === "textDocument/completion",
  );
  const responses = decodeFrames(server).messages;
  assert.equal(requests.length, 2);
  for (const request of requests) {
    const normalized = structuredClone(request);
    delete normalized.id;
    const document = normalized.params!.textDocument as { uri: string };
    const nativePath = fileURLToPath(document.uri);
    document.uri = "{{REQUEST_URI}}";
    assert.deepEqual(normalized, fixture.request);
    const replies = responses.filter((message) => message.id === request.id && !message.method);
    assert.equal(replies.length, 1);
    assert.equal(replies[0].error, undefined);
    const reply = replies[0].result as { isIncomplete: boolean; items: NativeItem[] };
    assert.equal(reply.isIncomplete, false);
    assert.deepEqual(
      reply.items.map((item) => item.label),
      ["/", "/about"],
    );
    const items = structuredClone(reply.items);
    for (const item of items) {
      assert.equal(item.data.fileName, nativePath);
      assert.equal(item.data.position, fixture.nativeUtf16Offset);
      item.data.fileName = "{{NATIVE_PATH}}";
    }
    assert.deepEqual(items, fixture.items, "every native field survives the finite path binding");
  }
});
