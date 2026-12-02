/** Execute unchanged public SSR consumer modules with the pinned Vue runtime. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { formatWithOptions, inspect, isDeepStrictEqual } from "node:util";

type UnknownFunction = (...args: unknown[]) => unknown;
type JsonValue = null | string | boolean | number | JsonValue[] | JsonRecord;
interface JsonRecord { [key: string]: JsonValue }
interface ErrorPacket { name: string; message: string; stack: string | null; thrown: string }
interface ConsolePacket { stream: "warn" | "error"; formatted: string }
interface SlotCall { name: string; props: JsonValue }
interface RenderPacket {
  status: "ok" | "error";
  html: string | null;
  slotCalls: SlotCall[];
  console: ConsolePacket[];
  ssrContext: JsonValue;
  error: ErrorPacket | null;
}
interface Scenario { id: string; data: JsonRecord; attrs: JsonRecord; slots: string[] }
interface SourceReference {
  id: string;
  source: string;
  sourceSha256: string;
  hoistStatic: boolean;
  ssrCode: string;
  ssrCodeSha256: string;
  ssrCodeWithoutComments: string;
  ssrCodeWithoutCommentsSha256: string;
}
interface ConsumerRow {
  id: string;
  comments: boolean;
  hoistStatic: boolean;
  referenceModule: string;
  directModule: string;
  consumerModule: string;
  nativeOutcome: string;
}

function record(value: unknown): Record<string, unknown> {
  assert(value !== null && typeof value === "object" && !Array.isArray(value), "expected object");
  return value as Record<string, unknown>;
}
function array(value: unknown): unknown[] { assert(Array.isArray(value), "expected array"); return value; }
function text(value: unknown): string { assert(typeof value === "string", "expected string"); return value; }
function bool(value: unknown): boolean { assert(typeof value === "boolean", "expected boolean"); return value; }
function callable(value: unknown): UnknownFunction { assert(typeof value === "function", "expected function"); return value as UnknownFunction; }
function readText(path: string): string { return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(readFileSync(path)); }
function readJson(path: string): unknown { const result: unknown = JSON.parse(readText(path)); return result; }
function sha256(value: string | Uint8Array): string { return createHash("sha256").update(value).digest("hex"); }
function writeJson(path: string, value: unknown): void { writeFileSync(path, JSON.stringify(value, null, 2)); }
function jsonSnapshot(value: unknown): JsonValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") { assert(Number.isFinite(value)); return value; }
  if (Array.isArray(value)) return value.map((item: unknown) => jsonSnapshot(item));
  const input = record(value);
  assert(Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null, "non-JSON runtime packet value");
  return Object.fromEntries(Object.entries(input).map(([key, item]) => [key, jsonSnapshot(item)]));
}
function errorPacket(error: unknown): ErrorPacket {
  return {
    name: error instanceof Error ? error.name : typeof error,
    message: error instanceof Error ? error.message : inspect(error, { colors: false, depth: null }),
    stack: error instanceof Error ? error.stack ?? null : null,
    thrown: inspect(error, { colors: false, depth: null }),
  };
}
function sourceReference(value: unknown): SourceReference {
  const item = record(value);
  const result: SourceReference = {
    id: text(item.id), source: text(item.source), sourceSha256: text(item.sourceSha256),
    hoistStatic: bool(item.hoistStatic), ssrCode: text(item.ssrCode), ssrCodeSha256: text(item.ssrCodeSha256),
    ssrCodeWithoutComments: text(item.ssrCodeWithoutComments), ssrCodeWithoutCommentsSha256: text(item.ssrCodeWithoutCommentsSha256),
  };
  assert(/^[a-z0-9-]+$/.test(result.id), "unsafe fixture identity");
  assert.equal(sha256(result.source), result.sourceSha256, "reference source custody drift");
  assert.equal(sha256(result.ssrCode), result.ssrCodeSha256, "reference SSR module custody drift");
  assert.equal(sha256(result.ssrCodeWithoutComments), result.ssrCodeWithoutCommentsSha256, "reference no-comment SSR module custody drift");
  return result;
}
function consumerRow(value: unknown, expected: SourceReference, comments: boolean): ConsumerRow {
  const item = record(value);
  assert.equal(item.id, expected.id, "fixture order drift");
  assert.equal(item.comments, comments, "comment-mode order drift");
  assert.equal(item.hoistStatic, expected.hoistStatic, "hoisting option drift");
  assert.equal(item.source, expected.source, "SSR input source drift");
  assert.equal(item.sourceSha256, expected.sourceSha256);
  const referenceModule = comments ? expected.ssrCode : expected.ssrCodeWithoutComments;
  assert.equal(item.referenceModule, referenceModule, "expected SSR output was changed");
  assert.equal(item.referenceModuleSha256, sha256(referenceModule));
  const direct = record(item.direct);
  assert.equal(record(direct.options).comments, comments);
  assert(array(direct.diagnostics).every((error) => record(error).recoverable === true), "fatal direct compiler diagnostic");
  const directModule = text(direct.module);
  assert.equal(directModule, text(direct.preamble) + "\n" + text(direct.code) + "\n", "direct module assembly drift");
  assert(text(direct.code).length > 0, "empty direct SSR output");
  const consumer = record(item.consumer);
  assert.equal(consumer.source, "<template>" + expected.source + "</template>", "SFC host source drift");
  const consumerOptions = record(consumer.options);
  const compilerOptions = record(consumerOptions.compilerOptions);
  assert.equal(consumerOptions.ssr, true);
  assert.equal(compilerOptions.comments, comments);
  assert.equal(compilerOptions.hoistStatic, expected.hoistStatic);
  const output = record(consumer.output);
  assert.equal(output.status, "ok", "SFC consumer compilation failed");
  assert.equal(output.sourceCustodyEqual, true);
  assert.equal(output.chunkCustodyEqual, true);
  assert.equal(output.templateSource, expected.source);
  const compiled = record(output.result);
  assert.equal(array(compiled.errors).length, 0, "SFC compiler errors");
  array(compiled.warnings); // Retained in the complete raw input artifact.
  const consumerModule = text(compiled.code);
  assert(consumerModule.startsWith(directModule), "consumer module does not contain the unchanged direct SSR chunks");
  return {
    id: expected.id, comments, hoistStatic: expected.hoistStatic,
    referenceModule, directModule, consumerModule, nativeOutcome: text(record(direct.stages).outcome),
  };
}
function moduleDifference(reference: string, actual: string): { equal: boolean; firstDifferentByte: number | null; referenceBytes: number; actualBytes: number } {
  const left = Buffer.from(reference), right = Buffer.from(actual);
  let offset = 0;
  while (offset < Math.min(left.length, right.length) && left[offset] === right[offset]) offset++;
  return { equal: left.equals(right), firstDifferentByte: left.equals(right) ? null : offset, referenceBytes: left.length, actualBytes: right.length };
}
function unifiedDiff(referencePath: string, actualPath: string, destination: string): void {
  const child = spawnSync("diff", ["-u", "-L", "vue-reference", "-L", "vize-direct-ssr", referencePath, actualPath], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (child.error) throw child.error;
  assert(child.status === 0 || child.status === 1, child.stderr);
  writeFileSync(destination, child.stdout);
}

const inputPath = process.argv[2];
const outputPath = process.argv[3];
assert(inputPath && outputPath, "usage: node patina-entity-ssr.ts <consumer-packet.json> <artifact-directory>");
const oracle = resolve(process.env.VIZE_ENTITY_ORACLE_DIR ?? dirname(inputPath));
const requireOracle = createRequire(join(oracle, "package.json"));
const vue = record(requireOracle("vue"));
const renderer = record(requireOracle("@vue/server-renderer"));
const createSSRApp = callable(vue.createSSRApp), h = callable(vue.h), renderToString = callable(renderer.renderToString);
const lockPath = join(oracle, "package-lock.json");
const lock = record(readJson(lockPath));
const lockedPackages = record(lock.packages);
const runtimeIntegrities: Record<string, string> = {
  vue: "sha512-cx89fnr+0kVGHiNFG6y6s0bdjypJRFNZn6x3WPstNdQR1bi1mbB7h4v5IBGTsPJU3nK1+0Iqj3Zf+hZWMieR4Q==",
  "@vue/server-renderer": "sha512-NkebSOYdB97wi8OQcO3HqzZSlymJi/aWsN/7h74OSVhRTm6qGs3Jp3e0rCXynmWwSlKeRrnlIug+ilYoHBmQDA==",
};
const packages = Object.fromEntries(["vue", "@vue/server-renderer"].map((name) => {
  const metadata = record(requireOracle(`${name}/package.json`));
  assert.equal(metadata.version, "3.5.35", `unpinned SSR runtime ${name}`);
  const entries = Object.entries(lockedPackages).filter(([key]) => key.endsWith(`node_modules/${name}`));
  assert.equal(entries.length, 1, `expected exactly one locked runtime package: ${name}`);
  const entry = entries[0];
  assert(entry);
  const locked = record(entry[1]);
  assert.equal(locked.version, "3.5.35");
  assert.equal(locked.integrity, runtimeIntegrities[name], `runtime package integrity drift: ${name}`);
  return [name, { version: text(metadata.version), integrity: text(locked.integrity), resolved: text(locked.resolved) }];
}));
const input = record(readJson(inputPath));
assert.equal(input.schema, "vize.complete-entity-ssr-consumer.v1");
const reference = record(input.reference);
assert.equal(reference.schema, "vize.complete-entity-vue-reference");
assert.equal(record(reference.ssrCompiler).version, "3.5.35");
const references = array(reference.fixtures).map(sourceReference);
assert(references.length > 0 && references.length % 2 === 0);
assert.equal(new Set(references.map((item) => item.id)).size, references.length, "duplicate fixture identities");
const cases = array(input.cases);
assert.equal(cases.length, references.length * 2);
mkdirSync(outputPath);
const modulesPath = join(outputPath, "modules");
mkdirSync(modulesPath);
writeFileSync(join(outputPath, "compiler-packet.json"), readFileSync(inputPath));
writeFileSync(join(outputPath, "runtime-package-lock.json"), readFileSync(lockPath));
const executionPath = mkdtempSync(join(oracle, "entity-ssr-execution-"));
const scenarios: Scenario[] = [
  { id: "fallback-active", data: { kind: "active", style: { opacity: 0.5 }, items: ["&", "<x>", "雪😀"], ok: true }, attrs: {}, slots: [] },
  { id: "fallback-inactive-with-attrs", data: { kind: { "&": true, hidden: false }, style: { display: "block" }, items: [], ok: false }, attrs: { title: 'runtime & < > "', "data-runtime": "雪😀" }, slots: [] },
  { id: "raw-and-decoded-slots", data: { kind: ["active", { "&": true }], style: ["color: blue", { opacity: 0.25 }], items: ["one", "two"], ok: true }, attrs: {}, slots: ["&amp=1 &timesX", "&=1 ×X"] },
  { id: "decoded-slot-only", data: { kind: "", style: {}, items: ["雪😀"], ok: false }, attrs: {}, slots: ["&=1 ×X"] },
];
const failures: unknown[] = [...array(input.failures)];
const comparisons: unknown[] = [];
const moduleComparisons: unknown[] = [];
let nativeWithoutComments = 0;
const acceptedIdsByComments: Record<"true" | "false", string[]> = { true: [], false: [] };

async function render(component: Record<string, unknown>, scenario: Scenario): Promise<RenderPacket> {
  const consolePackets: ConsolePacket[] = [], slotCalls: SlotCall[] = [];
  const context: Record<string, unknown> = {};
  const originalWarn = console.warn, originalError = console.error;
  console.warn = (...args: unknown[]): void => {
    consolePackets.push({ stream: "warn", formatted: formatWithOptions({ colors: false, depth: null }, ...args) });
    Reflect.apply(originalWarn, console, args);
  };
  console.error = (...args: unknown[]): void => {
    consolePackets.push({ stream: "error", formatted: formatWithOptions({ colors: false, depth: null }, ...args) });
    Reflect.apply(originalError, console, args);
  };
  try {
    const slots = Object.fromEntries(scenario.slots.map((name) => [name, (props: unknown): unknown[] => {
      const values = record(props);
      slotCalls.push({ name, props: jsonSnapshot(props) });
      return [Reflect.apply(h, vue, ["em", { "data-slot": name }, text(values.title)])];
    }]));
    const compiled = { ...component, data: () => structuredClone(scenario.data) };
    const app: unknown = Reflect.apply(createSSRApp, vue, [{ render: (): unknown => Reflect.apply(h, vue, [compiled, structuredClone(scenario.attrs), slots]) }]);
    const html: unknown = await Reflect.apply(renderToString, renderer, [app, context]);
    return { status: "ok", html: text(html), slotCalls, console: consolePackets, ssrContext: jsonSnapshot(context), error: null };
  } catch (error: unknown) {
    return { status: "error", html: null, slotCalls, console: consolePackets, ssrContext: jsonSnapshot(context), error: errorPacket(error) };
  } finally {
    console.warn = originalWarn;
    console.error = originalError;
  }
}

try {
  for (let index = 0; index < cases.length; index++) {
    const expected = references[Math.floor(index / 2)];
    assert(expected);
    const comments = index % 2 === 0;
    const label = `${expected.id}-comments-${comments}`;
    try {
      // Preserve the complete direct/reference difference even if a later
      // consumer compile, custody assertion, or module load rejects this row.
      const rawDirect = record(record(cases[index]).direct);
      const directModule = text(rawDirect.module);
      const referenceModule = comments ? expected.ssrCode : expected.ssrCodeWithoutComments;
      const referencePath = join(modulesPath, `${label}-vue.mjs`);
      const directPath = join(modulesPath, `${label}-vize-direct.mjs`);
      writeFileSync(referencePath, referenceModule);
      writeFileSync(directPath, directModule);
      unifiedDiff(referencePath, directPath, join(modulesPath, `${label}.diff`));
      moduleComparisons.push({ id: expected.id, comments, hoistStatic: expected.hoistStatic, ...moduleDifference(referenceModule, directModule), referenceSha256: sha256(referenceModule), directSha256: sha256(directModule) });
      const row = consumerRow(cases[index], expected, comments);
      if (row.nativeOutcome === "accepted") {
        acceptedIdsByComments[String(comments) as "true" | "false"].push(row.id);
        if (!comments) nativeWithoutComments++;
      }
      writeFileSync(join(modulesPath, `${label}-vize-consumer.mjs`), row.consumerModule);
      const executableReference = join(executionPath, `${label}-vue.mjs`);
      const executableConsumer = join(executionPath, `${label}-vize-consumer.mjs`);
      writeFileSync(executableReference, row.referenceModule);
      writeFileSync(executableConsumer, row.consumerModule);
      assert.equal(sha256(readFileSync(executableReference)), sha256(row.referenceModule));
      assert.equal(sha256(readFileSync(executableConsumer)), sha256(row.consumerModule));
      const referenceNamespace: unknown = await import(pathToFileURL(executableReference).href);
      const consumerNamespace: unknown = await import(pathToFileURL(executableConsumer).href);
      const referenceRender = callable(record(referenceNamespace).ssrRender);
      const consumerComponent = record(record(consumerNamespace).default);
      callable(consumerComponent.ssrRender);
      for (const scenario of scenarios) {
        const vuePacket = await render({ ssrRender: referenceRender }, scenario);
        const vizePacket = await render(consumerComponent, scenario);
        const equal = isDeepStrictEqual(vuePacket, vizePacket);
        comparisons.push({ id: row.id, comments, hoistStatic: row.hoistStatic, scenario: scenario.id, equal, vue: vuePacket, vize: vizePacket });
        if (!equal || vuePacket.status !== "ok" || vizePacket.status !== "ok") failures.push({ id: row.id, comments, scenario: scenario.id, phase: "render-packet" });
      }
    } catch (error: unknown) {
      failures.push({ id: expected.id, comments, phase: "compiler-packet-or-module-load", error: errorPacket(error) });
    }
    writeJson(join(outputPath, "rendered-packets.json"), comparisons);
    writeJson(join(outputPath, "module-comparisons.json"), moduleComparisons);
  }
  if (nativeWithoutComments === 0) failures.push({ phase: "no-native-ssr-consumer-without-comments" });
  if (!acceptedIdsByComments.false.includes("text")) failures.push({ phase: "named-entity-text-not-on-native-ssr-consumer" });
  if (comparisons.length !== cases.length * scenarios.length) failures.push({ phase: "incomplete-render-matrix", actual: comparisons.length, expected: cases.length * scenarios.length });
  const receipt = {
    schema: "vize.complete-entity-ssr-runtime.v1", inputSha256: sha256(readFileSync(inputPath)),
    packages, packageLockSha256: sha256(readFileSync(lockPath)), node: process.version,
    fixtures: references.length, commentModes: [true, false], scenarios,
    renderedPairs: comparisons.length, nativeWithoutComments, acceptedIdsByComments,
    moduleEqualityIsAcceptance: false, renderedPacketEqualityIsAcceptance: true,
    moduleExecution: "unchanged Vue SSR module and unchanged public Vize SFC SSR module; no code/import/export rewriting",
    failures,
  };
  writeJson(join(outputPath, "receipt.json"), receipt);
  assert.equal(failures.length, 0, JSON.stringify(failures, null, 2));
  console.log(JSON.stringify({ fixtures: references.length, renderedPairs: comparisons.length, nativeWithoutComments, failures: failures.length }, null, 2));
} finally {
  rmSync(executionPath, { recursive: true });
}
