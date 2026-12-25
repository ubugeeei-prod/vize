import { recordedSource } from "../../../.x/support/compat/content-mapper/reviewed-source.ts";
import { withSlotKeyPayloadExpected } from "./slot-key-payload-export-surface.ts";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "../../../cli/npm/vize/node_modules/typescript/lib/typescript.js";
import { withProvenComponentListenerKeysAdditionRemoved } from "./component-listener-keys-export-surface.ts";
import { withProvenExtraFallthroughKeysAdditionRemoved } from "./extra-fallthrough-keys-export-surface.ts";
import { withProvenInstancePropsAdditionRemoved } from "./instance-props-export-surface.ts";
import { withProvenSharedUsageContractsRemoved } from "./shared-usage-contracts-export-surface.ts";

export function publicSlotExportSurface(checker: ts.TypeChecker, source: ts.SourceFile) {
  const imported = source.statements.find(ts.isImportDeclaration);
  assert.ok(imported);
  const module = checker.getSymbolAtLocation(imported.moduleSpecifier);
  assert.ok(module);
  const symbols = checker.getExportsOfModule(module);
  assert.ok(symbols.length > 0);
  const exports = symbols.map((symbol) => {
    const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
    const declarations = target.declarations ?? [];
    return {
      name: symbol.name,
      type: (target.flags & ts.SymbolFlags.Type) !== 0,
      value: (target.flags & ts.SymbolFlags.Value) !== 0,
      namespace: (target.flags & ts.SymbolFlags.Namespace) !== 0,
      declarations: declarations.map((declaration) => {
        const parameters =
          ts.isTypeAliasDeclaration(declaration) ||
          ts.isInterfaceDeclaration(declaration) ||
          ts.isClassDeclaration(declaration) ||
          ts.isFunctionDeclaration(declaration)
            ? declaration.typeParameters
            : undefined;
        return {
          kind: ts.SyntaxKind[declaration.kind],
          parameters:
            parameters?.map((parameter) => ({
              name: parameter.name.text,
              constraint: parameter.constraint?.getText() ?? null,
              default: parameter.default?.getText() ?? null,
            })) ?? [],
          signatures: ts.isFunctionDeclaration(declaration)
            ? checker
                .getTypeOfSymbolAtLocation(target, declaration)
                .getCallSignatures()
                .map((signature) =>
                  checker.signatureToString(
                    signature,
                    declaration,
                    ts.TypeFormatFlags.NoTruncation,
                  ),
                )
            : [],
        };
      }),
    };
  });
  assert.equal(new Set(exports.map((entry) => entry.name)).size, exports.length);
  return { module: module.name, exports };
}

export type ExportSurface = ReturnType<typeof publicSlotExportSurface>;

/**
 * An exported type-parameter default that may differ from the frozen SDK. Each
 * entry names the export and parameter, both texts, and the oracle test that
 * evaluates the old and new defaults over its shape set (both
 * exactOptionalPropertyTypes modes and deferred generics) and requires
 * identical results. A bug fix instead needs an oracle for its corrected
 * inputs and preserved explicit overrides. Other textual changes still fail.
 */
export type ProvenDefaultChange = {
  exportName: string;
  parameter: string;
  before: string;
  after: string;
  oracle: string;
};

export const PROVEN_DEFAULT_CHANGES: readonly ProvenDefaultChange[] = [
  {
    exportName: "$ComponentRawProps",
    parameter: "__P",
    before:
      "$HasInstanceRawProps<C> extends true\n    ? $InstanceRawProps<C>\n    : $HasStaticRawProps<C> extends true\n      ? $StaticRawProps<C>\n      : $PublicProps<C>",
    after: "__raw.$ComponentRawProps<C>",
    oracle: "tests/tooling/content-mapper-wrapper-props-sdk.test.ts",
  },
];

const repositoryRoot = new URL("../../../", import.meta.url);

/** Replace each proven new default with its old text; refuse stale or unproven entries. */
function withProvenDefaultsRestored(
  actual: ExportSurface,
  changes: readonly ProvenDefaultChange[],
): ExportSurface {
  const exports = structuredClone(actual.exports);
  for (const change of changes) {
    const oracle = new URL(change.oracle, repositoryRoot);
    assert.ok(
      fs.existsSync(oracle) && fs.readFileSync(oracle, "utf8").includes(change.exportName),
      `${change.exportName}.${change.parameter}: oracle ${change.oracle} must exist and test it`,
    );
    const parameters = exports
      .find((entry) => entry.name === change.exportName)
      ?.declarations.flatMap((declaration) => declaration.parameters)
      .filter((parameter) => parameter.name === change.parameter);
    assert.equal(
      parameters?.length,
      1,
      `${change.exportName}.${change.parameter}: exactly one listed parameter`,
    );
    assert.equal(
      parameters![0]!.default,
      change.after,
      `${change.exportName}.${change.parameter}: the listed new default is current`,
    );
    parameters![0]!.default = change.before;
  }
  return { ...actual, exports };
}

