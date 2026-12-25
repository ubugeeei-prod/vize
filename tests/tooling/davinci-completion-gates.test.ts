import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { rustProofReferences } from "../../.x/support/retired-tooling-languages.ts";
import {
  codenames,
  evaluate,
  gates,
  type Repo,
  scanCodenames,
  workspaceMembers,
} from "../../.x/commands/next/completion-gates.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const doc = fs.readFileSync(path.join(root, "docs/next/completion-gates.md"), "utf8");

const memory = (files: Record<string, string>): Repo => ({
  paths: Object.keys(files),
  read: (file) => files[file] ?? null,
});

void test("the document and the tool define the same gates in the same order", () => {
  const rows = [...doc.matchAll(/^\| `([a-z]+\.[a-z0-9-]+)` +\|.*\| (measured|issue) +\|/gm)];
  assert.deepEqual(
    rows.map((row) => row[1]),
    gates.map((gate) => gate.id),
  );
  for (const [, id, kind] of rows) {
    const gate = gates.find((entry) => entry.id === id);
    assert.equal(kind === "measured", gate?.measure !== undefined, id);
  }
});

void test("every gate names an issue and the tier order never goes back", () => {
  let tier = 0;
  for (const gate of gates) {
    assert.ok(gate.issues.length > 0, gate.id);
    assert.ok(gate.tier >= tier, gate.id);
    tier = gate.tier;
  }
});

void test("codename scan counts paths and lines but not aliases, history or the docs that may keep them", () => {
  // Spelled through the gate's own list so this file holds no banned literal.
  const pick = (prefix: string) => {
    const found = codenames.find((entry) => entry.startsWith(prefix));
    if (!found) throw new Error(prefix);
    return found;
  };
  const [l3, dump, stages, program] = [pick("imp"), pick("fol"), pick("spo"), pick("dav")];
  const title = (word: string) => word[0].toUpperCase() + word.slice(1);
  const report = scanCodenames(
    memory({
      "levels/vize_ir_l3/src/lib.rs": `//! L3 - reactivity IR (codename: ${title(l3)})\npub struct ${title(dump)};\n`,
      [`inspector/inspector/tests/${stages}_payload.rs`]: "fn main() {}\n",
      "levels/vize_ir_l2/src/lib.rs": `//! L2 - the ${title(program)} IR (codename: ${title(l3)})\n`,
      "cli/vize/src/profile.rs": `record("${program}.expr.parses");\n`,
      [`docs/next/plan/${dump}-format.md`]: `${title(dump)} and ${title(program)}\n`,
      "docs/content/guide.md": `${title(l3)} and ${title(program)}\n`,
      ".x/commands/next/completion-gates.ts": JSON.stringify(l3) + ",\n",
      "tests/_fixtures/run/cargo.jsonl": `{"${l3}": 1}\n`,
      "tests/_fixtures/differential/compiler/case/observed-base.json": `"${program}.x.y"\n`,
    }),
  );
  assert.equal(report.paths, 1);
  assert.equal(report.lines, 4);
  assert.deepEqual(report.byName, { [stages]: 1, [dump]: 1, [program]: 3 });
});

