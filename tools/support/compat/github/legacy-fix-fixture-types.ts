// Shared manifest and result types for the legacy differential admission gate.
import type { currentNativeBetaDtoObserver } from "./native-beta-dto-observer-successor.ts";

export type Product = "compiler" | "formatter" | "linter" | "lsp" | "typechecker";
export type Side = "base" | "head";
export type ReadFile = (side: Side, path: string) => Buffer | null;

export type ProductState =
  | "adapter-or-manifest-missing"
  | "invalid-manifest-or-input"
  | "new-input-missing"
  | "new-inputs-registered";

export interface ProductReport {
  product: Product;
  state: ProductState;
  cases: string[];
  reason?: string;
  currentObserverSuccessor?: NonNullable<
    ReturnType<typeof currentNativeBetaDtoObserver>["evidence"]
  >;
}

export interface LegacyFixReport {
  state: "not-a-fix-pr" | "no-known-legacy-source" | "fixture-required";
  products: ProductReport[];
}

interface ManifestCase {
  id?: string;
  state?: string;
  targets?: unknown;
  inputs?: { root?: string; files?: PinnedInput[] } | PinnedInput[];
  adapters?: { legacy?: unknown; native?: unknown; reasons?: { native?: unknown } };
  comparison?: { contract?: unknown; requiredFacets?: unknown };
  reference?: { path?: string; sha256?: string; source?: unknown };
  dialectCoverage?: DialectCoverage;
}

export interface DialectCoverage {
  state?: string;
  evidence?: { dialects?: unknown }[];
}

interface PinnedInput {
  path?: string;
  role?: string;
  sha256?: string;
}

export interface Manifest {
  schema?: unknown;
  version?: unknown;
  product?: unknown;
  cases?: ManifestCase[];
  protocolCases?: unknown;
  languageProjectCases?: unknown;
  runtimeCases?: unknown;
  nativeDocumentIdentityCases?: unknown;
  nativeDocumentIdentitySuccessors?: unknown;
  cssApiCases?: unknown;
  vaporStyleApiCases?: unknown;
  jsxChildApiCases?: unknown;
  jsxEntryCases?: unknown;
  diagnosticPhaseCases?: unknown;
  rustApiCases?: unknown;
  levelConsumerCases?: unknown;
  compilerDomStackCases?: unknown;
  compilerDomStaticStyleCases?: unknown;
  vaporHandlerReceiverCases?: unknown;
  vaporTemplateCallCases?: unknown;
  snapshotSourceCases?: unknown;
  derivedSnapshotCases?: unknown;
  attachedSnapshotCases?: unknown;
  projectLifetimeCases?: unknown;
}
