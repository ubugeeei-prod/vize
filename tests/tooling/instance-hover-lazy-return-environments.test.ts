import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import test from "node:test";

const root = new URL("../../", import.meta.url);
const fixture = new URL("tests/_fixtures/differential/lsp/instance-hover-lazy-return-14325/", root);
const read = (file: URL) => readFileSync(file, "utf8");
const real = JSON.parse(read(new URL("responses.expected.json", fixture)));
const fallback = JSON.parse(read(new URL("responses.fallback.expected.json", fixture)));

void test("real Vue retains both complete native hover packets and every source range", () => {
  const native = JSON.parse(
    read(new URL("crates/vize/tests/fixtures/instance_hover/hover.vize-lsp.json", root)),
  );
  assert.deepEqual(real, [
    { position: { line: 3, character: 6 }, result: native["template ref"] },
    { position: { line: 5, character: 14 }, result: native.InstanceType },
  ]);
});

void test("the dependency-free workspace has one exact runtime fallback spelling", () => {
  const expected = structuredClone(real);
  assert.equal(
    expected[0].result.contents.value,
    "```typescript\nconst child: Readonly<ShallowRef<$ComponentInstance | null>>\n```",
  );
  expected[0].result.contents.value =
    "```typescript\nconst child: ShallowRef<$ComponentInstance | null, $ComponentInstance | null>\n```";
  assert.deepEqual(fallback, expected);
  const source = read(new URL("crates/vize_canon/src/batch/runtime_deps/stubs.rs", root));
  assert.ok(
    source.includes(
      "export declare function useTemplateRef<T = unknown>(key: string): ShallowRef<T | null>;",
    ),
  );
  const data = JSON.parse(read(new URL("case.json", fixture)));
  assert.deepEqual(
    data.files.map(({ runtimePath }: { runtimePath: string }) => runtimePath),
    ["Parent.vue", "Child.vue"],
  );
  assert.deepEqual(data.expected, {
    source: "responses.fallback.expected.json",
    sha256: createHash("sha256")
      .update(readFileSync(new URL("responses.fallback.expected.json", fixture)))
      .digest("hex"),
  });
});