void test("measured gates fail on a legacy edge and pass once it is gone", () => {
  const cargo = (members: string[]) =>
    `[workspace]\nmembers = [\n${members.map((m) => `  "${m}",`).join("\n")}\n]\n`;
  const levels = (members: string[]) =>
    gates
      .find((gate) => gate.id === "levels.crates")
      ?.measure?.(memory({ "Cargo.toml": cargo(members) }));
  const home = (dir: string) =>
    [
      "vize_shared_lib",
      "vize_shared_lib_derive",
      "vize_ir_l1",
      "vize_ir_l1_to_l2",
      "vize_ir_l2",
      "vize_ir_l2_to_l3",
      "vize_ir_l3",
      "vize_compiler_emitter",
    ].map((name) => `${dir}/${name}`);
  assert.equal(levels(home("levels"))?.pass, true);
  const extra = levels([...home("levels"), "levels/vize_substrate", "semantic/semantic"]);
  assert.equal(extra?.pass, false);
  assert.match(extra?.detail ?? "", /extra \[vize_substrate\]/);

  const products = (entries: unknown[]) =>
    gates
      .find((gate) => gate.id === "products.dependencies")
      ?.measure?.(
        memory({
          "docs/next/plan/product-dependency-allowlists/vize_formatter.json": JSON.stringify({
            entries,
          }),
        }),
      );
  assert.equal(products([{ from: "vize_formatter", to: "vize_compiler_sfc" }])?.pass, false);
  assert.equal(products([])?.pass, true);
});

void test("the Rust-only gate matches Lean workflow tokens without substring false positives", () => {
  const formal = gates.find((gate) => gate.id === "formal.rust-only")?.measure;
  assert.ok(formal);
  assert.equal(
    formal(
      memory({
        ".github/workflows/cleanup-obsolete-merge-groups.yml": "",
        ".github/workflows/patina-boolean-public.yml": "",
        ".github/workflows/patina-native-boolean-protocol.yml": "",
        "tests/formal/ir-graph/Reach.lean": "",
      }),
    ).pass,
    true,
  );
  const lean = formal(
    memory({
      ".github/workflows/davinci-lean.yml": "",
      "tests/formal/reference/lakefile.lean": "",
      "tests/formal/reference/Reference.lean": "",
      "tests/formal/ir-graph/Unreviewed.lean": "",
    }),
  );
  assert.equal(lean.pass, false);
  assert.equal(lean.detail, "4 Lean files or workflows");
});

void test("issue gates are unknown offline and fail while an issue is open", () => {
  const states = new Map<number, "OPEN" | "CLOSED">(
    gates.flatMap((gate) => gate.issues).map((n) => [n, "CLOSED"]),
  );
  states.set(6858, "OPEN");
  const issueGates = gates.filter((gate) => gate.measure === undefined);
  const tsrx = (results: ReturnType<typeof evaluate>) =>
    results.find((result) => result.id === "inputs.tsrx");
  assert.equal(tsrx(evaluate(memory({}), null, issueGates))?.status, "unknown");
  const online = evaluate(memory({}), states, issueGates);
  assert.equal(online.filter((result) => result.status === "pass").length, issueGates.length - 1);
  assert.equal(tsrx(online)?.status, "fail");
  assert.deepEqual(tsrx(online)?.openIssues, [6858]);
});

void test("workspace members are read from the real Cargo.toml", () => {
  const members = workspaceMembers(fs.readFileSync(path.join(root, "Cargo.toml"), "utf8"));
  assert.ok(members.includes("shared/shared_lib"));
});

void test("every supplemental theorem requires its own Rust implementation and Kani harness", () => {
  const formal = gates.find((gate) => gate.id === "formal.rust-only")?.measure;
  assert.ok(formal);
  for (const { theorem, kernel, harness } of rustProofReferences) {
    assert.equal(formal(memory({ [theorem]: "", [kernel]: "", [harness]: "" })).pass, true);
    assert.equal(formal(memory({ [theorem]: "", [kernel]: "" })).pass, false);
    assert.equal(formal(memory({ [theorem]: "", [harness]: "" })).pass, false);
    assert.equal(
      formal(memory({ [kernel]: "", [harness]: "", "tests/formal/Other.lean": "" })).pass,
      false,
    );
    for (const other of rustProofReferences) {
      if (other.theorem === theorem) continue;
      assert.equal(
        formal(memory({ [theorem]: "", [kernel]: "", [other.harness]: "" })).pass,
        false,
      );
      assert.equal(
        formal(memory({ [theorem]: "", [other.kernel]: "", [harness]: "" })).pass,
        false,
      );
    }
  }
});