function withProvenListenerAdditionRemoved(
  actual: ExportSurface,
  expected: ExportSurface,
): ExportSurface {
  const exports = structuredClone(actual.exports);
  const name = "$ListenerArgs";
  const expectedHasListener = expected.exports.some((entry) => entry.name === name);
  const index = exports.findIndex((entry) => entry.name === name);
  if (expectedHasListener || index < 0) return { ...actual, exports };
  const oracle = new URL(
    "tests/tooling/canon-listener-relations-equivalence.test.ts",
    repositoryRoot,
  );
  assert.ok(fs.existsSync(oracle) && fs.readFileSync(oracle, "utf8").includes(name));
  assert.deepEqual(exports[index], {
    name,
    type: true,
    value: false,
    namespace: false,
    declarations: [
      {
        kind: "TypeAliasDeclaration",
        parameters: [
          { name: "__P", constraint: null, default: null },
          { name: "__K", constraint: "string | number | symbol", default: null },
          { name: "__Raw", constraint: "string | number | symbol", default: "never" },
        ],
        signatures: [],
      },
    ],
  });
  exports.splice(index, 1);
  return { ...actual, exports };
}

/** `$PropValueOr` (#12431) is an addition; its oracle proves it equals the eager fallback. */
function withProvenPropValueOrAdditionRemoved(
  actual: ExportSurface,
  expected: ExportSurface,
): ExportSurface {
  const exports = structuredClone(actual.exports);
  const name = "$PropValueOr";
  const index = exports.findIndex((entry) => entry.name === name);
  if (expected.exports.some((entry) => entry.name === name) || index < 0)
    return { ...actual, exports };
  const oracle = new URL("tests/tooling/canon-prop-value-or-equivalence.test.ts", repositoryRoot);
  assert.ok(fs.existsSync(oracle) && fs.readFileSync(oracle, "utf8").includes(name));
  const parameter = (name: string, constraint: string | null, fallback: string | null) => ({
    name,
    constraint,
    default: fallback,
  });
  assert.deepEqual(exports[index], {
    name,
    type: true,
    value: false,
    namespace: false,
    declarations: [
      {
        kind: "TypeAliasDeclaration",
        parameters: [
          parameter("P", null, null),
          parameter("K", "PropertyKey", null),
          parameter("C", null, null),
          parameter("FK", "PropertyKey", "K"),
          parameter("__V", null, "P extends unknown ? (K extends keyof P ? P[K] : never) : never"),
        ],
        signatures: [],
      },
    ],
  });
  exports.splice(index, 1);
  return { ...actual, exports };
}

/** The shared template ref unwrap aliases (#12470) are additions with one type parameter each. */
function withProvenTemplateRefUnwrapAdditionsRemoved(
  actual: ExportSurface,
  expected: ExportSurface,
): ExportSurface {
  const exports = structuredClone(actual.exports);
  const oracle = recordedSource("crates/vize_canon/src/virtual_ts/tests/template_ref_unwrap.rs");
  for (const name of ["$TemplateRefUnwrap", "$TemplateRefUnwrapNarrowed"]) {
    const index = exports.findIndex((entry) => entry.name === name);
    if (expected.exports.some((entry) => entry.name === name) || index < 0) continue;
    assert.ok(fs.existsSync(oracle) && fs.readFileSync(oracle, "utf8").includes(name));
    assert.deepEqual(exports[index], {
      name,
      type: true,
      value: false,
      namespace: false,
      declarations: [
        {
          kind: "TypeAliasDeclaration",
          parameters: [{ name: "T", constraint: null, default: null }],
          signatures: [],
        },
      ],
    });
    exports.splice(index, 1);
  }
  return { ...actual, exports };
}

