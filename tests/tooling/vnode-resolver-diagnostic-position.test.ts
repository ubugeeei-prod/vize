import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { asArray, asRecord, asString, parseJson } from "../../tools/support/json-value.ts";
import { beforeVNodeResolverDiagnosticPosition } from "../../tools/support/compat/content-mapper/vnode-resolver-diagnostic-position-transition.ts";
import { beforeVNodeExplicitOwner } from "../../tools/support/compat/content-mapper/vnode-explicit-owner-transition.ts";

const prefix = "tests/_fixtures/tooling/vnode-resolver-diagnostic-position";
const read = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
const identity = (text: string) => ({
  bytes: Buffer.byteLength(text),
  sha256: createHash("sha256").update(text).digest("hex"),
});
const record = asRecord(parseJson(read(`${prefix}/source-transition.json`)));
const row = asRecord(asArray(record.files)[0]);
const file = asString(row.path);
const before = read(asString(row.beforeImage));

test("whole authored Vue oracle retains both invalid diagnostics and the intentional valid-policy difference", () => {
  const authorityPath = `${prefix}/oracle-authority.json`;
  const authorityText = read(authorityPath);
  assert.deepEqual(identity(authorityText), {
    bytes: asRecord(record.oracle).bytes,
    sha256: asRecord(record.oracle).sha256,
  });
  const authority = asRecord(parseJson(authorityText));
  assert.equal(authority.source, "e53b28006c54abd5698275ab8a0e2dd94a1e0a0a");
  assert.equal(authority.sourceSha256, identity(before).sha256);
  assert.deepEqual(authority.credit, { compiled: false, native: false, performance: false });
  const tools = asRecord(authority.tools);
  assert.deepEqual(
    { vue: tools.vue, vueTsc: tools.vueTsc, typescript: tools.typescript },
    { vue: "3.6.0-beta.10", vueTsc: "3.3.14", typescript: "6.0.3" },
  );
  for (const value of asArray(authority.files)) {
    const row = asRecord(value);
    assert.deepEqual(identity(read(asString(row.path))), {
      bytes: row.bytes,
      sha256: row.sha256,
    });
  }
  const libs = /const LIBS: &str = r#"([\s\S]*?)"#;/u.exec(before)?.[1];
  const apps = [...before.matchAll(/        r#"(<script[\s\S]*?)"#,\n/gu)].map((match) => match[1]);
  assert.equal(apps.length, 2);
  const main = read(file.replace("/metadata_owners.rs", ".rs"));
  const options = /const OPTIONS: &str = r#"([\s\S]*?)"#;/u.exec(main)?.[1];
  for (const [index, name] of ["valid", "invalid"].entries()) {
    assert.equal(read(`${prefix}/oracle/${name}/libs.ts.txt`), libs);
    assert.equal(read(`${prefix}/oracle/${name}/App.vue.txt`), apps[index]);
    assert.equal(read(`${prefix}/oracle/${name}/tsconfig.json.txt`), options);
    assert.equal(read(`${prefix}/oracle/${name}/stderr.txt`), "");
    assert.deepEqual(parseJson(read(`${prefix}/oracle/${name}/status.json`)), {
      status: 2,
      signal: null,
      error: null,
    });
  }
  const lines = (name: string) =>
    read(`${prefix}/oracle/${name}/stdout.txt`)
      .trimEnd()
      .split("\n")
      .map((line) => line.slice(line.indexOf("/src/App.vue(") + "/src/App.vue".length));
  assert.deepEqual(lines("invalid"), [
    "(5,19): error TS2322: Type 'number' is not assignable to type 'string'.",
    "(5,51): error TS2339: Property 'missing' does not exist on type 'string'.",
  ]);
  assert.deepEqual(lines("valid"), [
    "(5,70): error TS2353: Object literal may only specify known properties, and 'dataIndex' does not exist in type 'Props'.",
  ]);
  const observed = asRecord(authority.corsaObservation);
  assert.equal(observed.run, 47230300214);
  assert.equal(observed.originalStatus, 101);
  assert.equal(observed.runConclusion, "failure");
});

test("the single new expectation restores the exact old owner and rejects every other image", () => {
  const current = read(file);
  assert.deepEqual(identity(before), row.before);
  assert.deepEqual(identity(current), row.after);
  assert.equal(
    current,
    before.replace(
      "cstr!(\"5:26:error Type 'number' is not assignable to type 'string'.\")",
      "cstr!(\"5:19:error Type 'number' is not assignable to type 'string'.\")",
    ),
  );
  assert.equal(beforeVNodeResolverDiagnosticPosition(file, current), before);
  assert.equal(beforeVNodeResolverDiagnosticPosition(file, before), before);
  for (const unknown of [current + "\n", current + current, "!" + current.slice(1)])
    assert.equal(beforeVNodeResolverDiagnosticPosition(file, unknown), unknown);
  assert.equal(beforeVNodeResolverDiagnosticPosition(`foreign/${file}`, current), current);
  const oldPath = "tests/_fixtures/tooling/vnode-explicit-owner/source-transition.json";
  const oldText = read(oldPath);
  assert.equal(
    identity(oldText).sha256,
    "710cd50e7becdf438eaacbda76a0b7ab9b62433d7e99d160522a52d2df8c5d0a",
  );
  const old = asRecord(parseJson(oldText));
  assert.deepEqual(identity(before), asRecord(asArray(old.additions)[0]).after);
  assert.equal(beforeVNodeExplicitOwner(file, current), "", "unchanged old absence boundary");
});
