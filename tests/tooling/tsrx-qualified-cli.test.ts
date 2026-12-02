/** Untimed parity of the normal shipping CLI's newly admitted @empty output. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { mountRow } from "./jsx-vapor-oracle/tsrx-mount.ts";
import { repoRoot } from "./tsrx-oracle/reference.ts";

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const array = (value: unknown): value is unknown[] => Array.isArray(value);
const json = (text: string): unknown => JSON.parse(text);
const source = "tests/_fixtures/tsrx/mount/empty-fragments.tsrx";
const binary = process.env.TSRX_CLI_BINARY,
  out = process.env.TSRX_CLI_QUALIFICATION_OUT;
assert.ok(binary && out);
mkdirSync(out, { recursive: true });
const built = spawnSync(
  binary,
  [
    "build",
    join(repoRoot, source),
    "--format",
    "json",
    "--output",
    join(out, "compiled"),
    "--threads",
    "1",
    "--no-config",
  ],
  { cwd: repoRoot, encoding: "utf8" },
);
writeFileSync(join(out, "build.stdout"), built.stdout ?? "");
writeFileSync(join(out, "build.stderr"), built.stderr ?? "");
assert.equal(built.error, undefined);
assert.equal(built.status, 0, built.stderr);
const packet = json(readFileSync(join(out, "compiled/empty-fragments.json"), "utf8"));
assert.ok(
  record(packet) &&
    typeof packet.code === "string" &&
    array(packet.errors) &&
    array(packet.warnings),
);
assert.equal(packet.errors.length, 0);
assert.equal(packet.warnings.length, 0);
const code: string = packet.code;
const corpus = json(readFileSync(join(repoRoot, "tests/_fixtures/tsrx/mount/mount.json"), "utf8"));
assert.ok(record(corpus) && array(corpus.rows));
const selected = corpus.rows.filter((value) => record(value) && value.file === source);
assert.equal(selected.length, 4);
let phaseCount = 0;
for (const value of selected) {
  assert.ok(
    record(value) &&
      typeof value.id === "string" &&
      typeof value.component === "string" &&
      record(value.props) &&
      array(value.steps),
  );
  assert.equal(value.expected, undefined, "new rows must have exact parity");
  const steps = value.steps.map((step) => {
    assert.ok(record(step) && record(step.props));
    return { props: step.props };
  });
  const row = { id: value.id, file: source, component: value.component, props: value.props, steps };
  phaseCount += steps.length + 2;
  test(`normal CLI mounted parity: ${row.id}`, async () => {
    const observed: unknown = await mountRow(row, code);
    assert.ok(record(observed) && array(observed.reference) && array(observed.vize));
    assert.equal(observed.reference.length, steps.length + 2);
    assert.deepEqual(observed.vize, observed.reference);
    writeFileSync(join(out, `${row.component}.json`), JSON.stringify(observed, null, 2) + "\n");
  });
}
assert.equal(phaseCount, 21);