/** The shared per-usage helpers are additions; their oracle proves each equals its inline form. */
function withProvenUsageHelperAdditionsRemoved(
  actual: ExportSurface,
  expected: ExportSurface,
): ExportSurface {
  const exports = structuredClone(actual.exports);
  const oracle = new URL("tests/tooling/canon-usage-helpers-equivalence.test.ts", repositoryRoot);
  for (const name of [
    "$UsageProps",
    "$UsageRequiredFallthrough",
    "$UsageLibrary",
    "$UsagePropsBox",
    "$UsageEmitPropsBox",
    "$UsageNativeFallthroughBox",
  ]) {
    const index = exports.findIndex((entry) => entry.name === name);
    if (expected.exports.some((entry) => entry.name === name) || index < 0) continue;
    assert.ok(fs.existsSync(oracle) && fs.readFileSync(oracle, "utf8").includes(name));
    assert.deepEqual(exports[index], {
      name,
      type: true,
      value: false,
      namespace: false,
      declarations: [
        {
          kind: "TypeAliasDeclaration",
          parameters: [{ name: "C", constraint: null, default: null }],
          signatures: [],
        },
      ],
    });
    exports.splice(index, 1);
  }
  return { ...actual, exports };
}

/** `$ListenerContract` is new; its oracle proves it equals the alias chain. */
function withProvenListenerContractRemoved(
  actual: ExportSurface,
  expected: ExportSurface,
): ExportSurface {
  const exports = structuredClone(actual.exports);
  const name = "$ListenerContract";
  const index = exports.findIndex((entry) => entry.name === name);
  if (expected.exports.some((entry) => entry.name === name) || index < 0)
    return { ...actual, exports };
  const oracle = new URL(
    "tests/tooling/canon-listener-contract-equivalence.test.ts",
    repositoryRoot,
  );
  assert.ok(fs.existsSync(oracle) && fs.readFileSync(oracle, "utf8").includes(name));
  const unconstrained = (parameter: string) => ({
    name: parameter,
    constraint: null,
    default: null,
  });
  const key = (parameter: string) => ({
    name: parameter,
    constraint: "string | number | symbol",
    default: null,
  });
  assert.deepEqual(exports[index], {
    name,
    type: true,
    value: false,
    namespace: false,
    declarations: [
      {
        kind: "TypeAliasDeclaration",
        parameters: [
          ...["__L", "__PB", "__EB", "__FB"].map(unconstrained),
          key("__K"),
          key("__Raw"),
          ...["__Inferred", "__Loose"].map(unconstrained),
        ],
        signatures: [],
      },
    ],
  });
  exports.splice(index, 1);
  return { ...actual, exports };
}

/**
 * The closed-SFC listener helpers are additions; the emit gate oracle proves the
 * gate that names them keeps the direct call's type.
 */
function withProvenClosedEmitAdditionsRemoved(
  actual: ExportSurface,
  expected: ExportSurface,
): ExportSurface {
  const exports = structuredClone(actual.exports);
  const oracle = new URL("tests/tooling/canon-emit-props-gate-equivalence.test.ts", repositoryRoot);
  const component = { name: "C", constraint: null, default: null };
  for (const [name, parameters] of [
    // The defaulted second parameter is the whole type the union check compares each member with.
    ["$ClosedEmit", [component, { name: "A", constraint: null, default: "C" }]],
    ["$ClosedEmitFactory", [{ name: "E", constraint: null, default: null }]],
  ] as const) {
    const index = exports.findIndex((entry) => entry.name === name);
    if (expected.exports.some((entry) => entry.name === name) || index < 0) continue;
    assert.ok(fs.existsSync(oracle) && fs.readFileSync(oracle, "utf8").includes(name));
    assert.deepEqual(exports[index], {
      name,
      type: true,
      value: false,
      namespace: false,
      declarations: [{ kind: "TypeAliasDeclaration", parameters, signatures: [] }],
    });
    exports.splice(index, 1);
  }
  return { ...actual, exports };
}

/**
 * The fallthrough source check and the shared emit gate are additions; their
 * oracles prove the helpers that name them equal the forms they replace.
 */
function withProvenUsageGateAdditionsRemoved(
  actual: ExportSurface,
  expected: ExportSurface,
): ExportSurface {
  const exports = structuredClone(actual.exports);
  const param = (name: string) => ({ name, constraint: null, default: null });
  for (const [oracle, name, parameters] of [
    ["canon-usage-helpers-equivalence", "$FallthroughSourceAdmitsEmpty", [param("C")]],
    ["canon-emit-props-gate-equivalence", "$EmitGateResolver", [param("L"), param("C")]],
    ["canon-emit-props-gate-equivalence", "$EmitGateInput", [param("L"), param("C"), param("F")]],
  ] as const) {
    const index = exports.findIndex((entry) => entry.name === name);
    if (expected.exports.some((entry) => entry.name === name) || index < 0) continue;
    const file = new URL(`tests/tooling/${oracle}.test.ts`, repositoryRoot);
    assert.ok(fs.existsSync(file) && fs.readFileSync(file, "utf8").includes(name.slice(1)));
    assert.deepEqual(exports[index], {
      name,
      type: true,
      value: false,
      namespace: false,
      declarations: [{ kind: "TypeAliasDeclaration", parameters, signatures: [] }],
    });
    exports.splice(index, 1);
  }
  return { ...actual, exports };
}

