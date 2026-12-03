/** Closed original inputs and actual public packets; no compiler or Vue execution. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { classicMapScopeInputs } from "./jsx-classic-map-scope-cases.ts";

export const CLASSIC_REFERENCE_SHA256 =
  "c560d1869def906a9395d55017b6cc262a48e6bc2104fd191b8ec0c84d8d8e90";
export const CLASSIC_PRODUCTION_REF = "70bfeba225bca2c21b272f4d7dcb8d6595e07278";
export const classicTargets = [
  "native-vdom",
  "babel-vdom",
  "vapor",
  "vdom-ssr",
  "vapor-ssr",
] as const;
export type ClassicTarget = (typeof classicTargets)[number];
export type ClassicMode = "production" | "development";
export const classicModes: readonly ClassicMode[] = ["production", "development"];
export const classicPhases = ["initial", "tick-1", "tick-2", "unmount"] as const;
export const classicHash = (value: Uint8Array | string) =>
  createHash("sha256").update(value).digest("hex");
export const classicReferencePath = new URL(
  "../../_fixtures/differential/jsx/classic-map-scope-reference-20261203.json",
  import.meta.url,
);
export interface ClassicReferenceCase {
  id: string;
  source: string;
  sourceSha256: string;
  originalBase64: string;
  positions: unknown[];
  reference: string;
  map: { sourcesContent: string[] };
  expected: Record<ClassicMode, unknown[]>;
  [key: string]: unknown;
}
export interface ClassicReference {
  cases: ClassicReferenceCase[];
  runtimes: Record<ClassicMode, { entry: string; sha256: string }>;
  [key: string]: unknown;
}
export function readClassicRuntimeReference(): ClassicReference {
  const bytes = fs.readFileSync(classicReferencePath);
  assert.equal(classicHash(bytes), CLASSIC_REFERENCE_SHA256);
  const packet = JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(bytes),
  ) as ClassicReference;
  assert.equal(packet.cases.length, 16);
  for (const [index, row] of packet.cases.entries()) {
    assert.equal(row.id, classicMapScopeInputs[index]!.id);
    assert.equal(row.source, classicMapScopeInputs[index]!.source);
    assert.equal(row.sourceSha256, classicHash(row.source));
    assert.equal(row.originalBase64, Buffer.from(row.source).toString("base64"));
    assert.deepEqual(row.map.sourcesContent, [row.source]);
    for (const mode of classicModes) {
      assert.equal(row.expected[mode].length, 4);
      assert.deepEqual(
        row.expected[mode].map((phase) => {
          record(phase, "original phase");
          return phase.phase;
        }),
        classicPhases,
      );
    }
  }
  return packet;
}
export interface ClassicInputCase {
  id: string;
  target: ClassicTarget;
  source: string;
  sourceSha256: string;
  options: {
    lang: "jsx";
    jsxMode: "vdom" | "vapor";
    jsxCompat: "native" | "babel";
    ssr: boolean;
    sourceMap: true;
  };
}
/** Exactly eighty case-major normal public compile calls, with maps requested. */
export function classicRuntimeCases(): ClassicInputCase[] {
  return readClassicRuntimeReference().cases.flatMap(({ id, source, sourceSha256 }) =>
    classicTargets.map((target) => ({
      id,
      target,
      source,
      sourceSha256,
      options: {
        lang: "jsx",
        jsxMode: target === "vapor" || target === "vapor-ssr" ? "vapor" : "vdom",
        jsxCompat: target === "babel-vdom" ? "babel" : "native",
        ssr: target === "vdom-ssr" || target === "vapor-ssr",
        sourceMap: true,
      },
    })),
  );
}
export interface ClassicSyntax {
  status: number | null;
  signal: string | null;
  error: unknown;
}
export interface ClassicActualRow extends ClassicInputCase {
  actual: Record<string, unknown> | null;
  ownKeys: string[];
  syntax: ClassicSyntax;
  captureError: unknown;
}
export interface ClassicActualInput {
  schema: "vize.jsx-classic-map-actual/v1";
  kind: "actual-normal-napi";
  candidate: { sourceRef: string; sourceTree: string; napiSha256: string };
  referenceSha256: typeof CLASSIC_REFERENCE_SHA256;
  routes: ClassicActualRow[];
}
export function record(value: unknown, label: string): asserts value is Record<string, unknown> {
  assert(value !== null && typeof value === "object" && !Array.isArray(value), label);
}
export function classicError(error: unknown): unknown {
  if (!(error instanceof Error)) return { value: error };
  return {
    name: error.name,
    message: error.message,
    stack: error.stack ?? null,
    ...(error.cause === undefined ? {} : { cause: classicError(error.cause) }),
    ...(error instanceof AggregateError ? { errors: error.errors.map(classicError) } : {}),
  };
}
function keys(value: Record<string, unknown>, expected: readonly string[]) {
  assert.deepEqual(Object.keys(value).sort(), [...expected].sort());
}
export function validateClassicInputHeader(value: unknown): asserts value is ClassicActualInput {
  record(value, "actual input");
  keys(value, ["schema", "kind", "candidate", "referenceSha256", "routes"]);
  assert.equal(value.schema, "vize.jsx-classic-map-actual/v1");
  assert.equal(
    value.kind,
    "actual-normal-napi",
    "reference code is never candidate compiler output",
  );
  assert.equal(value.referenceSha256, CLASSIC_REFERENCE_SHA256);
  record(value.candidate, "controller-bound actual native identity");
  keys(value.candidate, ["sourceRef", "sourceTree", "napiSha256"]);
  assert.match(String(value.candidate.sourceRef), /^[0-9a-f]{40}$/u);
  assert.match(String(value.candidate.sourceTree), /^[0-9a-f]{40}$/u);
  assert.match(String(value.candidate.napiSha256), /^[0-9a-f]{64}$/u);
  assert(Array.isArray(value.routes));
}
export function validateClassicPublicRow(value: unknown, expected: ClassicInputCase) {
  record(value, "actual public row");
  keys(value, [
    "id",
    "target",
    "source",
    "sourceSha256",
    "options",
    "actual",
    "ownKeys",
    "syntax",
    "captureError",
  ]);
  for (const key of ["id", "target", "source", "sourceSha256", "options"] as const)
    assert.deepEqual(value[key], expected[key], key);
  assert.equal(value.captureError, null, "normal compiler capture failed");
  record(value.actual, "complete normal public compiler object");
  assert(Array.isArray(value.ownKeys));
  assert.deepEqual(Object.keys(value.actual), value.ownKeys, "public own-key order");
  assert.equal(typeof value.actual.code, "string");
  assert(Array.isArray(value.actual.errors));
  assert(Array.isArray(value.actual.warnings));
  assert(Array.isArray(value.actual.scopedStyles));
  record(value.syntax, "raw syntax outcome");
  for (const key of ["status", "signal", "error"]) assert(Object.hasOwn(value.syntax, key));
  // Other targets retain their full refusal/output packets without inventing
  // expected source acceptance, diagnostics normalization or runtime credit.
  if (expected.target !== "native-vdom") return;
  assert.deepEqual(value.actual.errors, []);
  assert.deepEqual(value.actual.warnings, []);
  assert.deepEqual(value.actual.scopedStyles, []);
  assert.notEqual(value.actual.code, "");
  assert.equal(value.syntax.status, 0);
  assert.equal(value.syntax.signal, null);
  assert.equal(value.syntax.error, null);
  assert.equal(typeof value.actual.map, "string");
  const map = JSON.parse(value.actual.map as string) as unknown;
  record(map, "actual composed source map");
  assert.equal(map.version, 3);
  assert.deepEqual(map.sourcesContent, [expected.source]);
  assert(Array.isArray(map.sources) && map.sources.length === 1);
  assert.equal(typeof map.mappings, "string");
  assert.notEqual(map.mappings, "");
}
/** Every row is inspected before aggregate failure; no target is skipped. */
export function validateClassicPublicPackets(input: ClassicActualInput) {
  validateClassicInputHeader(input);
  const expected = classicRuntimeCases(),
    errors: Error[] = [];
  if (input.routes.length !== 80)
    errors.push(new Error(`expected80 public rows, received${input.routes.length}`));
  for (const [index, row] of expected.entries()) {
    try {
      validateClassicPublicRow(input.routes[index], row);
    } catch (cause) {
      errors.push(new Error(`public row${index} ${row.id}/${row.target}`, { cause }));
    }
  }
  if (errors.length) throw new AggregateError(errors, "complete classic public packets differ");
  return { publicPackets: 80, mountedSources: 16, expectedModeRoutes: 32, expectedPhases: 128 };
}
export function compareClassicMode(
  actual: unknown,
  reference: ClassicReferenceCase,
  mode: ClassicMode,
) {
  assert(Array.isArray(actual));
  assert.equal(actual.length, 4);
  assert.deepEqual(
    actual,
    reference.expected[mode],
    `${reference.id}/${mode}: every original facet`,
  );
}

