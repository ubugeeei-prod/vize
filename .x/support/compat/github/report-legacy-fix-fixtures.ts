// #6852: a `fix(...)` PR that changes legacy product source must register a
// new pinned differential input for each affected product. Native parity is not
// judged here; it stays a report until native product adapters exist.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { checkCompilerCase as checkCompilerDomCase } from "./compiler-fixture-contract.ts";
import { appendFileSync } from "node:fs";

import { changedPaths } from "./plan-source-checks.ts";
import { newLanguageProjectCases } from "./language-project-fixtures.ts";
import {
  compilerCssApiSources,
  newCompilerCssApiCases,
  onlyCompilerCssChanges,
} from "../../../../tests/differential/compiler-css-api.ts";
import {
  nativeShutdownProtocolSource,
  newNativeShutdownProtocolCases,
} from "./native-shutdown-protocol-fixtures.ts";
import {
  NATIVE_BETA_DTO_PROTOCOL_ID,
  nativeBetaDtoProtocolSource,
  newNativeBetaDtoProtocolCases,
} from "./native-beta-dto-fixtures.ts";
import {
  LOGICAL_WORKSPACE_PROTOCOL_ID,
  newLogicalWorkspaceProtocolCases,
  remainingShutdownProtocolCases,
  protocolPartition,
} from "./native-beta-logical-workspace-fixtures.ts";
import { knownCompilerCssSource } from "../../../../tests/differential/compiler-css-api-registry.ts";
import { newNativeRuntimeCases } from "./native-runtime-fixtures.ts";
import { newVaporStyleApiCases } from "./vapor-style-api-fixtures.ts";
import { newJsxChildApiCases } from "./jsx-child-api-fixtures.ts";
import {
  jsxEntrySource,
  newJsxEntryCases,
} from "../../../../tests/differential/compiler-jsx-entry.ts";
import { newNativeDiagnosticPhaseCases } from "./native-diagnostic-phase-fixtures.ts";
import { COMPILER_DOM_ID } from "../../../../tests/differential/compiler-dom.ts";
import { newCompilerDomApiCases, onlyCompilerDomApiChanges } from "./compiler-dom-api-fixtures.ts";

import { checkCompilerCase as checkCompilerProjectCase } from "./compiler-project-fixture-contract.ts";

import { enforced, failingProducts, formatSummary } from "./legacy-fix-fixture-report.ts";
export {
  GATE_SINCE,
  enforced,
  failingProducts,
  formatSummary,
} from "./legacy-fix-fixture-report.ts";
import { newNativeDocumentIdentityCases } from "./native-document-identity-fixtures.ts";
import { newNativeIdentitySuccessor } from "./native-document-identity-successor.ts";
import { newPatinaNativeIrApiCases } from "./patina-native-ir-api-fixtures.ts";
import { newLevelConsumerCases } from "./level-consumer-fixtures.ts";
import { newDerivedSnapshotCases } from "./native-project-lifetime-fixtures.ts";
import { nativeDtoCorrections } from "./snapshot-protocol7-fixtures.ts";
import { newVaporHandlerReceiverCases } from "./vapor-handler-receiver-fixture.ts";
import { newVaporTemplateCallCases } from "./vapor-template-call-fixture.ts";

import type {
  Product,
  ReadFile,
  ProductReport,
  LegacyFixReport,
  Manifest,
  DialectCoverage,
} from "./legacy-fix-fixture-types.ts";
export type {
  Product,
  ProductState,
  ProductReport,
  LegacyFixReport,
} from "./legacy-fix-fixture-types.ts";
import { inRustRoots } from "../../repository-layout.ts";
import { readRecorded, recordedPath, roleFolderPath } from "../../role-move-source.ts";

const manifestPath = (product: Product) => `tests/_fixtures/differential/${product}/manifest.json`;

/** The crates of the type checker; the records before the role folders know them as one. */
const typecheckerCrate =
  /^(?:content_mapper\/typechecker|typechecker\/(?:client|config|core|generator|projector|session))\//;
const typecheckerSource = (path: string): boolean =>
  typecheckerCrate.test(path) && path.split("/")[2] === "src";

/** The linter engine, its rule API and the built-in rules. */
const linterCrate = /^linter\/(?:core|rule|builtin_rules)\/src\//;

