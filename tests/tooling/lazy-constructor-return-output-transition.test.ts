import assert from "node:assert/strict";
import { recordedSource } from "../../tools/support/compat/content-mapper/reviewed-source.ts";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import {
  addLazyConstructorReturn,
  beforeLazyConstructorReturn,
  lazyConstructorEdits,
} from "../_helpers/lazy-constructor-return-output-transition.ts";
import { beforeLazyPublicReturn } from "../../tools/support/compat/content-mapper/component-constructor-export-transition.ts";
import { readBeforeComponentDisplayNamesBytes } from "../../tools/support/compat/content-mapper/component-display-names-transition.ts";

const root = new URL("../../", import.meta.url);
const read = (path: string) => readFileSync(recordedSource(path));
const sha = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");

test("lazy return composes exactly with the full readonly public-prop producer", () => {
  const record = JSON.parse(
    read("tests/_fixtures/tooling/lazy-constructor-return-public-props.json").toString(),
  );
  const current = readBeforeComponentDisplayNamesBytes(record.source, root).toString();
  assert.equal(Buffer.byteLength(current), record.after.bytes);
  assert.equal(sha(current), record.after.sha256);
  const previous = beforeLazyPublicReturn(record.source, current);
  assert.equal(previous, read(record.frozen).toString());
  assert.equal(sha(previous), "12b632fb19ef40ef48780b47ebd2b302dcb1989feb5a523e9fb767c86720c9bb");
});

test("all complete captured modules preserve authored NoInfer and readonly props", () => {
  const directory = "tests/_fixtures/tooling/public-instance-props-projection/";
  const manifest = JSON.parse(read(directory + "manifest.json").toString());
  const archive = read(directory + manifest.archives.after.file);
  assert.equal(sha(archive), manifest.archives.after.sha256);
  assert.equal(archive.length, manifest.archives.after.bytes);
  const files = JSON.parse(gunzipSync(archive).toString()) as Record<string, string>;
  let changed = 0;
  const authored = "\ntype AuthoredNoInfer = NoInfer<{ value: number }> & Readonly<Props>;\n";
  for (const [path, source] of Object.entries(files)) {
    if (!path.endsWith(".ts")) continue;
    const current = addLazyConstructorReturn(source + authored);
    assert.equal(beforeLazyConstructorReturn(current), source + authored, path);
    const edits = lazyConstructorEdits(source, false);
    if (edits.length) {
      assert.equal(edits.length, 2);
      assert.equal(Buffer.byteLength(current) - Buffer.byteLength(source + authored), 9);
      changed++;
    }
  }
  assert.equal(changed, 77);
});

test("constructor mapping offsets use UTF-8 bytes across non-ASCII prefixes", () => {
  const source =
    "// 魚🐟\ntype $ComponentConstructor = new <$AuthoredProps = unknown, $JsxProps = unknown, $JsxSource = unknown>(props?: unknown, ...args: any[]) => $AuthoredProps extends unknown ? $ComponentInstance : NoInfer<$ComponentInstanceFor<unknown>>;\n";
  const at = Buffer.byteLength(source.slice(0, source.lastIndexOf("$ComponentInstanceFor")));
  const packet = source + `// @vize-map: ${at}:${at + 21} -> 0:21\n`;
  const current = addLazyConstructorReturn(packet);
  assert.match(current, new RegExp(`@vize-map: ${at + 8}:${at + 29} -> 0:21`, "u"));
  assert.equal(beforeLazyConstructorReturn(current), packet);
});

test("poisoned authored NoInfer bindings retain the globally qualified intrinsic", () => {
  const source =
    "type NoInfer<T> = never;\ntype $ComponentConstructor = new <$AuthoredProps = unknown, $JsxProps = unknown, $JsxSource = unknown>(props?: unknown, ...args: any[]) => $AuthoredProps extends unknown ? $ComponentInstance : globalThis.NoInfer<$ComponentInstanceFor<unknown>>;\n";
  const current = addLazyConstructorReturn(source);
  assert.match(current, /=> globalThis\.NoInfer</u);
  assert.equal(beforeLazyConstructorReturn(current), source);
});

test("authored aliases with the constructor spelling retain their complete types", () => {
  for (const source of [
    "type $ComponentConstructor = NoInfer<{ authored: true }>;\n",
    "type $ComponentConstructor = new () => NoInfer<{ authored: true }>;\n",
  ])
    assert.equal(beforeLazyConstructorReturn(source), source);
});
