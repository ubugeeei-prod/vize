/** Explicit qualification entry: requires fresh real Rust public-module capture. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

interface Capture {
  id: string;
  source: string;
  template: string;
  target: "ssr" | "vapor";
  code: string;
  map: null;
  setupCounter: boolean;
  exportName: string;
}
interface Fixture {
  id: string;
  source: string;
  template: string;
  targets: string[];
  setupCounter?: boolean;
  exportName?: string;
  script?: string;
  inheritAttrs?: boolean;
}
const capturePath = process.env.VIZE_TSRX_TARGET_CAPTURE;
const evidence = process.env.VIZE_TSRX_TARGET_EVIDENCE;
assert(capturePath && evidence, "explicit fresh native capture and retained evidence directory");
const readJson = (path: string): any =>
  JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(path)));
mkdirSync(evidence);
const raw = readFileSync(capturePath);
writeFileSync(join(evidence, "native-capture.raw.json"), raw);
const packet = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
const fixtures = JSON.parse(
  readFileSync(
    new URL("../../davinci/vize_l4/tests/fixtures/tsrx-targets.json", import.meta.url),
    "utf8",
  ),
);
assert.equal(packet.schema, "vize.tsrx.original-target-capture");
assert.equal(packet.version, 1);
assert.equal(fixtures.schema, "vize.tsrx.original-target-cases");
assert.equal(fixtures.version, 1);
assert.equal(fixtures.rows.length, 9);
const expected = (fixtures.rows as Fixture[]).flatMap((row) =>
  row.targets.map((target) => ({ ...row, target })),
);
const rows: Capture[] = packet.rows;
assert.equal(rows.length, 17);
for (const [index, row] of rows.entries()) {
  const original = expected[index];
  assert(original);
  assert.equal(row.id, original.id);
  assert.equal(row.source, original.source);
  assert.equal(row.template, original.template);
  assert.equal(row.target, original.target);
  assert.equal(row.setupCounter, original.setupCounter === true);
  assert.equal(row.exportName, original.exportName ?? "App");
  assert.equal(row.map, null);
  assert.equal(typeof row.code, "string");
  assert(row.code.length > 0);
}
const ssr = await import(new URL("./support/native-sfc-ssr-reference.ts", import.meta.url).href);
const vapor = await import(new URL("./support/native-vapor-sfc-oracle.mjs", import.meta.url).href);
ssr.checkVersions();
assert.equal(vapor.compilerVersion, "3.6.0-rc.9");
const contexts = [
  {},
  { id: "caller", class: "outer", title: '"<&>', "data-owner": "caller", unused: "caller" },
  { id: null, class: "雪😀", title: "second", "data-owner": "second" },
];
const inputs: Record<string, unknown>[] = [];
for (const row of rows) {
  const fixture = (fixtures.rows as Fixture[]).find((fixture) => fixture.id === row.id);
  assert(fixture);
  const source =
    (fixture.script ? `<script setup>${fixture.script}</script>` : "") +
    `<template>${row.template}</template>`;
  if (row.target === "ssr") {
    const official = await ssr.stockSfc(source, `/native-ssr/tsrx-${row.id}.vue`);
    inputs.push({ row, official: { code: official.code, helper: official.helper }, contexts });
  } else {
    const official: { code: string; helper: string; html: string }[] = [];
    for (const props of contexts) {
      const result = await vapor.compileVaporSfcReference(
        source,
        `/native-vapor/tsrx-${row.id}.vue`,
        { props, inheritAttrs: fixture.inheritAttrs ?? true },
      );
      official.push({ code: result.code, helper: result.helperCode, html: result.serverHtml });
    }
    assert(
      official.every(
        (output) => output.code === official[0]?.code && output.helper === official[0]?.helper,
      ),
    );
    inputs.push({ row, official, contexts });
  }
}
const input = join(evidence, "runtime-input.json");
writeFileSync(
  input,
  JSON.stringify({ schema: "vize.tsrx.target-runtime-input", inputs }, null, 2) + "\n",
);
const statuses = [];
for (const target of ["ssr", "vapor"]) {
  const output = join(evidence, `${target}-observations.json`);
  const result = spawnSync(
    process.execPath,
    [new URL("./support/tsrx-targets-runtime.ts", import.meta.url).pathname, target, input, output],
    {
      encoding: "buffer",
      timeout: 60_000,
      maxBuffer: 32 * 1024 * 1024,
    },
  );
  writeFileSync(join(evidence, `${target}.stdout`), result.stdout ?? Buffer.alloc(0));
  writeFileSync(join(evidence, `${target}.stderr`), result.stderr ?? Buffer.alloc(0));
  const status = {
    target,
    status: result.status,
    signal: result.signal,
    error: result.error?.message ?? null,
  };
  statuses.push(status);
  writeFileSync(join(evidence, "statuses.json"), JSON.stringify(statuses, null, 2) + "\n");
  const stderr = new TextDecoder("utf-8", { fatal: true }).decode(result.stderr ?? Buffer.alloc(0));
  new TextDecoder("utf-8", { fatal: true }).decode(result.stdout ?? Buffer.alloc(0));
  assert.equal(result.error, undefined, stderr);
  assert.equal(result.signal, null, stderr);
  assert.equal(result.status, 0, stderr);
  const observed = readJson(output);
  assert.equal(observed.target, target);
  assert.equal(observed.completed, target === "ssr" ? 9 : 8);
  assert.equal(observed.nativeModules, target === "ssr" ? 9 : 8);
  assert.equal(observed.contexts, 3);
  assert.equal(observed.skipped, 0);
  const original = inputs.find(
    (entry) =>
      (entry.row as Capture).target === target && (entry.row as Capture).id === "static-class",
  );
  assert(original);
  const row = original.row as Capture;
  const changed = row.code.replace("ready", "changed-by-negative-control");
  assert.notEqual(changed, row.code);
  const mutationInput = join(evidence, `${target}-mutation-input.json`);
  const mutationOutput = join(evidence, `${target}-mutation-observations.json`);
  writeFileSync(
    mutationInput,
    JSON.stringify(
      {
        schema: "vize.tsrx.target-runtime-input",
        inputs: [{ ...original, row: { ...row, code: changed } }],
      },
      null,
      2,
    ) + "\n",
  );
  const refused = spawnSync(
    process.execPath,
    [
      new URL("./support/tsrx-targets-runtime.ts", import.meta.url).pathname,
      target,
      mutationInput,
      mutationOutput,
    ],
    {
      encoding: "buffer",
      timeout: 60_000,
      maxBuffer: 32 * 1024 * 1024,
    },
  );
  writeFileSync(join(evidence, `${target}-mutation.stdout`), refused.stdout ?? Buffer.alloc(0));
  writeFileSync(join(evidence, `${target}-mutation.stderr`), refused.stderr ?? Buffer.alloc(0));
  writeFileSync(
    join(evidence, `${target}-mutation-status.json`),
    JSON.stringify(
      {
        status: refused.status,
        signal: refused.signal,
        error: refused.error?.message ?? null,
        expectedFailure: true,
      },
      null,
      2,
    ) + "\n",
  );
  new TextDecoder("utf-8", { fatal: true }).decode(refused.stdout ?? Buffer.alloc(0));
  new TextDecoder("utf-8", { fatal: true }).decode(refused.stderr ?? Buffer.alloc(0));
  const mutant = readJson(mutationOutput);
  assert.equal(refused.error, undefined);
  assert.equal(refused.signal, null);
  assert.notEqual(refused.status, 0);
  assert.equal(mutant.failure?.name, "AssertionError");
  assert.equal(mutant.nativeModules, 1);
  assert.equal(mutant.completed, 0);
  assert.equal(mutant.rows[0]?.id, "static-class");
  assert.equal(
    mutant.rows[0]?.contexts.length,
    1,
    "refuse an actual runtime mismatch, never startup failure",
  );
}
console.log(
  JSON.stringify({
    nativeModules: 17,
    ssrModules: 9,
    vaporModules: 8,
    contexts: 3,
    skipped: 0,
    sourceCaptureSha256: createHash("sha256").update(raw).digest("hex"),
  }),
);