export function legacyProducts(paths: readonly string[]): Product[] {
  const products = new Set<Product>();
  for (const named of paths) {
    // A record made before the role folders names a source by its old path.
    const path = roleFolderPath(named);
    if (knownCompilerCssSource(recordedPath(named))) {
      products.add("compiler");
      continue;
    }
    // Insta snapshots beside unit tests are test expectations, not product source.
    if (!inRustRoots(path) || !/^[^/]+\/(?:[^/]+\/)+?src\//.test(path) || path.endsWith(".snap"))
      continue;
    if (path.startsWith("formatter/core/")) products.add("formatter");
    else if (linterCrate.test(path)) products.add("linter");
    else if (typecheckerCrate.test(path)) products.add("typechecker");
    else if (path.startsWith("language_tools/server/")) products.add("lsp");
    else if (path.startsWith("compiler/")) {
      products.add("compiler");
    }
  }
  return [...products].sort((left, right) => left.localeCompare(right));
}

/** Whether a registered case covers `path`, named as before or as after the role folders. */
const covers = (sources: ReadonlySet<string>, path: string): boolean =>
  sources.has(path) || sources.has(roleFolderPath(path));

const COVERAGE_RANK: Record<string, number> = { partial: 1, "source-inspected": 1, verified: 2 };

// Lower readiness, or fewer dialects at the same readiness.
function coverageLost(before?: DialectCoverage, after?: DialectCoverage): boolean {
  const rank = (coverage?: DialectCoverage) => COVERAGE_RANK[coverage?.state ?? ""] ?? 0;
  const dialects = (coverage?: DialectCoverage) =>
    new Set(
      (coverage?.evidence ?? []).flatMap((item) =>
        Array.isArray(item.dialects) ? (item.dialects as unknown[]) : [],
      ),
    );
  if (rank(before) !== rank(after)) return rank(after) < rank(before);
  const kept = dialects(after);
  return [...dialects(before)].some((dialect) => !kept.has(dialect));
}

function sha256(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function requirePinned(readFile: ReadFile, path: string, expected: string, label: string): void {
  const bytes = readFile("head", path);
  if (bytes === null || sha256(bytes) !== expected) {
    throw new Error(`missing or mismatched pinned ${label}: ${path}`);
  }
}

function checkProduct(
  product: Product,
  paths: readonly string[],
  readFile: ReadFile,
): ProductReport {
  const previous = readFile("base", manifestPath(product));
  const current = readFile("head", manifestPath(product));
  if (current === null) return { product, state: "adapter-or-manifest-missing", cases: [] };
  try {
    const manifest = JSON.parse(current.toString("utf8")) as Manifest;
    const before = previous === null ? null : (JSON.parse(previous.toString("utf8")) as Manifest);
    if (
      manifest.schema !== "vize.differential.manifest" ||
      manifest.version !== 1 ||
      manifest.product !== product ||
      !Array.isArray(manifest.cases) ||
      (before !== null &&
        (before.schema !== manifest.schema ||
          before.version !== manifest.version ||
          !Array.isArray(before.cases) ||
          before.product !== product))
    ) {
      throw new Error("invalid product manifest envelope");
    }
    const allIds = manifest.cases.map((entry) => entry.id);
    if (new Set(allIds).size !== allIds.length) throw new Error("duplicate case ID");
    const oldIds = new Set(before?.cases?.map((entry) => entry.id) ?? []);
    // Unit tests only keep baseline floors, so a fix must not drop or
    // downgrade a case that is already planned.
    const planned = new Map(manifest.cases.map((entry) => [entry.id, entry]));
    for (const entry of before?.cases ?? []) {
      const kept = planned.get(entry.id);
      if (kept === undefined) throw new Error(`drops planned case: ${entry.id}`);
      if (coverageLost(entry.dialectCoverage, kept.dialectCoverage)) {
        throw new Error(`downgrades dialect coverage: ${entry.id}`);
      }
    }
    const cases = manifest.cases
      .filter((entry) => !oldIds.has(entry.id))
      .map((entry) => {
        const id = entry.id ?? "";
        if (
          entry.state !== "active" ||
          !id.startsWith(`${product}/`) ||
          !/^[-a-z0-9/]+$/.test(id)
        ) {
          throw new Error(`invalid active case: ${id}`);
        }
        const targets = entry.targets;
        if (
          !Array.isArray(targets) ||
          targets.length === 0 ||
          new Set(targets).size !== targets.length ||
          targets.some((target) => typeof target !== "string" || !/^[a-z][a-z0-9_-]*$/.test(target))
        ) {
          throw new Error(`invalid case targets: ${id}`);
        }
        if (product === "compiler" && id.startsWith("compiler/dialect/")) {
          const name = id.slice("compiler/dialect/".length);
          if (!/^[a-z0-9-]+$/.test(name)) throw new Error(`invalid dialect case: ${id}`);
          checkCompilerProjectCase(entry, name, [], readFile);
          return id;
        }
        const legacyInputs = entry.inputs;
        const files = Array.isArray(legacyInputs) ? legacyInputs : legacyInputs?.files;
        const root = Array.isArray(legacyInputs) ? undefined : legacyInputs?.root;
        if (!Array.isArray(files) || files.length === 0) {
          throw new Error(`missing input files: ${id}`);
        }
        for (const input of files) {
          const relativePath = root ? `${root}/${input.path}` : input.path;
          if (
            !/^(?:[a-zA-Z0-9_.-]+\/)*[a-zA-Z0-9_.-]+$/.test(relativePath ?? "") ||
            (root !== undefined && !/^[a-zA-Z0-9_.-]+$/.test(root)) ||
            !/^[a-f0-9]{64}$/.test(input.sha256 ?? "")
          ) {
            throw new Error(`invalid pinned input: ${id}`);
          }
          const path = `tests/_fixtures/differential/${product}/${relativePath}`;
          requirePinned(readFile, path, input.sha256 ?? "", "input");
        }
        if (product === "compiler") {
          if (root === undefined) throw new Error(`missing compiler input root: ${id}`);
          const checkCompilerCase =
            entry.id === COMPILER_DOM_ID ? checkCompilerDomCase : checkCompilerProjectCase;
          checkCompilerCase(entry, root, files, readFile);
        }
        return id;
      });
    const canonPaths = paths.filter((path) => typecheckerSource(roleFolderPath(path)));
    const levelConsumers = newLevelConsumerCases(
      product,
      before?.levelConsumerCases,
      manifest.levelConsumerCases,
      readFile,
    );
    const protocolRequired =
      product === "typechecker" && canonPaths.some(nativeShutdownProtocolSource);
    const languageProject =
      product === "typechecker"
        ? newLanguageProjectCases(
            before?.languageProjectCases,
            manifest.languageProjectCases,
            readFile,
          )
        : { ids: [] as string[], sources: new Set<string>() };
    const dtoProtocols =
      product === "typechecker"
        ? newNativeBetaDtoProtocolCases(
            protocolPartition(before?.protocolCases, NATIVE_BETA_DTO_PROTOCOL_ID, true),
            protocolPartition(manifest.protocolCases, NATIVE_BETA_DTO_PROTOCOL_ID, true),
            readFile,
          )
        : [];
    const dtoRegistered = dtoProtocols.includes(NATIVE_BETA_DTO_PROTOCOL_ID);
    const phases =
      product === "typechecker"
        ? newNativeDiagnosticPhaseCases(
            before?.diagnosticPhaseCases,
            manifest.diagnosticPhaseCases,
            readFile,
            canonPaths,
          )
        : { ids: [] as string[], sources: new Set<string>() };
    const logical =
      product === "typechecker"
        ? newLogicalWorkspaceProtocolCases(
            protocolPartition(before?.protocolCases, LOGICAL_WORKSPACE_PROTOCOL_ID, true),
            protocolPartition(manifest.protocolCases, LOGICAL_WORKSPACE_PROTOCOL_ID, true),
            readFile,
          )
        : { ids: [] as string[], sources: new Set<string>() };
    const identitySuccessor =
      product === "typechecker"
        ? newNativeIdentitySuccessor(
            before?.nativeDocumentIdentitySuccessors,
            manifest.nativeDocumentIdentitySuccessors,
            manifest.nativeDocumentIdentityCases,
            readFile,
          )
        : { ids: [] as string[], sources: new Set<string>(), historyRead: readFile };
    const identity =
      product === "typechecker"
        ? newNativeDocumentIdentityCases(
            before?.nativeDocumentIdentityCases,
            manifest.nativeDocumentIdentityCases,
            identitySuccessor.historyRead,
          )
        : { ids: [] as string[], sources: new Set<string>() };
    const derived =
      product === "typechecker"
        ? newDerivedSnapshotCases(
            before?.derivedSnapshotCases,
            manifest.derivedSnapshotCases,
            readFile,
          )
        : { ids: [] as string[], sources: new Set<string>() };
    const { currentObserver, snapshot7, projectLifetime, dtoRequired } = nativeDtoCorrections(
      product,
      before,
      manifest,
      readFile,
      canonPaths,
      [
        phases.sources,
        logical.sources,
        identity.sources,
        identitySuccessor.sources,
        derived.sources,
      ],
    );
    const runtime = newNativeRuntimeCases(
      product,
      before?.runtimeCases,
      manifest.runtimeCases,
      readFile,
    );
    const rustApi =
      product === "linter"
        ? newPatinaNativeIrApiCases(before?.rustApiCases, manifest.rustApiCases, readFile)
        : { ids: [] as string[], sources: new Set<string>() };
    const productPaths =
      product === "linter"
        ? paths.filter((path) => linterCrate.test(roleFolderPath(path)))
        : canonPaths;
    const batchRequired =
      product === "linter" || product === "typechecker"
        ? productPaths.some(
            (path) =>
              !covers(runtime.sources, path) &&
              !covers(levelConsumers.sources, path) &&
              !covers(rustApi.sources, path) &&
              !covers(languageProject.sources, path) &&
              !covers(currentObserver.sources, path) &&
              !covers(logical.sources, path) &&
              !covers(identity.sources, path) &&
              !covers(identitySuccessor.sources, path) &&
              !covers(snapshot7.sources, path) &&
              !covers(projectLifetime.sources, path) &&
              !covers(derived.sources, path) &&
              !(dtoRegistered && nativeBetaDtoProtocolSource(path)) &&
              !(product === "typechecker" && nativeShutdownProtocolSource(path)),
          )
        : true;
    const protocols =
      product === "typechecker"
        ? newNativeShutdownProtocolCases(
            remainingShutdownProtocolCases(before?.protocolCases),
            remainingShutdownProtocolCases(manifest.protocolCases),
            readFile,
          )
        : [];
    const cssApi =
      product === "compiler"
        ? newCompilerCssApiCases(before?.cssApiCases, manifest.cssApiCases, readFile)
        : [];
    const cssOnly =
      product === "compiler" &&
      cssApi.length > 0 &&
      onlyCompilerCssChanges(paths, compilerCssApiSources(cssApi));
    const vaporStyle =
      product === "compiler"
        ? newVaporStyleApiCases(before?.vaporStyleApiCases, manifest.vaporStyleApiCases, readFile)
        : { ids: [] as string[], sources: new Set<string>() };
    const compilerPaths = paths.filter((path) => legacyProducts([path]).includes("compiler"));
    const domStack =
      product === "compiler"
        ? newCompilerDomApiCases(before, manifest, readFile)
        : { ids: [] as string[], sources: new Set<string>() };
    const vaporReceiverIds =
      product === "compiler"
        ? newVaporHandlerReceiverCases(
            before?.vaporHandlerReceiverCases,
            manifest.vaporHandlerReceiverCases,
            readFile,
            compilerPaths,
          )
        : [];
    const domStackOnly =
      product === "compiler" && onlyCompilerDomApiChanges(compilerPaths, domStack);
    const vaporTemplateCallIds =
      product === "compiler"
        ? newVaporTemplateCallCases(
            before?.vaporTemplateCallCases,
            manifest.vaporTemplateCallCases,
            readFile,
            compilerPaths,
          )
        : [];
    const levelConsumerOnly =
      product === "compiler" &&
      levelConsumers.ids.length > 0 &&
      compilerPaths.length > 0 &&
      compilerPaths.every((path) => covers(levelConsumers.sources, path));
    const vaporIds = compilerPaths.some((path) => covers(vaporStyle.sources, path))
      ? vaporStyle.ids
      : [];
    const vaporOnly =
      product === "compiler" &&
      vaporIds.length > 0 &&
      compilerPaths.length > 0 &&
      compilerPaths.every((path) => covers(vaporStyle.sources, path));
    const jsxChild =
      product === "compiler"
        ? newJsxChildApiCases(before?.jsxChildApiCases, manifest.jsxChildApiCases, readFile)
        : { ids: [] as string[], sources: new Set<string>() };
    const jsxIds = compilerPaths.some((path) => covers(jsxChild.sources, path)) ? jsxChild.ids : [];
    const jsxOnly =
      product === "compiler" &&
      jsxIds.length > 0 &&
      compilerPaths.length > 0 &&
      compilerPaths.every((path) => covers(jsxChild.sources, path));
    // A JSX entry case observes only the JSX compiler; shared backends need an SFC case.
    const jsxEntryIds =
      product === "compiler"
        ? newJsxEntryCases(before?.jsxEntryCases, manifest.jsxEntryCases, (path) =>
            readFile("head", path),
          )
        : [];
    const jsxEntryOnly =
      jsxEntryIds.length > 0 && compilerPaths.length > 0 && compilerPaths.every(jsxEntrySource);
    const registered =
      (domStackOnly ||
        vaporReceiverIds.length > 0 ||
        vaporTemplateCallIds.length > 0 ||
        cssOnly ||
        vaporOnly ||
        jsxOnly ||
        jsxEntryOnly ||
        levelConsumerOnly ||
        !batchRequired ||
        cases.length > 0) &&
      (!protocolRequired || protocols.length > 0) &&
      (!dtoRequired || dtoRegistered);
    return {
      product,
      state: registered ? "new-inputs-registered" : "new-input-missing",
      cases: [
        ...cases,
        ...protocols,
        ...runtime.ids,
        ...rustApi.ids,
        ...levelConsumers.ids,
        ...domStack.ids,
        ...vaporReceiverIds,
        ...vaporTemplateCallIds,
        ...cssApi,
        ...vaporIds,
        ...jsxIds,
        ...jsxEntryIds,
        ...languageProject.ids,
        ...dtoProtocols,
        ...logical.ids,
        ...phases.ids,
        ...identity.ids,
        ...identitySuccessor.ids,
        ...snapshot7.ids,
        ...derived.ids,
        ...projectLifetime.ids,
      ],
      ...(currentObserver.evidence ? { currentObserverSuccessor: currentObserver.evidence } : {}),
    };
  } catch (error) {
    return { product, state: "invalid-manifest-or-input", cases: [], reason: String(error) };
  }
}

export function analyzeLegacyFix({
  title,
  paths,
  readFile,
}: {
  title: string;
  paths: readonly string[];
  readFile: ReadFile;
}): LegacyFixReport {
  if (!/^fix(?:\([^)]+\))?!?:\s\S/.test(title)) return { state: "not-a-fix-pr", products: [] };
  const products = legacyProducts(paths);
  if (products.length === 0) return { state: "no-known-legacy-source", products: [] };
  return {
    state: "fixture-required",
    // Registered cases name their sources as of their time, so one naming decides.
    products: products.map((product) =>
      checkProduct(product, paths.map(recordedPath), readRecorded(readFile)),
    ),
  };
}

export function gitFixtureFile(revision: string, path: string, cwd = process.cwd()): Buffer | null {
  // Product manifests outgrow spawnSync's 1 MiB default buffer.
  const result = spawnSync("git", ["show", `${revision}:${path}`], {
    cwd,
    encoding: "buffer",
    maxBuffer: 256 * 1024 * 1024,
  });
  if (result.status === 0) return result.stdout;
  // New files can exist in the checkout while being absent from the baseline.
  // Inspect the actual tree, rather than matching localized Git stderr. An
  // unreadable revision/tree/blob remains an error instead of becoming absence.
  const tree = spawnSync("git", ["ls-tree", "-z", revision, "--", path], {
    cwd,
    encoding: "buffer",
  });
  if (tree.status === 0 && tree.stdout.length === 0) return null;
  throw new Error(`git show failed for ${revision}:${path}: ${result.stderr.toString()}`);
}

if (process.argv[1]?.endsWith("/report-legacy-fix-fixtures.ts")) {
  const [base = "", head = ""] = process.argv.slice(2);
  if (![base, head].every((sha) => /^[a-f0-9]{40}$/.test(sha))) {
    throw new Error("expected full comparison base and head SHAs");
  }
  for (const revision of [base, head]) {
    execFileSync("git", ["cat-file", "-e", `${revision}^{commit}`]);
  }
  const report = analyzeLegacyFix({
    title: process.env.PR_TITLE ?? "",
    paths: changedPaths(base, head),
    readFile: (side, path) => gitFixtureFile(side === "base" ? base : head, path),
  });
  const enforce = enforced(process.env.PR_CREATED_AT);
  const summary = formatSummary(report, enforce);
  process.stdout.write(summary);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  const failing = failingProducts(report);
  if (enforce && failing.length > 0) {
    process.stderr.write(`::error::missing pinned differential input for ${failing.join(", ")}\n`);
    process.exitCode = 1;
  }
}
