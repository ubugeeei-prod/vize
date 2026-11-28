/** Require real template/provider diagnostics from the strict physical-consumer project. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [consumer, evidence, cli] = process.argv.slice(2);
assert.ok(consumer && evidence && cli);
const outcomes: { name: string; status: number | null; signal: string | null }[] = [];

function check(name: string, valid: boolean) {
  const result = spawnSync(
    process.execPath,
    [cli!, "--noEmit", "-p", join(consumer!, "markdown-guide.tsconfig.json")],
    { cwd: consumer, encoding: "utf8", timeout: 120_000 },
  );
  writeFileSync(join(evidence!, `${name}.stdout.log`), result.stdout ?? "");
  writeFileSync(join(evidence!, `${name}.stderr.log`), result.stderr ?? "");
  outcomes.push({ name, status: result.status, signal: result.signal });
  if (result.error) throw result.error;
  assert.equal(result.signal, null);
  if (valid) assert.equal(result.status, 0, result.stdout + result.stderr);
  else {
    assert.notEqual(
      result.status,
      0,
      "The real public type boundary must reject the edited example",
    );
    assert.match(
      result.stdout + result.stderr,
      /TS2322/u,
      "Require the actual public prop/return type diagnostic",
    );
  }
}

const mutations = [
  { filename: "markdown-example.vue", before: 'heading-fg="cyan"', after: ':heading-fg="42"' },
  { filename: "note-provider.ts", before: 'fg: "yellow"', after: "fg: 42" },
];
try {
  check("types-original", true);
  for (const { filename, before, after } of mutations) {
    const target = join(consumer, filename);
    const original = readFileSync(target, "utf8");
    const changed = original.replace(before, after);
    assert.notEqual(changed, original);
    try {
      writeFileSync(target, changed);
      check(`types-refuse-${filename}`, false);
    } finally {
      writeFileSync(target, original);
    }
  }
  check("types-restored", true);
} finally {
  writeFileSync(
    join(evidence, "typecheck-outcomes.json"),
    `${JSON.stringify(outcomes, null, 2)}\n`,
  );
}
