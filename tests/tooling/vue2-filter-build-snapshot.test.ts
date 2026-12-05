import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { test } from "node:test";
import { parse, rewriteDefault, version } from "@vue/compiler-sfc";

interface Binding {
  path: string;
  bytes: number;
  sha256: string;
}

const root = new URL("../../", import.meta.url);
const manifest = JSON.parse(
  fs.readFileSync(
    new URL("tests/_fixtures/tooling/vue2-filter-build-snapshot-722f41d1/manifest.json", root),
    "utf8",
  ),
) as {
  schema: string;
  version: number;
  qualificationCredit: boolean;
  previous: Binding;
  current: Binding;
  inputs: Binding[];
  independentScriptRewrite: { provider: string; version: string; scope: string };
};

function read(binding: Binding): string {
  const bytes = fs.readFileSync(new URL(binding.path, root));
  assert.equal(bytes.length, binding.bytes, binding.path);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), binding.sha256, binding.path);
  return bytes.toString("utf8");
}

test("Vue2 filter build retains both complete packets and the authored script terminator", () => {
  assert.equal(manifest.schema, "vize.vue2-filter-build-snapshot-successor");
  assert.equal(manifest.version, 1);
  assert.equal(manifest.qualificationCredit, false);
  const previous = read(manifest.previous);
  const current = read(manifest.current);
  assert.deepEqual(
    manifest.inputs.map(({ path }) => path),
    [
      "tests/_fixtures/_projects/vue2-filter-build/src/LegacyFilters.vue",
      "tests/_fixtures/_projects/vue2-filter-build/vite.config.mjs",
    ],
  );
  const [source] = manifest.inputs.map(read);
  assert.ok(source);
  const { descriptor, errors } = parse(source);
  assert.deepEqual(errors, []);
  assert.ok(descriptor.script);
  assert.equal(manifest.independentScriptRewrite.provider, "@vue/compiler-sfc");
  assert.equal(version, manifest.independentScriptRewrite.version);
  assert.ok(descriptor.script.content.trimEnd().endsWith(";"));

  // The independent script rewriter preserves the authored semicolon. The
  // entire filter render module following it stays byte-identical.
  const rewritten = rewriteDefault(descriptor.script.content, "_sfc_main").trim();
  assert.ok(rewritten.endsWith(";"));
  const currentPrefix = `\n${rewritten}\n\n`;
  const previousPrefix = `\n${rewritten.slice(0, -1)}\n\n`;
  assert.ok(current.startsWith(currentPrefix));
  assert.ok(previous.startsWith(previousPrefix));
  assert.equal(current.length, previous.length + 1);
  assert.equal(current.slice(currentPrefix.length), previous.slice(previousPrefix.length));
});
