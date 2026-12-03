import { createHash } from "node:crypto";
import { cacheNames, fixtures } from "./fixtures.ts";
import {additionalOriginalTypeTests,nativeGraphTests,admittedDeclarationTests} from "./source-world-tests.ts";
export type Lane = "baseline" | "candidate";
export const source = {
  baseline: {
    head: "609a688ae09c01a52a3c2ffa22c2acef742691d1",
    tree: "f3acb5eab85933160eafb049f044261ac3e4e519",
  },
  candidate: {
    head: "800927d4baeb51c7fbc337afb59e14398ef8d5b2",
    tree: "c324ebf432a64fd277c85252371872a5b045275e",
  },
} as const;
export const patchSha256 = "4a811a711f0c361612e8529501fc7678f9e2857774a82ff4c0cd7f0158923d7f";
export const diffArgv = [
  "-c",
  "core.quotePath=true",
  "-c",
  "core.abbrev=40",
  "-c",
  "diff.renames=true",
  "diff",
  "--binary",
  "--full-index",
  "--find-renames=50%",
  "--no-ext-diff",
  "--no-textconv",
  "--diff-algorithm=myers",
  "--indent-heuristic",
  "--src-prefix=a/",
  "--dst-prefix=b/",
  source.baseline.head,
  source.candidate.head,
] as const;
const baselineLocks: Readonly<Record<string, string>> = {
  "Cargo.lock": "422e9a586fb8a251840acdd6dc951151cd67a927b332989f9a90c3f137f80941",
  "crates/vize_incremental/providers/graph/Cargo.lock":
    "0e8634f13a4e6fa0d9b674df546b8bd159256364f4e33b63fd76f20ef4eab282",
  "editors/zed/Cargo.lock": "8784f940e1f58e82e76e82efb46d40b5fcc92bf758a20c1ef1f2d13c1cf6c726",
  "tests/formal/creusot/Cargo.lock":
    "f94b15b96fc013efdac865255d8f35064ba2d5d255e3a010610d8bc5d777a274",
};
export const locks: Readonly<Record<Lane, Readonly<Record<string, string>>>> = {
  baseline: baselineLocks,
  candidate: {
    ...baselineLocks,
    "Cargo.lock": "9267ca6e86f728b225846ed624fedc00bbf7c212dbd1854431448c9cd4847a05",
    "crates/vize_incremental/providers/graph/Cargo.lock":
      "362ea01ad7948be25ff8abd1fe0af15e9ead6aeccf11612b4b82f1c2f396b5ab",
  },
};
export const creusotPin = {
  repository: "creusot-rs/creusot",
  rev: "65349025c67e69fcd7479f1f420fa5904f69bc27",
  wrapperSha256: "b4bdf19b4c3abbdeb51a3b22bdce58d2e517bdc78f01349fcb2497d5c0bdb2e6",
} as const;
export const metadataContexts = [
  { id: "root", manifest: "Cargo.toml", packages: 497 },
  { id: "graph", manifest: "crates/vize_incremental/providers/graph/Cargo.toml", packages: 203 },
  { id: "zed", manifest: "editors/zed/Cargo.toml", packages: 86 },
  { id: "creusot", manifest: "tests/formal/creusot/Cargo.toml", packages: 44 },
] as const;
export function buildFeatures(lane:Lane):string[]{return ["script-binding-products",...(lane==="candidate"?["original-type-snapshot"]:[])];}
export function buildArgv(lane:Lane):string[]{return ["build","--locked","--profile","ci","-p","vize_atelier_sfc","--features",buildFeatures(lane).join(","),"--example","native_script_facts_observer","--message-format=json-render-diagnostics"];}
export function featureMetadataArgv(lane:Lane):string[]{return ["metadata","--locked","--format-version","1","--features",buildFeatures(lane).map(feature=>"vize_atelier_sfc/"+feature).join(",")];}
export const selectedFeatureGraphs={
 baseline:{
  vize_atelier_sfc:["default","native","script-binding-products","ssr-production-comparison"],
  vize_l1_to_l2:["ir-views"],
  vize_l1:["authored-script-queries","diagnostic-edit-selection","ir-views","program-snapshot"],
  vize_l2:["composed-template-analysis","ir-views","script-declaration-queries"],
  vize_croquis:["observed-script-effects"],
 },
 candidate:{
  vize_atelier_sfc:["default","native","original-type-snapshot","script-binding-products","ssr-production-comparison"],
  vize_l1_to_l2:["ir-views","original-type-contracts","script-effect-queries"],
  vize_l1:["authored-script-queries","diagnostic-edit-selection","ir-views","program-snapshot"],
  vize_l2:["composed-template-analysis","ir-views","script-declaration-queries","script-effect-queries"],
  vize_croquis:[],
 },
} as const;
export function validateFeatureMetadata(value:unknown,lane:Lane){
 const counts=validateMetadata(value,497),metadata=record(value,"complete owning feature metadata");
 const packages=array(metadata.packages,"all packages").map(value=>record(value,"package")),nodes=array(record(metadata.resolve,"full resolver").nodes,"all resolver nodes").map(value=>record(value,"node"));
 for(const [name,features]of Object.entries(selectedFeatureGraphs[lane])){
  const matches=packages.filter(row=>row.name===name);equal(matches.length,1,"one actual owning package "+name);const pkg=matches[0];invariant(pkg!==undefined,"owning package absent");equal(pkg.version,"0.474.0","actual owning version");
  const matchesNode=nodes.filter(row=>row.id===pkg.id);equal(matchesNode.length,1,"one owning feature node "+name);const node=matchesNode[0];invariant(node!==undefined,"owning node absent");equal(node.features,features,"full actual enabled owning features "+name);
  const edges=record(pkg.features,"actual declared feature edges");
  if(name==="vize_atelier_sfc"){
   equal(edges["script-binding-products"],lane==="baseline"?["vize_croquis/observed-script-effects","vize_l2/script-declaration-queries"]:["vize_l1_to_l2/script-effect-queries"],"actual selected compiler producer edge");
   if(lane==="candidate")equal(edges["original-type-snapshot"],["vize_l1_to_l2/original-type-contracts"],"actual native snapshot producer edge");
  }
  if(lane==="candidate"&&name==="vize_l1_to_l2"){
   equal(edges["original-type-contracts"],["vize_l1/authored-script-queries"],"actual original AST declaration owner feature");equal(edges["script-effect-queries"],["vize_l2/script-effect-queries"],"actual neutral effect feature edge");
  }
 }
 return{...counts,ownerFeatures:selectedFeatureGraphs[lane]};
}
export function metadataCommands(): { id: string; argv: string[]; packages: number }[] {
  return metadataContexts.map((context) => ({
    id: context.id,
    packages: context.packages,
    argv: [
      ...(context.id === "creusot"
        ? ["--config", 'patch.crates-io.creusot-std.path="@creusot-std"']
        : []),
      "metadata",
      "--locked",
      "--manifest-path",
      context.manifest,
      "--format-version",
      "1",
    ],
  }));
}
export interface MetadataCounts {
  packages: number;
  resolverNodes: number;
  pinProjectLiteVersions: string[];
}
export function validateMetadata(value: unknown, expectedPackages: number): MetadataCounts {
  const metadata = record(value, "full Cargo metadata");
  invariant(metadata.version === 1, "Cargo metadata format changed");
  const packages = array(metadata.packages, "resolved packages").map((value) =>
    record(value, "package"),
  );
  invariant(
    packages.length === expectedPackages && expectedPackages > 0,
    "full package count changed",
  );
  const packageIds = packages.map((row) => string(row.id, "package id"));
  invariant(
    new Set(packageIds).size === packageIds.length && packageIds.every((id) => id.length > 0),
    "missing or duplicate package IDs",
  );
  for (const row of packages) {
    invariant(
      string(row.name, "package name").length > 0 &&
        string(row.version, "package version").length > 0,
      "package identity incomplete",
    );
  }
  const graph = record(metadata.resolve, "full resolver graph required; --no-deps is insufficient");
  const nodes = array(graph.nodes, "resolver nodes").map((value) => record(value, "resolver node"));
  invariant(nodes.length === expectedPackages, "full resolver node count changed");
  const nodeIds = nodes.map((row) => string(row.id, "resolver node id"));
  equal([...nodeIds].sort(), [...packageIds].sort(), "package/resolver identities differ");
  const members = names(metadata.workspace_members, "workspace members");
  invariant(
    members.length > 0 && members.every((id) => packageIds.includes(id)),
    "workspace members missing from full resolution",
  );
  const pins = packages
    .filter((row) => row.name === "pin-project-lite")
    .map((row) => string(row.version, "pin-project-lite version"));
  equal(pins, ["0.2.19"], "unsafe/duplicate pin-project-lite selection");
  return { packages: packages.length, resolverNodes: nodes.length, pinProjectLiteVersions: pins };
}
export function invariant(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
export function record(value: unknown, name: string): Record<string, unknown> {
  invariant(isRecord(value), `${name}: object required`);
  return value;
}
export function array(value: unknown, name: string): unknown[] {
  invariant(Array.isArray(value), `${name}: array required`);
  const result: unknown[] = [];
  for (const item of value) result.push(item);
  return result;
}
export function string(value: unknown, name: string): string {
  invariant(typeof value === "string", `${name}: string required`);
  return value;
}
export function natural(value: unknown, name: string): number {
  invariant(
    typeof value === "number" && Number.isSafeInteger(value) && value >= 0,
    `${name}: natural integer required`,
  );
  return value;
}
export function equal(actual: unknown, expected: unknown, message: string): void {
  invariant(JSON.stringify(actual) === JSON.stringify(expected), message);
}
export function sha(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}
export function utf8(bytes: Uint8Array): string {
  invariant(!(bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf), "unexpected UTF-8 BOM");
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
}
export function json(bytes: Uint8Array): unknown {
  return JSON.parse(utf8(bytes));
}
export function names(value: unknown, label: string): string[] {
  return array(value, label).map((row) => string(row, label));
}
export function requireExit(status: unknown): void {
  const row = record(status, "status");
  invariant(
    row.exitCode === 0 && row.signal === null && row.spawnError === null,
    "subprocess failed; raw streams retained",
  );
}
export interface Counts {
  cases: number;
  complete: number;
  syntax: number;
  external: number;
  container: number;
  programs: number;
  declarations: number;
  edges: number;
  diagnostics: number;
  cache: number;
  cacheSnapshots: number;
  compileSuccess: number;
  compileFailure: number;
  typeWorlds: number;
  typeLookups: number;
  typeImportLookups: number;
  typeProperties: number;
  typeEvents: number;
}
export function requireFullObservationEquality(left: Uint8Array, right: Uint8Array): Counts {
  const counts = validateObservation(json(left));
  validateObservation(json(right));
  invariant(
    Buffer.from(left).equals(Buffer.from(right)),
    "complete original facts, Programs, diagnostics, compiler output or cache snapshots diverged",
  );
  return counts;
}
export function validateObservation(value: unknown): Counts {
  const report = record(value, "observation report");
  invariant(
    report.schema === "vize.native-script-facts-observation.v1",
    "wrong observation schema",
  );
  const observations = array(report.observations, "observations");
  equal(
    observations.map((value) => record(value, "observation").name),
    fixtures.map((fixture) => fixture.name),
    "ordered fixture names differ",
  );
  invariant(
    observations.length === 48 && new Set(fixtures.map((fixture) => fixture.name)).size === 48,
    "fixture count or uniqueness changed",
  );
  const counts: Counts = {
    cases: 48,
    complete: 0,
    syntax: 0,
    external: 0,
    container: 0,
    programs: 0,
    declarations: 0,
    edges: 0,
    diagnostics: 0,
    cache: 0,
    cacheSnapshots: 0,
    compileSuccess: 0,
    compileFailure: 0,
    typeWorlds: 0,
    typeLookups: 0,
    typeImportLookups: 0,
    typeProperties: 0,
    typeEvents: 0,
  };
  for (const [index, value] of observations.entries()) {
    const fixture = fixtures[index];
    invariant(fixture !== undefined, "missing fixture");
    const row = record(value, fixture.name);
    invariant(
      row.name === fixture.name &&
        row.source === fixture.source &&
        row.expected === fixture.expected,
      "fixture source/expected custody changed",
    );
    const products = record(row.products, "products");
    const programs = array(row.programs, "programs");
    if (fixture.expected === "container") {
      invariant(
        row.containerStatus === "refused" &&
          string(row.containerDiagnostics, "container diagnostics").length > 0 &&
          programs.length === 0 &&
          products.status === "container" &&
          row.compile === null,
        "container refusal changed",
      );
      counts.container++;
      continue;
    }
    invariant(
      row.containerStatus === "complete" && row.containerDiagnostics === null,
      "unexpected container refusal",
    );
    const roles = programs.map((value) => record(value, "program").role);
    invariant(
      roles.every((role) => role === "ordinary" || role === "setup") &&
        new Set(roles).size === roles.length &&
        !(roles[0] === "setup" && roles.length === 2),
      "role order/identity changed",
    );
    for (const value of programs) {
      const program = record(value, "program");
      const text = string(program.source, "program source");
      const start = natural(program.start, "program start"),
        end = natural(program.end, "program end");
      invariant(
        end - start === Buffer.byteLength(text) &&
          Buffer.from(fixture.source).subarray(start, end).equals(Buffer.from(text)),
        "original source frame changed",
      );
      invariant(typeof program.panicked === "boolean", "parse panicked boolean missing");
      string(program.requestedProfile, "requested profile");
      string(program.programProfile, "resolved profile");
      const diagnostics = natural(program.diagnosticsCount, "diagnostics count");
      counts.diagnostics += diagnostics;
      natural(program.statements, "statement count");
      invariant(
        string(program.fullProgram, "full Program").length > 0 &&
          string(program.fullDiagnostics, "full diagnostics").length > 0,
        "full syntax snapshot missing",
      );
      const declarations = array(program.declarations, "declarations");
      if (program.panicked || diagnostics > 0)
        invariant(
          declarations.length === 0 && program.declarationStatus !== "complete",
          "recovered Program published declarations",
        );
      else invariant(program.declarationStatus === "complete", "clean Program lost declarations");
      for (const value of declarations) {
        const declaration = record(value, "declaration");
        const from = natural(declaration.start, "declaration start"),
          to = natural(declaration.end, "declaration end");
        invariant(
          from >= start && to >= from && to <= end,
          "declaration range outside original role",
        );
        invariant(
          Buffer.from(fixture.source)
            .subarray(from, to)
            .equals(Buffer.from(string(declaration.source, "declaration source"))),
          "raw declaration bytes changed",
        );
        for (const key of ["name", "kind", "export"])
          invariant(string(declaration[key], key).length > 0, "declaration vocabulary empty");
      }
      counts.programs++;
      counts.declarations += declarations.length;
    }
    if (fixture.expected === "complete") {
      invariant(
        products.status === "complete" && products.refusal === null,
        `expected complete products: ${fixture.name}`,
      );
      for (const role of ["ordinary", "setup"]) {
        const rows = names(products[role], role);
        equal(rows, [...rows].sort(), "shadow sets not canonically serialized");
        invariant(new Set(rows).size === rows.length, "duplicate shadow set name");
      }
      const edges = array(products.edges, "edges");
      for (const value of edges) {
        const edge = record(value, "edge");
        invariant(
          string(edge.from, "edge.from").length > 0 && string(edge.to, "edge.to").length > 0,
          "empty edge",
        );
      }
      const summary = record(products.summary, "effect summary");
      invariant(
        natural(summary.edgeCount, "edge count") === edges.length,
        "full ordered edge count differs",
      );
      for (const key of ["nodeCount", "cycleCount", "cycleNodeCount"]) natural(summary[key], key);
      if (products.cycle !== null)
        invariant(names(products.cycle, "cycle").length >= 2, "incomplete cycle");
      counts.complete++;
      counts.edges += edges.length;
    } else {
      invariant(products.status === "refused", `expected typed refusal: ${fixture.name}`);
      const refusal = string(products.refusal, "typed refusal");
      if (fixture.expected === "syntax") {
        invariant(
          /^Effect\(Syntax\((?:Recovered|Panicked)\)\)$/.test(refusal) &&
            programs.some((value) => {
              const row = record(value, "program");
              return row.panicked === true || natural(row.diagnosticsCount, "diagnostics") > 0;
            }),
          "syntax refusal missing complete parser recovery",
        );
        counts.syntax++;
      } else {
        invariant(refusal === "ExternalScript", "external-script refusal changed");
        counts.external++;
      }
      invariant(
        array(products.edges, "refused edges").length === 0 &&
          products.summary === null &&
          products.cycle === null,
        "refusal published an effect product",
      );
    }
    const compilation = record(row.compile, "complete compiler result");
    equal(
      Object.keys(compilation),
      Object.hasOwn(compilation, "Ok") ? ["Ok"] : ["Err"],
      "compiler result envelope changed",
    );
    if (Object.hasOwn(compilation, "Ok")) {
      const compiled = record(compilation.Ok, "compiled SFC");
      string(compiled.code, "compiled JavaScript");
      array(compiled.errors, "compile errors");
      array(compiled.warnings, "compile warnings");
      counts.compileSuccess++;
    } else {
      invariant(compilation.Err !== null, "compile failure payload missing");
      counts.compileFailure++;
    }
  }
  equal(
    [counts.complete, counts.syntax, counts.external, counts.container],
    [40, 4, 2, 2],
    "observation outcome partition changed",
  );
  invariant(
    counts.programs > 0 &&
      counts.declarations > 0 &&
      counts.edges > 0 &&
      counts.diagnostics > 0 &&
      counts.compileSuccess > 0 &&
      counts.compileFailure > 0,
    "mandatory positive syntax/fact/compiler witnesses absent",
  );
  const cache = array(report.cache, "cache custody");
  equal(
    cache.map((value) => record(value, "cache").name),
    [...cacheNames],
    "native cache witness names/order changed",
  );
  for (const value of cache) {
    const row = record(value, "cache witness");
    invariant(row.passed === true, "native cache custody failed");
    const snapshots = names(row.fullPrograms, "cache full Programs");
    invariant(
      snapshots.length > 0 && snapshots.every((snapshot) => snapshot.length > 0),
      "native cache snapshots missing",
    );
    counts.cache++;
    counts.cacheSnapshots += snapshots.length;
  }
  invariant(
    counts.cache === 8 && counts.cacheSnapshots === 23,
    "native cache positive counts changed",
  );
  Object.assign(counts, validateTypeWorld(report.typeWorld));
  return counts;
}
export const typeWorldNames = [
  "nominal",
  "missing-star",
  "duplicate-star",
  "ambiguous-star",
  "cycle",
  "incomplete",
  "mutable-facade",
  "unsupported-merge",
] as const;
export const typeQueryNames = [
  "Public",
  "Api.Exported",
  "Api.PrivateName",
  "Api.Loop",
  "Local",
  "Generic",
  "Missing",
  "Merged",
] as const;
export const typePropertyExpressions = [
  "Public",
  "Partial<Public>",
  "Required<Public>",
  "Readonly<Public>",
  "Pick<Public, 'value' | 'inherited'>",
  "Omit<Public, 'value'>",
  "Local | { common: string }",
  "{ get skipped(): string; set skipped(value: string); footer(props: { count: number }): unknown; 'quoted-key'?: string }",
] as const;
export const typeEventExpressions = ["Events", "PartialEvents", "{ (e: 'inline'): void }"] as const;
export function validateTypeWorld(
  value: unknown,
): Pick<
  Counts,
  "typeWorlds" | "typeLookups" | "typeImportLookups" | "typeProperties" | "typeEvents"
> {
  const worlds = array(value, "whole public type-world observations").map((row) =>
    record(row, "type-world"),
  );
  equal(
    worlds.map((row) => row.name),
    typeWorldNames,
    "ordered world cases changed",
  );
  const counts = {
    typeWorlds: worlds.length,
    typeLookups: 0,
    typeImportLookups: 0,
    typeProperties: 0,
    typeEvents: 0,
  };
  for (const world of worlds) {
    invariant(
      world.rootModule === "root" && world.sharedBeforeMutation === true,
      "public two-field facade/shared Arc row identity changed",
    );
    invariant(
      string(world.initialLookup, "initial public lookup").startsWith(
        world.name === "incomplete" ? "Unknown(" : "Found(",
      ),
      "initial named import/completion identity absent",
    );
    invariant(
      string(world.retainedDeclaration, "retained row").startsWith("Some(TypeDeclaration {"),
      "retained immutable row lost after facade mutation",
    );
    const modules = array(world.modules, "full module rows").map((row) => record(row, "module"));
    equal(
      modules.map((row) => row.name),
      ["api", "barrel", "duplicate", "root"],
      "full module identity/order changed",
    );
    for (const module of modules) {
      invariant(typeof module.complete === "boolean", "missing module completion state");
      for (const key of [
        "declarations",
        "unsupportedContracts",
        "imports",
        "exports",
        "directImports",
      ]) {
        const rows = array(module[key], `module ${key}`).map((row) => record(row, key));
        const rowNames = rows.map((row) => string(row.name, "row name"));
        equal(rowNames, [...rowNames].sort(), "module row serialization is not explicitly ordered");
        invariant(new Set(rowNames).size === rowNames.length, "duplicate module rows");
        for (const row of rows)
          invariant(string(row.fullRow, "whole module row").length > 0, "truncated module row");
      }
      names(module.unsupportedDeclarations, "unsupported names");
      invariant(
        string(module.starExports, "whole ordered stars").length > 0,
        "ordered reexports absent",
      );
    }
    const queries = array(world.queries, "type lookups").map((row) => record(row, "type lookup"));
    equal(
      queries.map((row) => row.name),
      typeQueryNames,
      "ordered lookup inputs changed",
    );
    for (const query of queries) {
      const lookup = string(query.fullLookup, "whole lookup");
      invariant(lookup.startsWith("Found(") || lookup.startsWith("Unknown("), "type lookup absent");
      invariant(
        query.fullDeclaration === null ||
          string(query.fullDeclaration, "whole declaration").length > 0,
        "declaration observation absent",
      );
      invariant(
        query.unknownContract === null ||
          names(query.unknownContract, "whole ordered unsupported contracts").length > 0,
        "unsupported contract observation absent",
      );
    }
    if (world.name === "mutable-facade")
      invariant(
        string(queries[0]?.fullLookup, "mutated lookup").startsWith("Unknown("),
        "mutable facade reused stale native authority",
      );
    const imports = array(world.imports, "type import lookups").map((row) =>
      record(row, "import lookup"),
    );
    equal(
      imports.map((row) => [row.specifier, row.name]),
      [
        ["api", "PrivateName"],
        ["api", "Events"],
        ["missing", "Missing"],
        ["api", "Unbound"],
      ],
      "ordered direct-import inputs changed",
    );
    for (const query of imports)
      invariant(
        /^(Found|Unknown)\(/.test(string(query.fullLookup, "whole import lookup")),
        "whole import lookup absent",
      );
    const properties = array(world.properties, "property results").map((row) =>
      record(row, "property result"),
    );
    equal(
      properties.map((row) => row.expression),
      typePropertyExpressions,
      "ordered whole property inputs changed",
    );
    for (const row of properties)
      invariant(
        string(row.fullResult, "whole property result").startsWith("ScopedTypeProperties {"),
        "full property result absent",
      );
    const events = array(world.events, "event results").map((row) => record(row, "event result"));
    equal(
      events.map((row) => row.expression),
      typeEventExpressions,
      "ordered whole event inputs changed",
    );
    for (const row of events)
      invariant(
        string(row.fullResult, "whole event result").startsWith("ScopedTypeEvents {"),
        "full event result absent",
      );
    counts.typeLookups += queries.length;
    counts.typeImportLookups += imports.length;
    counts.typeProperties += properties.length;
    counts.typeEvents += events.length;
  }
  equal(
    counts,
    { typeWorlds: 8, typeLookups: 64, typeImportLookups: 32, typeProperties: 64, typeEvents: 24 },
    "positive whole type-result counts changed",
  );
  return counts;
}
export interface TestCommand {
  readonly id: string;
  readonly argv: readonly string[];
  readonly tests: readonly string[];
}
const cacheTests = [
  "a_handle_parses_equal_text_and_dialect_once",
  "a_shared_parse_matches_a_private_one",
  "without_a_handle_every_read_parses_privately_and_handles_share_nothing",
  "a_ts_or_tsx_extension_shares_the_dialect_parse_and_others_stay_apart",
  "a_module_goal_reuses_the_unambiguous_parse_only_where_they_are_identical",
  "a_lent_parse_stays_readable_while_the_handle_grows",
  "a_kept_parse_outlives_its_handle",
  "a_reader_of_one_parse_can_start_another_inside_its_callback",
];
const graphTests = [
  "detects_two_node_cycle",
  "no_cycle_in_dag",
  "add_edge_is_idempotent",
  "summary_counts_each_cyclic_component_and_self_loop",
  "summary_merge_is_order_independent_and_saturating",
];
export function commands(lane: Lane): TestCommand[] {
  function command(
    id: string,
    pkg: string,
    filter: string,
    tests: string[],
    features: string[] = [],
    exact = false,
  ): TestCommand {
    return {
      id,
      argv: [
        "test",
        "--locked",
        "--profile",
        "ci",
        "-p",
        pkg,
        ...features.flatMap((feature) => ["--features", feature]),
        "--lib",
        filter,
        "--",
        ...(exact ? ["--exact"] : []),
        "--test-threads=1",
        "--show-output",
      ],
      tests,
    };
  }
  const cachePrefix =
    lane === "baseline" ? "script_parser::shared::tests::" : "embed::shared_program::tests::";
  const graphPrefix =
    lane === "baseline" ? "effect_graph::tests::" : "analysis::effect_graph::tests::";
  const result = [
    command(
      "cache-custody",
      lane === "baseline" ? "vize_croquis" : "vize_l1",
      cachePrefix,
      cacheTests.map((name) => cachePrefix + name),
    ),
    command(
      "graph-model",
      lane === "baseline" ? "vize_croquis" : "vize_l2",
      graphPrefix,
      graphTests.map((name) => graphPrefix + name),
    ),
    command(
      "declaration-query",
      "vize_l2",
      "query::script::tests::",
      [
        "ordered_direct_names_keep_forms_raw_spans_and_declaration_merging",
        "parser_recovery_cannot_publish_an_earlier_declaration",
      ].map((name) => "query::script::tests::" + name),
      ["script-declaration-queries"],
    ),
    command(
      "prop-contract",
      "vize_atelier_sfc",
      "script::context::props::tests::",
      [
        "resolve_type_prop_names_keeps_union_members_nested",
        "resolve_type_props_preserves_types_requiredness_and_quoted_names",
        "runtime_props_only_register_top_level_ast_keys",
      ].map((name) => "script::context::props::tests::" + name),
      ["script-binding-products"],
    ),
  ];
  for (const name of [
    "role_inheritance_shadowing_and_reactive_cycles_match_the_public_graph",
    "different_bytes_profiles_and_overlapping_scripts_refuse",
    "owned_descriptors_reuse_their_original_frame_and_external_scripts_refuse",
  ]) {
    const filter = "compile_script::binding_products::tests::" + name;
    result.push(
      command(
        "bindings-" + result.length,
        "vize_atelier_sfc",
        filter,
        [filter],
        ["script-binding-products"],
        true,
      ),
    );
  }
  if (lane === "candidate")
    result.push(
      command(
        "native-effect-facts",
        "vize_l1_to_l2",
        "script_effects::tests::",
        [
          "original_roles_keep_ordered_edges_and_declaration_coordinates_in_every_grammar",
          "setup_shadowing_replaces_ordinary_sources_and_aliases_without_reordering_edges",
          "hoisted_scope_and_first_argument_reads_match_the_independent_compatibility_builder",
          "original_source_grammar_recovery_and_cross_role_selection_are_typed_refusals",
        ].map((name) => "script_effects::tests::" + name),
        ["script-effect-queries"],
      ),
    );
  result.push(
    command(
      "public-type-world",
      "vize_croquis",
      "types::world::tests::",
      [
        "aliases_and_namespace_members_keep_declaration_identity",
        "public_world_literals_share_native_rows_and_observe_later_facade_mutation",
        "missing_star_does_not_prove_a_unique_export",
        "duplicate_stars_accept_the_same_identity_and_reject_distinct_declarations",
        "reexport_cycles_are_bounded_and_explicit",
        "imported_call_signatures_resolve_event_names",
        "accessor_members_are_not_props",
      ]
        .filter(
          (name) =>
            lane === "candidate" ||
            name !== "public_world_literals_share_native_rows_and_observe_later_facade_mutation",
        )
        .map((name) => "types::world::tests::" + name),
    ),
  );
  result.push(
    command(
      "compiler-type-world",
      "vize_atelier_sfc",
      "script::context::type_world::",
      [
        "script::context::type_world::tests::nested_imports_keep_scope_exports_and_generic_metadata",
        "script::context::type_world::tests::direct_import_types_and_external_edits_refresh_without_flat_alias_changes",
        "script::context::type_world::tests::expose_only_sfc_receives_the_world_before_the_props_early_return",
        "script::context::type_world::tests::resolved_world_does_not_mutate_legacy_type_maps",
        "script::context::type_world::tests::namespace_heritage_and_exported_namespaces_follow_their_real_modules",
        "script::context::type_world::tests::imported_tsx_uses_its_declared_syntax_without_breaking_ts_assertions",
        "script::context::type_world::tests::declaration_merging_is_unknown_without_hiding_a_part_or_poisoning_siblings",
        "script::context::type_world::tests::normal_script_only_sfc_preserves_legacy_metadata_with_a_scoped_world",
        "script::context::type_world::snapshot_cache_tests::warm_dependencies_preserve_root_buffers_and_private_lexical_bindings",
        "script::context::type_world::snapshot_cache_tests::shared_snapshot_freezes_dependency_text_and_new_revision_refreshes_it",
        "script::context::type_world::snapshot_cache_tests::parallel_consumers_keep_cycles_and_missing_exports_explicit",
        "script::context::type_world::snapshot_cache_tests::warmed_dependency_facts_do_not_expand_the_world_admission_limit",
        "script::context::type_world::snapshot_cache_tests::a_capped_world_admits_modules_in_depth_first_stack_order",
        "script::context::type_world::snapshot_cache_tests::dependency_modules_are_resolved_once_per_snapshot_and_shared_between_worlds",
        "script::context::type_world::snapshot_cache_tests::barrel_dependencies_are_resolved_once_however_many_worlds_import_them",
        "script::context::type_world::scoped_props_tests::actual_import_alias_expands_fields_with_their_foreign_type_scope",
        "script::context::type_world::scoped_props_tests::actual_imported_interface_inherits_foreign_names_and_not_root_collisions",
        "script::context::type_world::scoped_props_tests::unresolved_inheritance_keeps_known_fields_and_marks_the_catalog_incomplete",
        "script::context::type_world::scoped_props_tests::generic_shape_binders_never_capture_a_same_named_type_declaration",
        "script::context::type_world::scoped_props_tests::generic_field_projection_keeps_authored_types_identical_to_the_legacy_context",
        "script::context::type_world::scoped_props_tests::scoped_numeric_property_names_use_the_cooked_key_and_inline_catalog_is_complete",
        "script::context::type_world::scoped_props_tests::scoped_numeric_keys_follow_javascript_exponent_thresholds",
        "script::context::type_world::concurrent_walk_tests::concurrent_walks_resolve_each_dependency_once_into_the_sequential_worlds",
        "script::context::type_world::overlay_tests::unsaved_external_props_names_and_public_emit_expose_aliases_override_saved_text",
        "script::context::type_world::overlay_tests::one_publication_keeps_world_and_compatibility_props_on_the_same_disk_snapshot",
        "script::context::type_world::overlay_tests::unsaved_new_module_and_unsaved_barrel_alias_resolve_without_creating_disk_files",
        "script::context::type_world::with_defaults_tests::imported_props_expanded_after_macro_extraction_receive_authored_defaults",
        "script::context::type_world::union_props_tests::scoped_union_retains_accessible_names_and_combines_common_member_types",
        "script::context::type_world::union_props_tests::union_branch_local_keys_keep_vues_authored_runtime_optionality",
        "script::context::type_world::union_props_tests::imported_union_fields_reach_real_croquis_and_keep_their_lexical_scope",
        "script::context::type_world::union_props_tests::union_shared_foreign_keys_never_capture_equal_alias_names",
        "script::context::type_world::union_props_tests::unresolved_union_branch_keeps_observed_fields_and_incomplete_status",
      ],
      ["script-binding-products"],
    ),
  );
  if (lane === "candidate")
    result.push(
      command(
        "original-type-contracts",
        "vize_l1_to_l2",
        "script_type_world::",
        [
          "original_declarations_keep_ordered_raw_ranges_profiles_and_generic_binders",
          "original_member_facts_preserve_distinct_property_and_event_key_policies",
          "unsupported_syntax_is_retained_and_duplicate_declarations_are_not_deduplicated",
          "recovered_program_cannot_publish_even_an_earlier_valid_contract",
          "opaque_queries_reject_a_different_owner_even_for_the_same_original_program",
          "original_import_arguments_and_attributes_remain_observable_without_completeness_authority",
          "ordinary_and_setup_contracts_keep_their_actual_selected_blocks_and_query_owners",
        ].map((name) => "script_type_world::tests::" + name).concat([...additionalOriginalTypeTests]),
        ["original-type-contracts"],
      ),
      command("owning-admitted-declarations","vize_l1","embed::authored_program::declarations::admitted::tests::",[...admittedDeclarationTests],["authored-script-queries"]),
      command("native-original-type-snapshot","vize_atelier_sfc","script::context::native_type_world::tests::",[...nativeGraphTests],["original-type-snapshot"]),
    );
  invariant(
    result.length === (lane === "baseline" ? 9 : 13) &&
      result.flatMap((command) => command.tests).length === (lane === "baseline" ? 59 : 116),
    "frozen test command/name counts changed",
  );
  return result;
}
export function validateHarness(bytes: Uint8Array, required: readonly string[]): void {
  const output = utf8(bytes);
  const starts = [...output.matchAll(/^running (\d+) tests?$/gm)];
  const summaries = [
    ...output.matchAll(
      /^test result: ok\. (\d+) passed; (\d+) failed; (\d+) ignored; (\d+) measured; (\d+) filtered out;(?: finished in [^\r\n]*)?$/gm,
    ),
  ];
  invariant(starts.length === 1 && summaries.length === 1, "exactly one nonempty harness required");
  const start = starts[0],
    summary = summaries[0];
  invariant(start !== undefined && summary !== undefined, "harness summary missing");
  invariant(
    Number(start[1]) === required.length &&
      Number(summary[1]) === required.length &&
      required.length > 0 &&
      summary[2] === "0" &&
      summary[3] === "0" &&
      summary[4] === "0",
    "harness count/failure/ignore mismatch",
  );
  const beforeSuccessfulOutput = output.split(/^successes:/m)[0];
  invariant(beforeSuccessfulOutput !== undefined, "test status section missing");
  const statuses = [
    ...beforeSuccessfulOutput.matchAll(
      /^test ([^\r\n]+) \.\.\. (ok|FAILED|ignored)(?:, [^\r\n]*)?$/gm,
    ),
  ];
  invariant(
    statuses.every((match) => match[2] === "ok"),
    "non-passing test status",
  );
  const actual = statuses.map((match) => {
    invariant(match[1] !== undefined, "unnamed status");
    return match[1];
  });
  equal(
    [...actual].sort(),
    [...required].sort(),
    "executed test names differ from frozen required names",
  );
  invariant(new Set(actual).size === actual.length, "duplicate test statuses");
}
export function buildArtifact(
  bytes: Uint8Array,
  overlay: string,
  expectedExecutable: string,
  lane?: Lane,
): void {
  const artifacts: Record<string, unknown>[] = [];
  let finished = 0;
  for (const line of utf8(bytes).split(/\r?\n/)) {
    if (line.length === 0) continue;
    const value: unknown = JSON.parse(line);
    const row = record(value, "Cargo JSON message");
    invariant(
      ["compiler-artifact", "compiler-message", "build-script-executed", "build-finished"].includes(
        string(row.reason, "Cargo reason"),
      ),
      "unknown Cargo JSON reason",
    );
    if (row.reason === "build-finished") {
      invariant(row.success === true, "Cargo build-finished failed");
      finished++;
    }
    if (row.reason === "compiler-artifact") {
      const target = record(row.target, "Cargo artifact target");
      if (target.name === "native_script_facts_observer") {
        equal(
          names(target.kind, "target kinds"),
          ["example"],
          "observer is not the exact example target",
        );
        invariant(
          target.src_path === overlay &&
            row.executable === expectedExecutable &&
            row.fresh === false,
          "observer artifact/source/fresh-build custody failed",
        );
        if(lane!==undefined){equal(names(row.features,"actual build features"),["default","native",...buildFeatures(lane)].sort(),"actual normal package feature identity");equal(row.profile,{opt_level:"0",debuginfo:0,debug_assertions:true,overflow_checks:true,test:false},"actual normal CI build profile");equal([target.crate_types,target.edition,target.doc,target.doctest,target.test],[["bin"],"2024",false,false,false],"actual normal example target identity");invariant(string(row.package_id,"actual owning package").endsWith("/crates/vize_atelier_sfc#0.474.0"),"actual owning package/version identity");}
        artifacts.push(row);
      }
    }
  }
  invariant(
    finished === 1 && artifacts.length === 1,
    "missing or duplicate actual observer build artifact",
  );
}
