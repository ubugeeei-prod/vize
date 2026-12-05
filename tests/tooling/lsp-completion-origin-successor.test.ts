import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { decodeFrames, frameMessage } from "../differential/lsp-wire.ts";
import { withVueCompletionImportSuccessor } from "../differential/lsp-vue-import-successor.ts";
import {
  withCompletionOriginSuccessor,
  verifyCompletionOriginEvidence,
} from "../differential/lsp-completion-origin-successor.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const directory = new URL(
  "../_fixtures/differential/lsp-history/completion-origin-successor-14471/",
  import.meta.url,
);
const read = (file: string) => fs.readFileSync(new URL(file, directory));
const json = (file: string) => JSON.parse(read(file).toString("utf8"));
const id = "lsp/fix-history/member-completion-without-vue-extras-3936";
const original = fs.readFileSync(
  new URL(
    "../_fixtures/differential/lsp-history/member-completion-without-vue-extras-3936/expected.json",
    import.meta.url,
  ),
);
const previous = withVueCompletionImportSuccessor(root, id, original);
const beforeWire = gunzipSync(read("before-wire.bin.gz"));
const afterWire = gunzipSync(read("after-wire.bin.gz"));
const evidence = () => ({
  before: json("before.json"),
  after: json("after.json"),
  identity: json("source-identity.json"),
  catalog: json("owned-globals.json"),
  beforeWire,
  afterWire,
});
const verify = (value: ReturnType<typeof evidence>) =>
  verifyCompletionOriginEvidence(
    value.before,
    value.after,
    previous,
    value.identity,
    value.catalog,
    value.beforeWire,
    value.afterWire,
  );

test("3936 keeps the prior import successor and changes only the captured owned-helper count", () => {
  verify(evidence());
  assert.deepEqual(withCompletionOriginSuccessor(root, id, original, previous), json("after.json"));
  assert.deepEqual(previous, json("before.json"));
  assert.equal(beforeWire.length, 140673);
  assert.equal(afterWire.length, 1203607);
});

for (const [name, mutate] of [
  [
    "count",
    (value: ReturnType<typeof evidence>) => {
      value.after[3].result.count--;
    },
  ],
  [
    "foreign record field",
    (value: ReturnType<typeof evidence>) => {
      value.after[0].result.foreign = true;
    },
  ],
  [
    "source",
    (value: ReturnType<typeof evidence>) => {
      value.identity.source = "0".repeat(40);
    },
  ],
  [
    "provider",
    (value: ReturnType<typeof evidence>) => {
      value.identity.provider.sha256 = "0".repeat(64);
    },
  ],
  [
    "source CLI",
    (value: ReturnType<typeof evidence>) => {
      value.identity.binaries[1].sha256 = "0".repeat(64);
    },
  ],
  [
    "fixed input",
    (value: ReturnType<typeof evidence>) => {
      value.identity.sourceFiles[
        "tests/_fixtures/differential/lsp-history/member-completion-without-vue-extras-3936/case.json"
      ] = "0".repeat(64);
    },
  ],
  [
    "owned catalog",
    (value: ReturnType<typeof evidence>) => {
      value.catalog.names[0] = "__vizeForeignGlobal";
    },
  ],
  [
    "raw label",
    (value: ReturnType<typeof evidence>) => {
      const messages = decodeFrames(value.afterWire).messages;
      const response = messages.find((message) => message.id === 8 && !message.method)!;
      (response.result as { label: string }[])[0].label = "__vizeForeignGlobal";
      value.afterWire = Buffer.concat(messages.map(frameMessage));
    },
  ],
] as const) {
  test(`3936 rejects changed ${name}`, () => {
    const value = evidence();
    mutate(value);
    assert.throws(() => verify(value));
  });
}

test("original corpus mutation and all unrelated historical responses receive no relaxation", () => {
  assert.throws(() =>
    withCompletionOriginSuccessor(root, id, Buffer.concat([original, Buffer.from(" ")]), previous),
  );
  const unrelated = { preserve: { data: { arbitrary: true }, count: 1088 } };
  assert.equal(
    withCompletionOriginSuccessor(root, "lsp/other-history", Buffer.alloc(0), unrelated),
    unrelated,
  );
});
