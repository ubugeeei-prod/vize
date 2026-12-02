/** Pure guards and harness accounting for the bounded L3 correctness plan. */
export type Lane = "baseline" | "candidate";
export type CommandKind = "test" | "doc" | "build" | "check" | "clippy";
export interface SourcePin { path: string; sha256: string; gitBlob: string }
export interface ExpectedPanic { name: string; expectedSubstring: string }
export interface PlanCommand {
  id: string; kind: CommandKind; argv: string[];
  minimumPassed?: number; exactPassed?: number; requiredTests: string[];
  requiredOwner?: string; requiredSource?: string;
  sourceFenceCount?: number; compileFailFenceCount?: number; positiveFenceCount?: number;
  corpus?: "l3" | "observed"; requiredEnv: Record<string, string>;
  expectedPanicTests: ExpectedPanic[];
}
export interface CasePlan {
  schema: string; refs: { repair: string; baseline: string; candidate: string };
  lanes: { baseline: { ref: string; commands: PlanCommand[] }; candidate: { ref: string; commands: PlanCommand[] } };
  corpus: { exactTrackedVueFiles: number; selectionNulSha256: string; trackedGitObjectVectorSha256: string };
  sourceFiles: SourcePin[];
}
export function invariant(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
function record(value: unknown, label: string): Record<string, unknown> {
  invariant(typeof value === "object" && value !== null && !Array.isArray(value), `${label}: expected object`);
  return Object.fromEntries(Object.entries(value));
}
function string(value: unknown, label: string): string {
  invariant(typeof value === "string" && value.length > 0, `${label}: expected nonempty string`);
  return value;
}
function strings(value: unknown, label: string): string[] {
  invariant(Array.isArray(value), `${label}: expected array`);
  const result: string[] = [];
  for (const item of value) result.push(string(item, label));
  return result;
}
function positive(value: unknown, label: string): number {
  invariant(typeof value === "number" && Number.isSafeInteger(value) && value > 0, `${label}: expected positive integer`);
  return value;
}
function nonnegative(value: unknown, label: string): number {
  invariant(typeof value === "number" && Number.isSafeInteger(value) && value >= 0, `${label}: expected nonnegative integer`);
  return value;
}
function hash(value: unknown, size: number, label: string): string {
  const result = string(value, label);
  invariant(result.length === size && /^[a-f0-9]+$/.test(result), `${label}: invalid hash`);
  return result;
}
export function safeRelative(path: string): string {
  invariant(path.length > 0 && !path.startsWith("/") && !path.includes("\\") && !path.includes("\0"), "unsafe relative path");
  invariant(path.split("/").every(part => part !== "" && part !== "." && part !== ".."), "unsafe relative path segment");
  return path;
}
function unique(values: string[], label: string): void {
  invariant(new Set(values).size === values.length, `${label}: duplicate names`);
}
function parseCommand(value: unknown): PlanCommand {
  const row = record(value, "command");
  const id = string(row.id, "command.id");
  invariant(/^[a-z0-9-]+$/.test(id), "unsafe command id");
  const kind = string(row.kind, "command.kind");
  invariant(kind === "test" || kind === "doc" || kind === "build" || kind === "check" || kind === "clippy", "unsupported command kind");
  const argv = strings(row.argv, "command.argv");
  invariant(argv[0] === "cargo" && argv[1] === (kind === "doc" ? "test" : kind), "cargo subcommand mismatch");
  invariant(argv.includes("--locked") && argv[argv.indexOf("--profile") + 1] === "ci", "command must pin locked ci profile");
  invariant(argv.includes("--profile"), "missing ci profile flag");
  const requiredTests = row.requiredTests === undefined ? [] : strings(row.requiredTests, "requiredTests");
  unique(requiredTests, "requiredTests");
  const requiredEnv: Record<string, string> = {};
  if (row.requiredEnv !== undefined) {
    for (const [key, val] of Object.entries(record(row.requiredEnv, "requiredEnv"))) {
      invariant(key === "VIZE_DAVINCI_DIFFERENTIAL_CORPUS" || key === "VIZE_TEMPLATE_PASS_INPUTS", "unexpected command environment key");
      const token = string(val, "environment token");
      invariant(token === "@corpus.l3SmokeRoot" || token === "@corpus.observedNulManifest", "unrecognized environment token");
      requiredEnv[key] = token;
    }
  }
  const expectedPanicTests: ExpectedPanic[] = [];
  if (row.expectedPanicTests !== undefined) {
    invariant(Array.isArray(row.expectedPanicTests), "expectedPanicTests: expected array");
    for (const value of row.expectedPanicTests) {
      const panic = record(value, "expectedPanicTests entry");
      const name = string(panic.name, "expected panic name");
      invariant(requiredTests.includes(name), "expected panic is not a required test");
      expectedPanicTests.push({ name, expectedSubstring: string(panic.expectedSubstring, "panic substring") });
    }
    unique(expectedPanicTests.map(row => row.name), "expected panic names");
  }
  const result: PlanCommand = { id, kind, argv, requiredTests, requiredEnv, expectedPanicTests };
  if (kind === "test" || kind === "doc") {
    result.minimumPassed = positive(row.minimumPassed, "minimumPassed");
    result.exactPassed = positive(row.exactPassed, "exactPassed");
    invariant(result.minimumPassed === result.exactPassed, "exact and minimum counts differ");
    invariant(argv.includes("--show-output") && !argv.includes("--nocapture"), "tests must retain nonstreaming successful stdout");
    if (kind === "test") invariant(requiredTests.length === result.exactPassed, "required names/count mismatch");
    else {
      invariant(requiredTests.length === 0, "doctest names must be recorded at runtime");
      result.requiredOwner = string(row.requiredOwner, "requiredOwner");
      invariant(result.requiredOwner.includes("::"), "doctest owner must be qualified");
      result.requiredSource = safeRelative(string(row.requiredSource, "requiredSource"));
      result.sourceFenceCount = positive(row.sourceFenceCount, "sourceFenceCount");
      result.compileFailFenceCount = nonnegative(row.compileFailFenceCount, "compileFailFenceCount");
      result.positiveFenceCount = nonnegative(row.positiveFenceCount, "positiveFenceCount");
      invariant(result.compileFailFenceCount + result.positiveFenceCount === result.sourceFenceCount && result.sourceFenceCount === result.exactPassed, "doc source-fence/count mismatch");
    }
  } else invariant(row.minimumPassed === undefined && row.exactPassed === undefined && requiredTests.length === 0, "compile gate cannot receive test credit");
  if (row.corpus !== undefined) {
    invariant(row.corpus === "l3" || row.corpus === "observed", "unknown corpus lane");
    result.corpus = row.corpus;
    invariant(kind === "test", "corpus must execute a test");
    const env = row.corpus === "l3" ? "VIZE_DAVINCI_DIFFERENTIAL_CORPUS" : "VIZE_TEMPLATE_PASS_INPUTS";
    invariant(requiredEnv[env] === (row.corpus === "l3" ? "@corpus.l3SmokeRoot" : "@corpus.observedNulManifest"), "corpus environment is mandatory");
  } else invariant(Object.keys(requiredEnv).length === 0, "unbound corpus environment");
  return result;
}
export function parsePlan(value: unknown): CasePlan {
  const plan = record(value, "plan");
  invariant(plan.schema === "vize.l3-production-case-plan.v1", "unknown plan schema");
  invariant(plan.profile === "ci" && plan.hostTarget === "x86_64-unknown-linux-gnu", "unsupported profile/host");
  const refs = record(plan.refs, "refs");
  const parsedRefs = { repair: hash(refs.repair, 40, "repair"), baseline: hash(refs.baseline, 40, "baseline"), candidate: hash(refs.candidate, 40, "candidate") };
  const corpus = record(plan.corpus, "corpus");
  invariant(corpus.exactTrackedVueFiles === 2148 && corpus.closureEvidence === false && corpus.scope === "bounded tracked smoke", "corpus scope/count changed");
  invariant(corpus.observedNulManifestSame2148Paths === true && corpus.includeVueTxt === false, "observed corpus differs from bounded selection");
  const parsedCorpus = { exactTrackedVueFiles: 2148, selectionNulSha256: hash(corpus.selectionNulSha256, 64, "corpus selection"), trackedGitObjectVectorSha256: hash(corpus.trackedGitObjectVectorSha256, 64, "corpus object vector") };
  const lanes = record(plan.lanes, "lanes");
  function lane(name: Lane): { ref: string; commands: PlanCommand[] } {
    const row = record(lanes[name], name);
    invariant(row.ref === parsedRefs[name], "lane ref mismatch");
    invariant(Array.isArray(row.commands) && row.commands.length > 0, "empty lane commands");
    const commands = row.commands.map(parseCommand);
    unique(commands.map(row => row.id), "command ids");
    return { ref: parsedRefs[name], commands };
  }
  const evidence = record(plan.sourceEvidence, "sourceEvidence");
  invariant(Array.isArray(evidence.files) && evidence.files.length > 0, "missing source pins");
  const sourceFiles: SourcePin[] = [];
  for (const value of evidence.files) {
    const pin = record(value, "source pin");
    sourceFiles.push({ path: safeRelative(string(pin.path, "source pin path")), sha256: hash(pin.sha256, 64, "source sha256"), gitBlob: hash(pin.gitBlob, 40, "source git blob") });
  }
  unique(sourceFiles.map(row => row.path), "source pins");
  const parsed = { schema: plan.schema, refs: parsedRefs, corpus: parsedCorpus, sourceFiles, lanes: { baseline: lane("baseline"), candidate: lane("candidate") } };
  for (const command of parsed.lanes.candidate.commands) if (command.requiredSource !== undefined) invariant(sourceFiles.some(pin => pin.path === command.requiredSource), "doctest source is not pinned");
  return parsed;
}
export function verifyLock(lock: string): { version: string; checksum: string } {
  const entries = lock.split(/\r?\n\[\[package\]\]\r?\n/).filter(part => /^name = "pin-project-lite"$/m.test(part));
  invariant(entries.length === 1, "lock must contain exactly one pin-project-lite package");
  const entry = entries[0];
  invariant(entry !== undefined && /^version = "0\.2\.19"$/m.test(entry), "lock must pin pin-project-lite0.2.19");
  const checksum = /^checksum = "([a-f0-9]{64})"$/m.exec(entry)?.[1];
  invariant(checksum === "f120c8d5021b34abd2f2ffd7ee96687cbcd6c54a3e68d86b6169f4a5cd480ffe", "lock pin-project-lite checksum changed");
  return { version: "0.2.19", checksum };
}
export function ownerFences(source: string, owner: string): string[] {
  const leaf = owner.split("::").at(-1);
  invariant(leaf !== undefined && /^[A-Za-z_][A-Za-z0-9_]*$/.test(leaf), "invalid owner leaf");
  const lines = source.split(/\r?\n/);
  const index = lines.findIndex(line => new RegExp(`\\bpub (?:struct|fn) ${leaf}\\b`).test(line));
  invariant(index >= 0, "documented owner not found");
  const doc: string[] = [];
  for (let i = index - 1; i >= 0; i--) {
    const line = lines[i];
    invariant(line !== undefined, "source line accounting");
    if (/^\s*\/\/\//.test(line)) doc.unshift(line);
    else if (!/^\s*(?:#\[.*\])?\s*$/.test(line)) break;
  }
  const result: string[] = []; let inside = false;
  for (const line of doc) {
    const fence = /^\s*\/\/\/\s*```(.*)$/.exec(line);
    if (fence !== null) {
      if (!inside) result.push((fence[1] ?? "").trim());
      inside = !inside;
    }
  }
  invariant(!inside && result.length > 0, "empty or unclosed owning documentation fences");
  return result;
}
export interface TestStatus { name: string; rawName: string; outcome: "ok" | "FAILED" | "ignored"; shouldPanic: boolean }
export interface HarnessGroup { declared: number; passed: number; failed: number; ignored: number; measured: number; filtered: number; tests: TestStatus[] }
export function parseHarness(output: string): HarnessGroup[] {
  const clean = output.replace(/\x1b\[[0-9;]*m/g, "");
  const groups: HarnessGroup[] = []; let current: { declared: number; tests: TestStatus[]; accepting: boolean } | undefined;
  for (const line of clean.split(/\r?\n/)) {
    const start = /^running (\d+) tests?$/.exec(line);
    if (start !== null) {
      invariant(current === undefined, "nested or unterminated harness");
      const declared = Number(start[1]); invariant(Number.isSafeInteger(declared) && declared > 0, "zero-test harness gets no credit");
      current = { declared, tests: [], accepting: true }; continue;
    }
    if (/^(?:successes|failures):/.test(line) && current !== undefined) current.accepting = false;
    const status = /^test (.+?) \.\.\. (ok|FAILED|ignored)(?:, .*)?$/.exec(line);
    if (status !== null && current?.accepting) {
      const rawName = status[1]; const outcome = status[2];
      invariant(rawName !== undefined && (outcome === "ok" || outcome === "FAILED" || outcome === "ignored"), "malformed test status");
      const shouldPanic = rawName.endsWith(" - should panic");
      const name = shouldPanic ? rawName.slice(0, -" - should panic".length) : rawName;
      invariant(name.length > 0, "empty test identity");
      current.tests.push({ name, rawName, outcome, shouldPanic }); continue;
    }
    if (line.startsWith("test result:")) {
      const summary = /^test result: (ok|FAILED)\. (\d+) passed; (\d+) failed; (\d+) ignored; (\d+) measured; (\d+) filtered out;(?: finished in .*)?$/.exec(line);
      invariant(summary !== null && current !== undefined, "malformed or orphan summary");
      const passed = Number(summary[2]), failed = Number(summary[3]), ignored = Number(summary[4]), measured = Number(summary[5]), filtered = Number(summary[6]);
      invariant([passed, failed, ignored, measured, filtered].every(Number.isSafeInteger), "unsafe harness count");
      invariant(summary[1] === "ok" && failed === 0 && measured === 0, "failed or measured correctness harness");
      invariant(current.declared === passed + failed + ignored && current.tests.length === current.declared, "harness status/declared/summary counts disagree");
      invariant(current.tests.filter(row => row.outcome === "ok").length === passed && current.tests.filter(row => row.outcome === "ignored").length === ignored, "status outcomes disagree with summary");
      unique(current.tests.map(row => row.name), "harness status identities");
      groups.push({ declared: current.declared, passed, failed, ignored, measured, filtered, tests: current.tests }); current = undefined;
    }
  }
  invariant(current === undefined && groups.length > 0, "missing or unfinished harness summary");
  return groups;
}
export function validateCorpus(output: string, corpus: "l3" | "observed"): Record<string, string> {
  const prefix = corpus === "l3" ? "L3 static-hoist corpus:" : "original template passes";
  const lines = output.split(/\r?\n/).filter(line => line.startsWith(prefix));
  invariant(lines.length === 1, "missing or duplicate mandatory corpus marker");
  const line = lines[0]; invariant(line !== undefined, "missing corpus line");
  const fields: Record<string, string> = {};
  for (const match of line.matchAll(/([a-z_]+)=([^\s]+)/g)) {
    const key = match[1], value = match[2]; invariant(key !== undefined && value !== undefined && fields[key] === undefined, "malformed corpus fields"); fields[key] = value;
  }
  invariant(fields.files === "2148", "corpus file count must be2148");
  function aboveZero(key: string): void { const value = fields[key]; invariant(value !== undefined && /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value)), `missing/nonpositive corpus ${key}`); }
  if (corpus === "l3") {
    invariant(fields.scope === "smoke" && fields.closure_evidence === "false" && fields.policies === "3" && fields.divergences === "0", "corpus scope/closure/parity mismatch");
    aboveZero("templates"); aboveZero("owners");
  } else for (const key of ["selected", "owners", "contributions", "operations", "remarks"]) aboveZero(key);
  return fields;
}
export function validateEvidence(command: PlanCommand, stdout: string, stderr: string): { passed: number | null; groups: HarnessGroup[]; actualTests: TestStatus[]; corpus: Record<string, string> | null } {
  if (command.kind !== "test" && command.kind !== "doc") return { passed: null, groups: [], actualTests: [], corpus: null };
  const groups = parseHarness(stdout);
  invariant(command.kind === "doc" || groups.length === 1, "runtime lane must execute one binary/harness");
  const actualTests = groups.flatMap(row => row.tests);
  unique(actualTests.map(row => row.name), "whole command identities");
  const passedTests = actualTests.filter(row => row.outcome === "ok"); const passed = groups.reduce((sum, row) => sum + row.passed, 0);
  invariant(command.minimumPassed !== undefined && command.exactPassed !== undefined && passed >= command.minimumPassed && passed === command.exactPassed, "passed count below minimum or differs from exact plan");
  if (command.kind === "test") {
    invariant(passedTests.length === command.requiredTests.length && command.requiredTests.every(name => passedTests.some(row => row.name === name)), "required actual full test identities missing or replaced");
    for (const panic of command.expectedPanicTests) {
      invariant(passedTests.some(row => row.name === panic.name && row.shouldPanic), "expected panic test lost genuine should-panic status");
      invariant((stdout + "\n" + stderr).includes(panic.expectedSubstring), "expected panic reason absent from retained output");
    }
  } else {
    invariant(command.requiredOwner !== undefined && actualTests.every(row => row.outcome === "ok" && row.name.includes(command.requiredOwner ?? "\0")), "doctest qualified owner mismatch or ignored doctest");
    const negative = actualTests.filter(row => row.rawName.endsWith(" - compile fail")).length;
    invariant(negative === command.compileFailFenceCount && actualTests.length - negative === command.positiveFenceCount, "doctest positive/compile-fail counts disagree with owning source fences");
  }
  return { passed, groups, actualTests, corpus: command.corpus === undefined ? null : validateCorpus(stdout, command.corpus) };
}
