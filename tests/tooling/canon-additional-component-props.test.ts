import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import ts from "typescript";

const declarations = readFileSync(
  new URL(
    "../../crates/vize_canon/src/virtual_ts/helpers/declarations/component-checks.d.ts.txt",
    import.meta.url,
  ),
  "utf8",
);

function declaration(name: string): string {
  const matches = declarations.split("\n").filter((line) => line.startsWith(`type ${name}<`));
  assert.equal(matches.length, 1, name);
  return matches[0]!;
}

const current = declaration("$AdditionalComponentProps");
const previous =
  "type $AdditionalComponentProps<C, P, K, U = $ComponentPublicOverloads<C>> = [K] extends [never] ? P : P & Pick<U, Extract<K, keyof U>>;";
const helpers = [
  "type $IsAny<T> = 0 extends (1 & T) ? true : false;",
  declaration("$PublicInstanceProps"),
  declaration("$ComponentPublicOverloads"),
].join("\n");

function check(source: string): { diagnostics: string[]; instantiations: number } {
  const file = fileURLToPath(new URL("./additional-component-props.fixture.ts", import.meta.url));
  const options: ts.CompilerOptions = {
    strict: true,
    exactOptionalPropertyTypes: true,
    noEmit: true,
    target: ts.ScriptTarget.ESNext,
    types: [],
    lib: ["lib.esnext.d.ts"],
  };
  const host = ts.createCompilerHost(options);
  const read = host.readFile.bind(host);
  const exists = host.fileExists.bind(host);
  host.readFile = (path) => (path === file ? source : read(path));
  host.fileExists = (path) => path === file || exists(path);
  const program = ts.createProgram([file], options, host);
  return {
    diagnostics: ts
      .getPreEmitDiagnostics(program)
      .map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")),
    instantiations: program.getInstantiationCount(),
  };
}

const controls = `
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends
  (<T>() => T extends B ? 1 : 2) ? true : false;
type Assert<T extends true> = T;
type Own = { label: string; enabled?: boolean };
type First = new () => { $props: Own };
type Wrapper = new () => { $props: { hydrateOnIdle?: true | number; token: string } };
type Cases<C, P> = [
  Assert<Equal<$AdditionalComponentProps<C, P, never>, P>>,
  Assert<Equal<$AdditionalComponentProps<C, P, never, any>, P>>,
  Assert<Equal<$AdditionalComponentProps<C, P, never, never>, P>>,
  Assert<Equal<$AdditionalComponentProps<C, P, never, unknown>, P>>
];
type PrimitiveCases = [Cases<any, any>, Cases<never, never>, Cases<unknown, unknown>];
type UnionCases = Cases<First | Wrapper, Own | { other: number }>;
type Extra = "hydrateOnIdle" | "token";
type Left = $AdditionalComponentProps<Wrapper & First, Own, Extra>;
type Right = $AdditionalComponentProps<First & Wrapper, Own, Extra>;
const left: Left = { label: "Ready", token: "yes", hydrateOnIdle: true };
const right: Right = { label: "Ready", token: "yes", hydrateOnIdle: 100 };
const defaults: Right = { label: "Ready", token: "yes" };
// @ts-expect-error a wrapper prop retains its value type
const badValue: Left = { label: "Ready", token: "yes", hydrateOnIdle: "later" };
// @ts-expect-error the SFC's own prop remains required
const missingOwn: Right = { token: "yes" };
// @ts-expect-error required wrapper props remain required
const missingWrapper: Left = { label: "Ready" };
// @ts-expect-error exact optional wrapper props do not admit undefined
const explicitUndefined: Right = { label: "Ready", token: "yes", hydrateOnIdle: undefined };
// @ts-expect-error optional defaults do not widen values
const badDefault: Left = { label: "Ready", token: "yes", enabled: 1 };
// @ts-expect-error unknown attributes remain unknown
const extra: Right = { label: "Ready", token: "yes", unknown: true };
type Explicit = $AdditionalComponentProps<First, Own, "external", { external: number }>;
const explicit: Explicit = { label: "Ready", external: 1 };
// @ts-expect-error an explicit fourth argument remains authoritative
const badExplicit: Explicit = { label: "Ready", external: "wrong" };
type ExplicitNever = Assert<Equal<
  $AdditionalComponentProps<Wrapper, Own, "hydrateOnIdle", never>,
  Own & Pick<never, "hydrateOnIdle">
>>;
`;

test("lazy overload defaults retain props, wrapper orders, unions and explicit overrides", () => {
  assert.deepEqual(check(`${helpers}\n${previous}\n${controls}`).diagnostics, []);
  assert.deepEqual(check(`${helpers}\n${current}\n${controls}`).diagnostics, []);
});

test("no additional keys avoid constructor instantiation work", () => {
  const declarations = Array.from(
    { length: 200 },
    (_, index) => `
      type C${index} = new () => { $props: { value: ${index}; optional?: string } };
      const c${index}: $AdditionalComponentProps<C${index}, { value: ${index} }, never> = { value: ${index} };
    `,
  ).join("\n");
  const baseline = check(`${helpers}\n${previous}\n${declarations}`);
  const candidate = check(`${helpers}\n${current}\n${declarations}`);
  assert.deepEqual(baseline.diagnostics, []);
  assert.deepEqual(candidate.diagnostics, []);
  assert.ok(
    candidate.instantiations < baseline.instantiations,
    JSON.stringify({ baseline: baseline.instantiations, candidate: candidate.instantiations }),
  );
});