/** Authored source facts only; actual --list and positive records remain required. */
export const classicRustTests = [
  {
    package: "vize_l1_to_l2",
    selector: ["--lib"],
    filter: "framework::vue::jsx::callback_scope_tests::",
    source: "davinci/vize_l1_to_l2/src/framework/vue/jsx/callback_scope_tests.rs",
    names: [
      "actual_native_policy_preserves_callback_owners_and_neutral_policy_keeps_legacy_for",
      "independent_nested_owners_shadows_arrows_and_plain_classic_callbacks_remain_structural",
      "class_computed_keys_keep_surrounding_owner_while_initializers_keep_their_own",
      "typed_scope_sensitive_structural_callback_is_explicitly_unfixed_without_new_refusal",
      "complete_original_receiver_and_existing_this_arg_calls_remain_authored_hosts",
      "missing_original_ids_use_only_conservative_host_retention_and_neutral_typed_routes_stay_old",
      "host_retains_original_named_self_reference_ids_not_equal_spelling_outer_binding",
      "original_symbols_distinguish_private_self_outer_and_shadowed_references",
    ],
  },
  {
    package: "vize_atelier_jsx",
    selector: ["--lib"],
    filter: "syntax::tests::callback_ownership::",
    source: "crates/vize_atelier_jsx/src/syntax/tests/callback_ownership.rs",
    names: [
      "both_source_producers_select_callback_policy_only_for_actual_native_client_vdom",
      "ordinary_intrinsic_and_classic_controls_keep_existing_features_and_no_naming_packet",
      "explicit_vapor_prologue_preserves_old_route_and_vdom_prologue_selects_new_policy",
      "typed_callback_remains_accepted_on_both_source_producers_as_explicit_legacy_debt",
    ],
  },
] as const;
export function classicRustInventory() {
  return classicRustTests.map((group) => {
    const names = group.names.map((name) => group.filter + name).sort();
    return {
      ...group,
      names,
      count: names.length,
      namesSha256: classicHash(JSON.stringify(names) + "\n"),
      state: "AUTHORED_UNEXECUTED",
    };
  });
}
