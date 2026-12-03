import assert from "node:assert/strict";
import { constants, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { cargoArtifacts, executableArtifact, object, array, string, number, sha256, writeJson } from "./patina-profile-support.ts";
import type { JsonObject, JsonValue } from "./patina-profile-support.ts";
import { assertFreshTarget, retainedCommand } from "./patina-command.ts";
import type { CommandEvidence } from "./patina-command.ts";

const BASE = "609a688ae09c01a52a3c2ffa22c2acef742691d1";
const BASE_TREE = "f3acb5eab85933160eafb049f044261ac3e4e519";
const HEAD = "0ac919354085e686c71c6c08a63b145704e8ad24";
const HEAD_TREE = "00bfcef394ee2311ec503e40483968ca3f5c57d2";
const CLOSED_PARENT = "6d794f6c5f7e9810e0b967341c04a9e968db8dae";
const ORIGINAL_CONTRACT_IDENTITY = "2e4e47011e2b073743419403757b7691b6fbee584a1d14f7ba4206c991fa295e";
const RUSTC_COMMIT = "0ef1bc386059596dada8fb65b50425aab2ea637a";
const PRIVATE_OWNER_MESSAGE = "type `artifact::builder::semantic::ClosedTextOwner<'_, '_>` is private";
const ALLOWED = [
  "davinci/vize_l0/src/js_string.rs", "davinci/vize_l0/src/js_string/tests.rs",
  "davinci/vize_l1_to_l2/src/framework/vue/jsx.rs", "davinci/vize_l1_to_l2/src/framework/vue/jsx/quoted.rs",
  "davinci/vize_l1_to_l2/src/framework/vue/jsx/quoted/entities.rs", "davinci/vize_l1_to_l2/src/framework/vue/jsx/quoted/tests.rs",
  "davinci/vize_l1_to_l2/src/framework/vue/jsx/string_literal.rs", "davinci/vize_l1_to_l2/src/framework/vue/jsx/string_literal/tests.rs",
  "davinci/vize_l2/src/artifact.rs", "davinci/vize_l2/src/artifact/builder.rs",
  "davinci/vize_l2/src/artifact/builder/semantic.rs", "davinci/vize_l2/src/artifact/builder/semantic/tests.rs",
  "davinci/vize_l2/src/attribute_text.rs", "davinci/vize_l2/src/lib.rs", "docs/davinci/plan/storage-inventory.tsv",
];
interface UnitPlan { source: string; prefix: string; sourceSha256: string; tests: { name: string; attributes: string[]; ignored: boolean }[] }
interface SourceAnchor { context: string; token: string }
interface Negative { id: string; source: string; sourceLine: number; sourceSha256: string; snippet: string; snippetSha256: string; codes: string[]; message: string; operation: string; anchors: SourceAnchor[] }
interface Plan { units: UnitPlan[]; negative: Negative[]; positive: string; positiveSha256: string }
interface DiagnosticSpan {
  file: string; primary: boolean; byteStart: number; byteEnd: number;
  lineStart: number; lineEnd: number; columnStart: number; columnEnd: number;
  text: { text: string; highlightStart: number; highlightEnd: number }[];
  raw?: JsonObject;
}
interface Diagnostic { level: string; message: string; code: string | null; spans: DiagnosticSpan[] }
function parsePlan(raw: JsonValue): Plan {
  const p = object(raw); assert.equal(p.head, HEAD);
  const originalIdentity = { ...p, negative: array(p.negative).map((raw) => { const row = { ...object(raw) }; delete row.anchors; return row; }) };
  assert.equal(sha256(JSON.stringify(originalIdentity)), ORIGINAL_CONTRACT_IDENTITY, "original52 names/10 snippets/codes/positive contract changed");
  const units = array(p.units).map((raw) => { const r = object(raw); return {
    source: string(r.source), prefix: string(r.prefix), sourceSha256: string(r.sourceSha256),
    tests: array(r.tests).map((raw) => { const t = object(raw); assert(typeof t.ignored === "boolean"); return { name: string(t.name), attributes: array(t.attributes).map(string), ignored: t.ignored }; }),
  }; });
  const negative = array(p.negative).map((raw) => { const r = object(raw); return {
    id: string(r.id), source: string(r.source), sourceLine: number(r.sourceLine), sourceSha256: string(r.sourceSha256), snippet: string(r.snippet), snippetSha256: string(r.snippetSha256), codes: array(r.codes).map(string), message: string(r.message), operation: string(r.operation),
    anchors: array(r.anchors).map((raw) => { const a = object(raw); return { context: string(a.context), token: string(a.token) }; }),
  }; });
  const plan = { units, negative, positive: string(p.positive), positiveSha256: string(p.positiveSha256) };
  assert.equal(units.length, 8); assert.equal(units.flatMap((r) => r.tests).length, 52);
  assert.equal(units.find((r) => r.prefix === "artifact::builder::semantic::tests::")?.tests.length, 13);
  assert(units.every((r) => r.tests.every((t) => !t.ignored && t.attributes.length === 1 && t.attributes[0] === "#[test]")));
  assert.equal(new Set(units.flatMap((r) => r.tests.map((t) => t.name))).size, 52);
  assert.equal(negative.length, 10); assert.equal(new Set(negative.map((r) => r.id)).size, 10);
  assert.equal(sha256(plan.positive), plan.positiveSha256);
  return plan;
}
function diagnostics(stderr: string): Diagnostic[] {
  return stderr.split(/\r?\n/).filter(Boolean).map((line) => {
    const r = object(JSON.parse(line));
    const code = r.code === null ? null : string(object(r.code).code);
    return { level: string(r.level), message: string(r.message), code,
      spans: array(r.spans).map((raw) => diagnosticSpan(object(raw))),
    };
  });
}
function diagnosticSpan(s: JsonObject): DiagnosticSpan {
  assert(typeof s.is_primary === "boolean");
  return { file: string(s.file_name), primary: s.is_primary, byteStart: number(s.byte_start), byteEnd: number(s.byte_end),
    lineStart: number(s.line_start), lineEnd: number(s.line_end), columnStart: number(s.column_start), columnEnd: number(s.column_end),
    text: array(s.text).map((raw) => { const t = object(raw); return { text: string(t.text), highlightStart: number(t.highlight_start), highlightEnd: number(t.highlight_end) }; }), raw: s,
  };
}
function sourcePosition(bytes: Buffer, offset: number): { line: number; column: number } {
  assert(Number.isSafeInteger(offset) && offset >= 0 && offset <= bytes.length, "Rust byte coordinate is outside the generated source");
  const prefix = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, offset));
  const lines = prefix.split("\n"), last = lines.at(-1); assert(last !== undefined);
  return { line: lines.length, column: [...last].length + 1 };
}
function sourceAnchors(sourceText: string, definitions: SourceAnchor[]): { token: string; byteStart: number; byteEnd: number }[] {
  assert(definitions.length > 0, "the contract has no explicit forbidden-token anchor");
  return definitions.map((anchor) => {
    assert(anchor.context.length > 0 && anchor.token.length > 0);
    const contextAt = sourceText.indexOf(anchor.context); assert(contextAt >= 0);
    assert.equal(sourceText.indexOf(anchor.context, contextAt + 1), -1, "anchor context is ambiguous");
    const tokenAt = anchor.context.indexOf(anchor.token); assert(tokenAt >= 0);
    assert.equal(anchor.context.indexOf(anchor.token, tokenAt + 1), -1, "anchor token is ambiguous");
    const byteStart = Buffer.byteLength(sourceText.slice(0, contextAt + tokenAt));
    return { token: anchor.token, byteStart, byteEnd: byteStart + Buffer.byteLength(anchor.token) };
  });
}
function validateSpan(span: DiagnosticSpan, source: string, sourceText: string): void {
  assert.equal(resolve(span.file), resolve(source), "primary error is not in the exact generated contract");
  const bytes = Buffer.from(sourceText), start = sourcePosition(bytes, span.byteStart), end = sourcePosition(bytes, span.byteEnd);
  assert(span.byteEnd > span.byteStart, "empty primary span cannot prove a forbidden token");
  assert.equal(span.lineStart, start.line); assert.equal(span.columnStart, start.column);
  assert.equal(span.lineEnd, end.line); assert.equal(span.columnEnd, end.column);
  assert.equal(span.text.length, span.lineEnd - span.lineStart + 1, "Rust source-line inventory disagrees with its byte range");
  const lines = sourceText.split("\n");
  for (const [index, highlight] of span.text.entries()) {
    const line = lines[span.lineStart - 1 + index]; assert(line !== undefined);
    assert.equal(highlight.text, line, "Rust highlighted line is not the actual generated source");
    assert.equal(highlight.highlightStart, index === 0 ? span.columnStart : 1);
    assert.equal(highlight.highlightEnd, index === span.text.length - 1 ? span.columnEnd : [...line].length + 1);
  }
}
function validatePrivateOwnerMacro(row: Diagnostic, source: string, sourceText: string): void {
  assert.equal(row.message, PRIVATE_OWNER_MESSAGE);
  assert.equal(row.code, null); assert.equal(row.spans.length, 1);
  const span = row.spans[0]; assert(span?.raw);
  const coordinates = (value: DiagnosticSpan) => ({ file: value.file, primary: value.primary, byteStart: value.byteStart, byteEnd: value.byteEnd, lineStart: value.lineStart, lineEnd: value.lineEnd, columnStart: value.columnStart, columnEnd: value.columnEnd, text: value.text });
  const file = `/rustc/${RUSTC_COMMIT}/library/core/src/macros/mod.rs`;
  assert.deepEqual(coordinates(span), { file, primary: true, byteStart: 30200, byteEnd: 30247, lineStart: 886, lineEnd: 886, columnStart: 9, columnEnd: 56, text: [] });
  assert.equal(span.raw.label, "private type");
  const expansion = object(span.raw.expansion); assert.equal(expansion.macro_decl_name, "todo!");
  const call = diagnosticSpan(object(expansion.span));
  assert.equal(call.primary, false); assert.equal(call.raw?.expansion, null); assert.equal(call.raw?.label, null);
  validateSpan(call, source, sourceText);
  const anchor = sourceAnchors(sourceText, [{ context: "ClosedTextHeader { actual: todo!() }", token: "todo!()" }])[0]; assert(anchor);
  assert.equal(call.byteStart, anchor.byteStart); assert.equal(call.byteEnd, anchor.byteEnd);
  const definition = diagnosticSpan(object(expansion.def_site_span));
  assert.deepEqual(coordinates(definition), { file, primary: false, byteStart: 30160, byteEnd: 30177, lineStart: 884, lineEnd: 884, columnStart: 1, columnEnd: 18, text: [] });
  assert.equal(definition.raw?.expansion, null); assert.equal(definition.raw?.label, null);
}
export function validateNegative(rows: Diagnostic[], source: string, sourceText: string, intention: Pick<Negative, "codes" | "message" | "anchors"> & { id?: string }): void {
  const errors = rows.filter((r) => r.level === "error" && r.code !== null);
  assert(errors.length > 0, "no coded Rust error");
  const uncoded = rows.filter((r) => r.level === "error" && r.code === null);
  const closedHeader = intention.id === "closed-header-cannot-be-forged";
  const privacy = closedHeader ? uncoded.filter((r) => r.message === PRIVATE_OWNER_MESSAGE) : [];
  if (closedHeader) {
    assert.equal(errors.length, 1, "the closed-header contract requires one coded field-privacy error");
    assert.equal(errors[0]?.message, "field `actual` of struct `ClosedTextHeader` is private");
    assert.equal(privacy.length, 1, "the additional private-owner macro diagnostic is mandatory");
    assert.equal(uncoded.length, 2, "require only private-owner and terminal diagnostics");
    const privateOwner = privacy[0]; assert(privateOwner); validatePrivateOwnerMacro(privateOwner, source, sourceText);
  } else assert(uncoded.length <= 1, "unexpected uncoded Rust errors");
  for (const row of uncoded.filter((r) => !privacy.includes(r))) {
    const summary = /^aborting due to ([1-9][0-9]*) previous errors?(?:; [1-9][0-9]* warnings? emitted)?$/.exec(row.message);
    assert(summary && row.spans.length === 0, "unrelated uncoded Rust error");
    assert.equal(Number(summary[1]), errors.length + privacy.length, "terminal error count disagrees with required diagnostics");
  }
  assert.deepEqual([...new Set(errors.map((r) => r.code))].sort(), [...intention.codes].sort(), "unrelated or missing Rust error code");
  const anchors = sourceAnchors(sourceText, intention.anchors);
  for (const error of errors) {
    assert(error.message.includes(intention.message), "wrong Rust diagnostic meaning");
    const primary = error.spans.filter((s) => s.primary); assert(primary.length > 0);
    for (const span of primary) {
      validateSpan(span, source, sourceText);
      assert(anchors.some((a) => span.byteStart <= a.byteStart && span.byteEnd >= a.byteEnd), "primary range highlights a different token on the forbidden-operation line");
    }
    for (const anchor of anchors) assert(primary.some((span) => span.byteStart <= anchor.byteStart && span.byteEnd >= anchor.byteEnd), "the actual forbidden token is outside every primary diagnostic range");
  }
}
function protocolControls(): void {
  const source = "/tmp/exact-contract.rs", sourceText = "fn main() { let parts = complete.into_parts(); }\n";
  const intention = { codes: ["E0505"], message: "cannot move out", anchors: [{ context: "let parts = complete.into_parts();", token: "complete" }] };
  const tokenStart = sourceText.indexOf("complete"), tokenEnd = tokenStart + "complete".length;
  const span: DiagnosticSpan = { file: source, primary: true, byteStart: tokenStart, byteEnd: tokenEnd, lineStart: 1, lineEnd: 1, columnStart: tokenStart + 1, columnEnd: tokenEnd + 1,
    text: [{ text: sourceText.trimEnd(), highlightStart: tokenStart + 1, highlightEnd: tokenEnd + 1 }] };
  const first: Diagnostic = { level: "error", code: "E0505", message: "cannot move out of complete because it is borrowed", spans: [span] };
  const valid = [first];
  validateNegative(valid, source, sourceText, intention);
  validateNegative([...valid, { level: "error", code: null, message: "aborting due to 1 previous error; 2 warnings emitted", spans: [] }], source, sourceText, intention);
  const reject = (rows: Diagnostic[]): void => { assert.throws(() => validateNegative(rows, source, sourceText, intention)); };
  reject([]); reject([{ ...first, code: "E0432" }]); reject([{ ...first, message: "other failure" }]);
  reject([{ ...first, spans: [{ ...span, file: "/tmp/foreign.rs" }] }]);
  reject([...valid, { ...first, code: "E0432" }]);
  reject([...valid, { level: "error", code: null, message: "unrelated uncoded error", spans: [] }]);
  reject([...valid, { level: "error", code: null, message: "aborting due to 2 previous errors", spans: [] }]);
  const wrongStart = sourceText.indexOf("parts"), wrongEnd = wrongStart + "parts".length;
  // Same code, message, file and exact full source line, but the highlighted
  // token is 'parts'. The old whole-line containment check accepted this.
  reject([{ ...first, spans: [{ ...span, byteStart: wrongStart, byteEnd: wrongEnd, columnStart: wrongStart + 1, columnEnd: wrongEnd + 1,
    text: [{ text: sourceText.trimEnd(), highlightStart: wrongStart + 1, highlightEnd: wrongEnd + 1 }] }] }]);
  reject([{ ...first, spans: [{ ...span, text: [{ text: sourceText.trimEnd(), highlightStart: wrongStart + 1, highlightEnd: wrongEnd + 1 }] }] }]);
  reject([{ ...first, spans: [{ ...span, byteStart: tokenStart + 1 }] }]);
  reject([{ ...first, spans: [{ ...span, text: [{ text: "unrelated line", highlightStart: tokenStart + 1, highlightEnd: tokenEnd + 1 }] }] }]);
  privateHeaderControls();
}
function privateHeaderControls(): void {
  const raw = readFileSync(new URL("./fixtures/l2-closed-header-private-0ac-rust-1.100.jsonl", import.meta.url), "utf8");
  assert.equal(sha256(raw), "eae834a0fbea3cec8fa30387784028f03f1e0e400cd45d232f5b9108e8f2854d");
  const plan = parsePlan(JSON.parse(readFileSync(new URL("./l2-text-custody-contracts.json", import.meta.url), "utf8")));
  const intention = plan.negative.find((row) => row.id === "closed-header-cannot-be-forged"); assert(intention);
  const source = "/home/runner/work/vize/vize/l2-text-custody/compiler-contracts/closed-header-cannot-be-forged.rs";
  const sourceText = `fn main() {\n${intention.snippet}}\n`;
  validateNegative(diagnostics(raw), source, sourceText, intention);
  const original = raw.split(/\r?\n/u).filter(Boolean).map((line) => object(JSON.parse(line)));
  const coded = (rows: JsonObject[]): JsonObject => { const row = rows.find((r) => r.level === "error" && r.code !== null && object(r.code).code === "E0451"); assert(row); return row; };
  const privateOwner = (rows: JsonObject[]): JsonObject => { const row = rows.find((r) => r.message === PRIVATE_OWNER_MESSAGE); assert(row); return row; };
  const primary = (row: JsonObject): JsonObject => { const span = array(row.spans).map(object).find((s) => s.is_primary === true); assert(span); return span; };
  const expansion = (rows: JsonObject[]): JsonObject => object(primary(privateOwner(rows)).expansion);
  const changes: ((rows: JsonObject[]) => void)[] = [
    (rows) => { rows.splice(rows.indexOf(privateOwner(rows)), 1); },
    (rows) => { rows.splice(rows.indexOf(coded(rows)), 1); },
    (rows) => { rows.push({ level: "error", code: null, message: "unrelated extra error", spans: [] }); },
    (rows) => { object(coded(rows).code).code = "E0463"; },
    (rows) => { const wrong = structuredClone(object(expansion(rows).span)); wrong.is_primary = true; coded(rows).spans = [wrong]; },
    (rows) => { expansion(rows).macro_decl_name = "unreachable!"; },
    (rows) => { primary(privateOwner(rows)).file_name = string(primary(privateOwner(rows)).file_name).replace(RUSTC_COMMIT, "0".repeat(40)); },
    (rows) => { object(expansion(rows).def_site_span).byte_start = 30161; },
    (rows) => { object(expansion(rows).span).file_name = "/tmp/foreign.rs"; },
    (rows) => { const wrong = structuredClone(primary(coded(rows))); wrong.is_primary = false; expansion(rows).span = wrong; },
    (rows) => { privateOwner(rows).message = "type `ForeignOwner` is private"; },
    (rows) => { const summary = rows.find((r) => r.level === "error" && r.code === null && typeof r.message === "string" && r.message.startsWith("aborting")); assert(summary); summary.message = "aborting due to 1 previous error; 2 warnings emitted"; },
    (rows) => { rows.push(structuredClone(coded(rows))); },
    (rows) => { const index = rows.findIndex((r) => r.level === "error" && r.code === null && typeof r.message === "string" && r.message.startsWith("aborting")); assert(index >= 0); rows.splice(index, 1); },
  ];
  for (const change of changes) {
    const rows = structuredClone(original); change(rows);
    assert.throws(() => validateNegative(diagnostics(rows.map((row) => JSON.stringify(row)).join("\n")), source, sourceText, intention));
  }
  console.log(`closed-header privacy:1positive/${changes.length}negative controls passed`);
}
async function main(): Promise<void> {
  if (process.argv.includes("--protocol-controls")) { protocolControls(); console.log("diagnostic validator:2positive/11negative controls passed"); return; }
  const root = resolve(required("GITHUB_WORKSPACE")), source = join(root, "head"), out = join(root, "l2-text-custody");
  const jobStartedSeconds = Number(required("VIZE_QUALIFICATION_STARTED_SECONDS"));
  assert(Number.isSafeInteger(jobStartedSeconds) && jobStartedSeconds > 0);
  const workDeadlineAtMs = jobStartedSeconds * 1000 + 31 * 60 * 1000;
  mkdirSync(out, { recursive: true });
  const phase = process.argv.includes("--preflight-only") ? "preflight" : "correctness";
  const failures: { phase: string; message: string; stack: string | null }[] = [];
  const receipt: Record<string, unknown> = { scope: "NONMERGE closed semantic text API correctness only; no source/native/completeness migration or performance credit", driver: required("GITHUB_SHA"), source: HEAD, base: BASE, phase, outcome: "running", commands: [] as CommandEvidence[], failures,
    budget: { jobStartedSeconds, workDeadlineAtMs, workMinutes: 31, originalJobMinutes: 40, reservedCleanupAndArtifactMinutes: 9 } };
  const save = (): void => writeJson(join(out, `${phase}-receipt.json`), receipt, true);
  const command = (label: string, argv: readonly string[], env = process.env): { status: number | null; stdout: string; stderr: string } => retainedCommand(out, `${phase}-${label}`, argv, { cwd: source, env, deadlineAtMs: workDeadlineAtMs }, (record) => { (receipt.commands as CommandEvidence[]).push(record); save(); });
  const checked = (label: string, argv: readonly string[], env = process.env): string => { const r = command(label, argv, env); assert.equal(r.status, 0, `${label}: ${r.stderr.slice(-7000)}`); return r.stdout; };
  const git = (label: string, args: string[], env = process.env): string => checked(label, ["git", ...args], env);
  const stage = (name: string, action: () => void): void => { try { action(); } catch (error: unknown) { failures.push({ phase: name, message: error instanceof Error ? error.message : String(error), stack: error instanceof Error ? error.stack ?? null : null }); save(); } };
  try {
    assert.equal(process.version, "v24.14.0");
    assert.equal(git("source-head", ["rev-parse", "HEAD"]).trim(), HEAD);
    assert.equal(git("source-tree", ["rev-parse", "HEAD^{tree}"]).trim(), HEAD_TREE);
    assert.equal(git("source-clean-before-preflight", ["status", "--porcelain=v1", "--untracked-files=all"]), "", "source worktree differs from the pinned tree");
    assert.equal(git("base-tree", ["rev-parse", `${BASE}^{tree}`]).trim(), BASE_TREE);
    git("closed-parent", ["merge-base", "--is-ancestor", CLOSED_PARENT, HEAD]);
    const changed = git("source-paths", ["diff", "--name-only", "-z", BASE, HEAD]).split("\0").filter(Boolean).sort();
    assert.deepEqual(changed, [...ALLOWED].sort());
    const sourceFiles = changed.map((path, i) => { const raw = git(`source-file-${i}`, ["show", `${HEAD}:${path}`]); assert.equal(sha256(readFileSync(join(source, path))), sha256(raw), `source file differs from its frozen blob: ${path}`); const retained = join(out, "source", path); mkdirSync(dirname(retained), { recursive: true }); writeFileSync(retained, raw); return { path, sha256: sha256(raw) }; });
    const entries = (revision: string, label: string): { path: string; blob: string }[] => git(label, ["ls-tree", "-r", "-z", revision]).split("\0").filter(Boolean).map((entry) => { const at = entry.indexOf("\t"); assert(at > 0); const blob = entry.slice(0, at).split(" ")[2]; assert(blob); return { path: entry.slice(at + 1), blob }; });
    const a = entries(BASE, "base-entries"), b = entries(HEAD, "head-entries");
    const isLock = (path: string): boolean => /^(Cargo\.lock|pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lockb?|npm-shrinkwrap\.json)$/.test(basename(path));
    const locks = b.filter((r) => isLock(r.path)), manifests = b.filter((r) => basename(r.path) === "Cargo.toml");
    assert.equal(locks.length, 48); assert.equal(manifests.length, 77);
    assert.deepEqual(locks, a.filter((r) => isLock(r.path))); assert.deepEqual(manifests, a.filter((r) => basename(r.path) === "Cargo.toml"));
    const patch = join(out, `${phase}-product.patch`); writeFileSync(patch, git("product-diff", ["diff", "--binary", "--no-renames", BASE, HEAD]));
    const inverseDir = mkdtempSync(join(out, `${phase}-inverse-`)), index = join(inverseDir, "index");
    const inverseEnv = { ...process.env, GIT_INDEX_FILE: index, GIT_CONFIG_COUNT: "3", GIT_CONFIG_KEY_0: "core.sparseCheckout", GIT_CONFIG_VALUE_0: "false", GIT_CONFIG_KEY_1: "index.sparse", GIT_CONFIG_VALUE_1: "false", GIT_CONFIG_KEY_2: "core.splitIndex", GIT_CONFIG_VALUE_2: "false" };
    git("inverse-read", ["read-tree", HEAD], inverseEnv); git("inverse-apply", ["apply", "--cached", "--reverse", patch], inverseEnv);
    const recovered = git("inverse-tree", ["write-tree"], inverseEnv).trim(); assert.equal(recovered, BASE_TREE);
    const planPath = join(root, "tools/benchmarks/scripts/l2-text-custody-contracts.json"); const plan = parsePlan(JSON.parse(readFileSync(planPath, "utf8")));
    for (const [i, unit] of plan.units.entries()) {
      const actual = git(`unit-source-${i}`, ["show", `${HEAD}:${unit.source}`]); assert.equal(sha256(actual), unit.sourceSha256);
      const names = rustTests(actual).map((r) => ({ ...r, name: unit.prefix + r.name })); assert.deepEqual(names, unit.tests);
    }
    for (const [i, negative] of plan.negative.entries()) {
      const actual = git(`negative-source-${i}`, ["show", `${HEAD}:${negative.source}`]); assert.equal(sha256(actual), negative.sourceSha256);
      const lines = actual.split("\n"); assert.match(lines[negative.sourceLine - 2] ?? "", /\/\/\/ ```compile_fail/);
      const snippet = lines.slice(negative.sourceLine - 1).slice(0, negative.snippet.trimEnd().split("\n").length).map((line) => line.replace(/^\s*\/\/\/ ?/, "")).join("\n") + "\n";
      assert.equal(snippet, negative.snippet); assert.equal(sha256(snippet), negative.snippetSha256); assert(snippet.includes(negative.operation));
      sourceAnchors(`fn main() {\n${snippet}}\n`, negative.anchors);
    }
    const semanticDocs = git("semantic-doc-count", ["show", `${HEAD}:davinci/vize_l2/src/artifact/builder/semantic.rs`]);
    const textDocs = git("text-doc-count", ["show", `${HEAD}:davinci/vize_l2/src/attribute_text.rs`]);
    assert.equal([...semanticDocs.matchAll(/```compile_fail/g)].length + [...textDocs.matchAll(/```compile_fail/g)].length, 10);
    receipt.sourceProof = { tree: HEAD_TREE, changed, sourceFiles, locks, manifests, inverse: { index, sha256: sha256(readFileSync(index)), recovered, patchSha256: sha256(readFileSync(patch)) } };
    receipt.contracts = { planSha256: sha256(readFileSync(planPath)), units: 52, newSemanticUnits: 13, existingPrimitiveUnits: 39, negative: plan.negative, positiveSha256: plan.positiveSha256 };
    const driverRepo = fileURLToPath(new URL("../../../", import.meta.url));
    assert.equal(git("driver-head", ["-C", driverRepo, "rev-parse", "HEAD"]).trim(), receipt.driver);
    receipt.driverFiles = ["tools/benchmarks/scripts/l2-text-custody.ts", "tools/benchmarks/scripts/l2-text-custody-contracts.json", "tools/benchmarks/scripts/l2-text-custody-tsconfig.json", "tools/benchmarks/scripts/fixtures/l2-closed-header-private-0ac-rust-1.100.jsonl", "tools/benchmarks/scripts/patina-command.ts", "tools/benchmarks/scripts/patina-command-worker.ts", "tools/benchmarks/scripts/patina-command-child.ts", "tools/benchmarks/scripts/patina-command.test.ts", "tools/benchmarks/scripts/patina-profile-support.ts", ".github/workflows/patina-entity-correctness.yml", ".github/actions/qualify-patina-observers/action.yml"].map((path, i) => {
      const actual = readFileSync(join(root, path));
      const frozen = git(`driver-file-${i}`, ["-C", driverRepo, "show", `${String(receipt.driver)}:${path}`]);
      assert.equal(sha256(actual), sha256(frozen), `uncommitted driver file: ${path}`);
      return { path, sha256: sha256(actual) };
    });
    protocolControls(); save();
    if (phase === "preflight") { receipt.outcome = "passed"; return; }
    const target = join(required("RUNNER_TEMP"), "l2-text-custody-target"); assertFreshTarget(target);
    assert.equal(git("source-clean-before-build", ["status", "--porcelain=v1", "--untracked-files=all"]), "");
    const env = { ...process.env, CARGO_TARGET_DIR: target, CARGO_INCREMENTAL: "0", CARGO_BUILD_JOBS: "2" };
    assert.deepEqual(Object.keys(env).filter((key) => /^CARGO_PROFILE_CI_OPT_/.test(key)), []);
    receipt.buildEnvironment = { target, fresh: true, jobs: 2, incremental: 0, featureRequest: [], rustflags: process.env.RUSTFLAGS ?? null, encodedRustflags: process.env.CARGO_ENCODED_RUSTFLAGS ?? null };
    receipt.rustc = checked("rustc-version", ["rustc", "-Vv"]); save();
    assert(String(receipt.rustc).split("\n").includes(`commit-hash: ${RUSTC_COMMIT}`), "compiler macro diagnostic definition requires the pinned Rust commit");
    const normal = checked("normal-build", ["cargo", "build", "--locked", "--profile", "ci-opt", "-p", "vize_l2", "--lib", "--message-format=json-render-diagnostics"], env);
    const messages = normal.split(/\r?\n/).filter(Boolean).map((line) => object(JSON.parse(line)));
    const libraries = ["vize_l0", "vize_l2"].map((name) => {
      const matching = messages.filter((r) => r.reason === "compiler-artifact" && object(r.target).name === name); assert.equal(matching.length, 1);
      const row = matching[0]; assert(row); const profile = object(row.profile);
      assert.equal(profile.test, false); assert.equal(profile.opt_level, "3"); assert.equal(profile.debug_assertions, false);
      assert.deepEqual(row.features, name === "vize_l0" ? ["default"] : []);
      const files = array(row.filenames).map(string).filter((p) => p.endsWith(".rlib")); assert.equal(files.length, 1); const path = files[0]; assert(path);
      const retained = join(out, basename(path)); copyFileSync(path, retained); return { name, path, retained, sha256: sha256(readFileSync(path)), features: row.features, profile };
    });
    const nativeSearch = [...new Set(messages.filter((r) => r.reason === "build-script-executed").flatMap((r) => array(r.linked_paths).map(string)))];
    // Cargo's build directory may keep each dependency in its own output
    // directory. Resolve only outputs reported by this exact normal build.
    const dependencyDirectory = join(out, "normal-dependencies"); mkdirSync(dependencyDirectory);
    const dependencyArtifacts = messages.filter((r) => r.reason === "compiler-artifact").map((row, artifactIndex) => {
      const files = array(row.filenames).map(string).filter((path) => /\.(?:rlib|rmeta|so)$/.test(path)).map((path, fileIndex) => {
        assert.equal(path, resolve(path));
        assert(path.startsWith(resolve(target) + "/"), "normal dependency escaped the fresh Cargo target");
        const retained = join(dependencyDirectory, `${artifactIndex}-${fileIndex}-${basename(path)}`);
        copyFileSync(path, retained, constants.COPYFILE_EXCL);
        const digest = sha256(readFileSync(path)); assert.equal(sha256(readFileSync(retained)), digest);
        return { path, retained, sha256: digest };
      });
      return { packageId: string(row.package_id), target: object(row.target), features: array(row.features).map(string), profile: object(row.profile), files };
    }).filter((row) => row.files.length > 0);
    const dependencySearch = [...new Set(dependencyArtifacts.flatMap((row) => row.files.map((file) => dirname(file.path))))].sort();
    assert(dependencySearch.length > 0, "normal build reported no library dependency directories");
    receipt.normalDependencies = { artifacts: dependencyArtifacts, search: dependencySearch }; save();
    const units = checked("unit-build", ["cargo", "test", "--locked", "--profile", "ci-opt", "-p", "vize_l2", "--lib", "--no-run", "--message-format=json-render-diagnostics"], env);
    const artifact = executableArtifact(cargoArtifacts(units), "vize_l2"); assert.deepEqual(artifact.features, []);
    assert.equal(git("source-clean-after-build", ["status", "--porcelain=v1", "--untracked-files=all"]), "");
    assert.equal(artifact.profile.test, true); assert.equal(artifact.profile.opt_level, "3"); assert.equal(artifact.profile.debug_assertions, false);
    const binary = join(out, "vize_l2-unit-controls"); copyFileSync(artifact.executable, binary);
    receipt.builds = { libraries, nativeSearch, artifact, unitBinary: binary, unitBinarySha256: sha256(readFileSync(binary)), directRustcLinker: "host default linker; Cargo uses its pinned config separately; no identical-linker or performance claim" }; save();
    const expected = plan.units.flatMap((r) => r.tests.map((t) => t.name)).sort();
    stage("artifact-unit-controls", () => {
      const list = checked("unit-list", [binary, "artifact::", "--list"], env).split(/\r?\n/).filter((l) => l.endsWith(": test")).map((l) => l.slice(0, -6)).sort(); assert.deepEqual(list, expected);
      const run = command("unit-execution", [binary, "artifact::", "--show-output", "--test-threads=1"], env);
      assert.equal(run.status, 0); assert.match(run.stdout, /test result: ok\. 52 passed; 0 failed; 0 ignored;/);
      const executed = [...run.stdout.matchAll(/^test ([^\n]+) \.\.\. ok$/gm)].map((m) => m[1]).sort(); assert.deepEqual(executed, expected); receipt.executedUnits = executed; save();
    });
    const controls = join(out, "compiler-contracts"); mkdirSync(controls);
    const rustcBase = ["--edition=2024", "-C", "opt-level=3", "-C", "debug-assertions=off", "--error-format=json", ...libraries.flatMap((r) => ["--extern", `${r.name}=${r.path}`]), ...dependencySearch.flatMap((path) => ["-L", `dependency=${path}`]), ...nativeSearch.flatMap((path) => ["-L", path])];
    for (const library of libraries) assert.equal(sha256(readFileSync(library.path)), library.sha256);
    for (const artifact of dependencyArtifacts) for (const file of artifact.files) {
      assert.equal(sha256(readFileSync(file.path)), file.sha256, "normal dependency changed during the test build");
      assert.equal(sha256(readFileSync(file.retained)), file.sha256, "retained normal dependency changed during the test build");
    }
    stage("positive-ownership-and-lifetime", () => {
      const path = join(controls, "positive.rs"), executable = join(controls, "positive"); writeFileSync(path, plan.positive);
      const build = command("positive-compile", ["rustc", ...rustcBase, "--crate-name", "text_custody_positive", path, "-o", executable], env); assert.equal(build.status, 0, build.stderr);
      const run = command("positive-execution", [executable], env); assert.equal(run.status, 0, run.stderr); receipt.positiveControl = { sha256: sha256(readFileSync(executable)), executed: true }; save();
    });
    const negatives: unknown[] = []; receipt.negativeResults = negatives;
    for (const negative of plan.negative) stage(negative.id, () => {
      const path = join(controls, `${negative.id}.rs`); writeFileSync(path, `fn main() {\n${negative.snippet}}\n`);
      const result = command(`negative-${negative.id}`, ["rustc", ...rustcBase, "--crate-name", negative.id.replaceAll("-", "_"), path, "-o", join(controls, negative.id)], env);
      assert.equal(result.status, 1, "negative contract must fail compilation with a retained Rust error");
      const rows = diagnostics(result.stderr); validateNegative(rows, path, readFileSync(path, "utf8"), negative); assert(!existsSync(join(controls, negative.id)), "negative contract produced an executable");
      negatives.push({ id: negative.id, source: path, sourceSha256: sha256(readFileSync(path)), expectedCodes: negative.codes, expectedAnchors: sourceAnchors(readFileSync(path, "utf8"), negative.anchors), diagnostics: rows }); save();
    });
    assert.equal(negatives.length, 10, "not every exact diagnostic contract passed");
    assert.equal(failures.length, 0, JSON.stringify(failures)); receipt.outcome = "passed";
  } catch (error: unknown) { failures.push({ phase: "driver", message: error instanceof Error ? error.message : String(error), stack: error instanceof Error ? error.stack ?? null : null }); receipt.outcome = "failed"; throw error; }
  finally { save(); }
}
function required(name: string): string { const value = process.env[name]; assert(value, `missing ${name}`); return value; }

interface SourceTest { name: string; attributes: string[]; ignored: boolean; source?: string }
function rustLex(source: string): { masked: string; literals: string[] } {
  const masked = source.split("");
  const literals: string[] = [];
  let index = 0;
  while (index < source.length) {
    let end: number | undefined;
    let literal = false;
    if (source.startsWith("//", index)) {
      const newline = source.indexOf("\n", index);
      end = newline < 0 ? source.length : newline;
    } else if (source.startsWith("/*", index)) {
      let depth = 1;
      let cursor = index + 2;
      while (cursor < source.length && depth > 0) {
        if (source.startsWith("/*", cursor)) { depth++; cursor += 2; }
        else if (source.startsWith("*/", cursor)) { depth--; cursor += 2; }
        else cursor++;
      }
      assert.equal(depth, 0, "unterminated Rust comment in source receipt");
      end = cursor;
    } else {
      const tail = source.slice(index);
      const raw = /^(?:br|r)(#*)"/.exec(tail);
      const character = /^(?:b)?'(?:\\(?:u\{[a-fA-F0-9]+\}|[^\n])|[^'\n\\])'/.exec(tail);
      if (raw) {
        const hashes = raw[1]; assert(hashes !== undefined);
        const closing = '"' + hashes;
        const close = source.indexOf(closing, index + raw[0].length);
        assert(close >= 0, "unterminated Rust raw string in source receipt");
        end = close + closing.length; literal = true;
      } else if (character) {
        end = index + character[0].length; literal = true;
      } else if (source[index] === '"') {
        let cursor = index + 1;
        let closed = false;
        while (cursor < source.length) {
          if (source[cursor] === "\\") { cursor += 2; continue; }
          if (source[cursor++] === '"') { closed = true; break; }
        }
        assert(closed, "unterminated Rust string in source receipt");
        end = cursor; literal = true;
      }
    }
    if (end === undefined) { index++; continue; }
    if (literal) literals.push(source.slice(index, end));
    for (let cursor = index; cursor < end; cursor++) if (masked[cursor] !== "\n") masked[cursor] = " ";
    index = end;
  }
  return { masked: masked.join(""), literals };
}

function rustTests(source: string, lexed = rustLex(source)): SourceTest[] {
  const found: SourceTest[] = [];
  for (const match of lexed.masked.matchAll(/\bfn\s+([A-Za-z_][A-Za-z_0-9]*)\s*\(/g)) {
    const name = match[1]; assert(name);
    let start = match.index;
    const attributes: string[] = [];
    for (;;) {
      let cursor = start;
      while (cursor > 0 && /\s/.test(lexed.masked[cursor - 1] ?? "")) cursor--;
      if (lexed.masked[cursor - 1] !== "]") break;
      const end = cursor;
      let depth = 1; cursor--;
      while (cursor > 0 && depth > 0) {
        cursor--;
        if (lexed.masked[cursor] === "]") depth++;
        if (lexed.masked[cursor] === "[") depth--;
      }
      if (depth !== 0 || lexed.masked[cursor - 1] !== "#") break;
      start = cursor - 1;
      attributes.unshift(source.slice(start, end));
    }
    if (!attributes.some((attribute) => /^#\[\s*test\s*\]$/.test(attribute))) continue;
    const open = lexed.masked.indexOf("{", match.index + match[0].length);
    assert(open >= 0);
    let depth = 1, cursor = open + 1;
    while (cursor < lexed.masked.length && depth > 0) {
      if (lexed.masked[cursor] === "{") depth++;
      if (lexed.masked[cursor] === "}") depth--;
      cursor++;
    }
    assert.equal(depth, 0, `unclosed Rust test ${name}`);
    found.push({ name, attributes, ignored: attributes.some((attribute) => /^#\[\s*ignore\b/.test(attribute)) });
  }
  return found;
}


if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