/** The shared template-ref registry targets are additions; their oracle proves each is the per-file declaration. */
function withProvenTemplateRefTargetAdditionsRemoved(
  actual: ExportSurface,
  expected: ExportSurface,
): ExportSurface {
  const exports = structuredClone(actual.exports);
  const oracle = new URL("tests/tooling/canon-template-ref-targets-sdk.test.ts", repositoryRoot);
  const parameter = (
    name: string,
    constraint: string | null = null,
    fallback: string | null = null,
  ) => ({
    name,
    constraint,
    default: fallback,
  });
  for (const [name, parameters] of [
    ["$DomElement", [parameter("T", "string"), parameter("S", "boolean", "false")]],
    ["$TemplateComponentRef", [parameter("C")]],
    ["$RefInstanceFactory", [parameter("C")]],
    ["$TemplateRefInstance", [parameter("T"), parameter("K", "keyof T"), parameter("C")]],
  ] as const) {
    const index = exports.findIndex((entry) => entry.name === name);
    if (expected.exports.some((entry) => entry.name === name) || index < 0) continue;
    assert.ok(fs.existsSync(oracle) && fs.readFileSync(oracle, "utf8").includes(name));
    assert.deepEqual(exports[index], {
      name,
      type: true,
      value: false,
      namespace: false,
      declarations: [{ kind: "TypeAliasDeclaration", parameters, signatures: [] }],
    });
    exports.splice(index, 1);
  }
  return { ...actual, exports };
}

/** #13239's distributive slot callback reader is an addition; the registered-provider oracle reads it in every entry. */
function withProvenSlotCallbackAdditionRemoved(
  actual: ExportSurface,
  expected: ExportSurface,
): ExportSurface {
  const exports = structuredClone(actual.exports);
  const name = "$SlotCallbackProps";
  const index = exports.findIndex((entry) => entry.name === name);
  if (expected.exports.some((entry) => entry.name === name) || index < 0)
    return { ...actual, exports };
  const oracle = new URL("tests/tooling/canon-registered-slot-provider.test.ts", repositoryRoot);
  assert.ok(fs.existsSync(oracle) && fs.readFileSync(oracle, "utf8").includes(name));
  assert.deepEqual(exports[index], {
    name,
    type: true,
    value: false,
    namespace: false,
    declarations: [
      {
        kind: "TypeAliasDeclaration",
        parameters: [{ name: "F", constraint: null, default: null }],
        signatures: [],
      },
    ],
  });
  exports.splice(index, 1);
  return { ...actual, exports };
}

export function assertPublicSlotExportSurface(
  actual: ExportSurface,
  expected: ExportSurface,
  changes: readonly ProvenDefaultChange[] = PROVEN_DEFAULT_CHANGES,
) {
  expected = withSlotKeyPayloadExpected(actual, expected);
  // Keep the complete original order in receipts. Module member lookup is by
  // name; compare every member's type/value/namespace role and full arity.
  // Only listed, oracle-proven defaults may differ; their old text must match.
  assert.deepEqual(
    Object.fromEntries(
      withProvenDefaultsRestored(
        withProvenTemplateRefTargetAdditionsRemoved(
          withProvenUsageGateAdditionsRemoved(
            withProvenClosedEmitAdditionsRemoved(
              withProvenUsageHelperAdditionsRemoved(
                withProvenTemplateRefUnwrapAdditionsRemoved(
                  withProvenPropValueOrAdditionRemoved(
                    withProvenListenerAdditionRemoved(
                      withProvenListenerContractRemoved(
                        withProvenSlotCallbackAdditionRemoved(
                          withProvenInstancePropsAdditionRemoved(
                            withProvenExtraFallthroughKeysAdditionRemoved(
                              withProvenComponentListenerKeysAdditionRemoved(
                                withProvenSharedUsageContractsRemoved(actual, expected),
                                expected,
                              ),
                              expected,
                            ),
                            expected,
                          ),
                          expected,
                        ),
                        expected,
                      ),
                      expected,
                    ),
                    expected,
                  ),
                  expected,
                ),
                expected,
              ),
              expected,
            ),
            expected,
          ),
          expected,
        ),
        changes,
      ).exports.map((entry) => [entry.name, entry]),
    ),
    Object.fromEntries(expected.exports.map((entry) => [entry.name, entry])),
    "all former implicit and explicit entry exports retain their kinds and parameters",
  );
}
