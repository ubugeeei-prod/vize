import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";

const [fixtureRoot, output] = process.argv.slice(2);
const root = fs.realpathSync(process.cwd());
const require = createRequire(import.meta.url);
const native = require("@vizejs/native");
const cli = path.join(root, "node_modules/vize/bin/vize");
assert(fs.realpathSync(cli).startsWith(path.join(root, "node_modules") + path.sep));
const rules = native.getPatinaRules().map((rule) => rule.name);
const rows = [];
let invocation = 0;
const digest = (text) => createHash("sha256").update(text).digest("hex");

function call(args) {
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd: root, env: process.env, encoding: "utf8", timeout: 30_000, maxBuffer: 16 * 1024 * 1024,
  });
  const id = String(++invocation).padStart(4, "0");
  fs.writeFileSync(path.join(output, `cli-${id}.stdout`), result.stdout ?? "");
  fs.writeFileSync(path.join(output, `cli-${id}.stderr`), result.stderr ?? "");
  fs.writeFileSync(path.join(output, `cli-${id}.json`), JSON.stringify({
    executable: process.execPath, argv: [cli, ...args], cwd: root,
    exitStatus: result.status, signal: result.signal, error: result.error?.message ?? null,
    stdoutSha256: digest(result.stdout ?? ""), stderrSha256: digest(result.stderr ?? ""),
  }, null, 2) + "\n");
  assert.equal(result.error, undefined);
  assert.equal(result.signal, null);
  assert([0, 1].includes(result.status), result.stderr);
  return result;
}

function packet(result) {
  const value = JSON.parse(result.stdout);
  assert(Array.isArray(value), "CLI JSON must retain the complete file packet");
  for (const file of value) {
    assert(Array.isArray(file.messages));
    assert.equal(file.errorCount, file.messages.filter((message) => message.severity === 2).length);
    assert.equal(file.warningCount, file.messages.filter((message) => message.severity === 1).length);
  }
  return value;
}

function config(enabled) {
  const settings = Object.fromEntries(rules.map((name) => [name, "off"]));
  for (const name of enabled) {
    assert(rules.includes(name));
    settings[name] = "warn";
  }
  const filename = path.join(root, `rules-${enabled.join("-").replaceAll("/", "_")}.json`);
  fs.writeFileSync(filename, JSON.stringify({ linter: { preset: "incremental", rules: settings } }));
  return ["--config", filename];
}

function check(id, filename, source, expected, settings, expectedDiagnostics, strictEmpty = false) {
  assert.match(id, /^[a-zA-Z0-9_-]+$/);
  assert.equal(path.basename(filename), filename);
  const directory = path.join(root, "cli-projects", id);
  fs.mkdirSync(directory, { recursive: true });
  const file = path.join(directory, filename);
  fs.writeFileSync(file, source);
  const args = ["lint", file, ...settings, "--format", "json", "--max-warnings", "0"];
  const before = call(args);
  const beforePacket = packet(before);
  const repeated = call(args);
  assert.equal(repeated.status, before.status);
  assert.equal(repeated.stdout, before.stdout, "--fix off changed the complete diagnostic packet");
  assert.equal(repeated.stderr, before.stderr);
  assert.equal(fs.readFileSync(file, "utf8"), source, "--fix off wrote source bytes");
  const messages = beforePacket.flatMap((entry) => entry.messages);
  if (expectedDiagnostics) {
    assert.equal(messages.length, expectedDiagnostics.diagnostics.length, id);
    assert(messages.every((message) => message.ruleId === expectedDiagnostics.rule), id);
    for (let index = 0; index < messages.length; index++) {
      const expectedMessage = expectedDiagnostics.diagnostics[index].message;
      if (expectedMessage) assert(messages[index].message.endsWith(expectedMessage), id);
    }
  }
  const fixed = call([...args, "--fix"]);
  const fixedPacket = packet(fixed);
  assert.equal(fs.readFileSync(file, "utf8"), expected, `${id}: complete fixed bytes`);
  const again = call([...args, "--fix"]);
  assert.equal(fs.readFileSync(file, "utf8"), expected, `${id}: fixed bytes must be idempotent`);
  assert.equal(again.status, fixed.status);
  assert.equal(again.stdout, fixed.stdout, `${id}: repeated fix diagnostic packet`);
  assert.equal(again.stderr, fixed.stderr);
  if (strictEmpty) assert.deepEqual(fixedPacket.flatMap((entry) => entry.messages), []);
  rows.push({ id, filename, sourceSha256: digest(source), fixedSha256: digest(expected),
    initialPacket: beforePacket, finalPacket: fixedPacket, originalDiagnostics: messages.length,
    fixed: source !== expected, unicodeCrlf: source.includes("\r\n") && /[^\x00-\x7f]/.test(source) });
}

for (const [rule, name] of [
  ["vue/no-boolean-attr-value", "issue-7905"],
  ["vue/v-slot-style", "issue-7905-slot-style"],
]) {
  const settings = config([rule]);
  const cases = JSON.parse(fs.readFileSync(path.join(fixtureRoot,
    `crates/vize_patina/tests/fixtures/${name}/cases.json`), "utf8"));
  assert(cases.length > 0);
  for (const fixture of cases) check(`${name}-${fixture.id}`, fixture.filename,
    fixture.source, fixture.fixed, settings, { rule, diagnostics: fixture.diagnostics });
}
const read = (file) => fs.readFileSync(path.join(fixtureRoot, file), "utf8");
const multipass = "tests/_fixtures/differential/linter/lint-fix-passes-7906/TitleBox";
check("overlapping-binding-multipass", "TitleBox.vue", read(`${multipass}.vue.txt`),
  read(`${multipass}.fixed.vue.txt`), ["--no-config", "--preset", "opinionated"], null, true);
const combined = "crates/vize_patina/tests/fixtures/issue-7905-template-style/Combined";
check("overlapping-component-unicode", "Combined.vue", read(`${combined}.vue.txt`),
  read(`${combined}.fixed.vue.txt`),
  config(["vue/html-self-closing", "vue/component-name-in-template-casing"]), null, true);
assert(rows.some((row) => row.unicodeCrlf && row.fixed));
assert.equal(rows.length, 52, "both complete fixed historical cohorts plus two multipass cases");
assert.equal(invocation, 208);
fs.writeFileSync(path.join(output, "cli-contract.json"), JSON.stringify({
  schema: "vize.davinci-public-contract.cli", version: 1, cases: rows.length,
  invocations: invocation, rows,
  limits: ["Controlled same-offset edit producers remain covered by the Rust oracle; public CLI rules are used here."],
}, null, 2) + "\n");
