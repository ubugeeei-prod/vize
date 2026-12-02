import { COMPILER_TARGET_CONTRACTS, loadCompilerApiManifest } from "./compiler-api-manifest.ts";
import { loadCompilerManifest } from "./compiler.mjs";
import { loadFormatterManifest } from "./manifest.mjs";
import { loadLinterManifest } from "./linter-api.ts";
import { loadLspManifest } from "./lsp.ts";
import { loadTypecheckerManifest } from "./typechecker.ts";

interface SourcePackPlan {
  product: string;
  pack: string;
  manifest: string;
  load: (file: string, repoRoot: string) => unknown;
}

export function t1SourcePackPlans(): SourcePackPlan[] {
  const fixture = "tests/_fixtures/differential";
  return [
    ...Object.values(COMPILER_TARGET_CONTRACTS).map((contract) => ({
      product: "compiler",
      pack: `api-${contract.name}`,
      manifest: `${fixture}/compiler/${contract.name}-fix-history.manifest.json`,
      load: loadCompilerApiManifest,
    })),
    {
      product: "compiler",
      pack: "cli",
      manifest: `${fixture}/compiler/manifest.json`,
      load: loadCompilerManifest,
    },
    {
      product: "formatter",
      pack: "cli",
      manifest: `${fixture}/formatter/manifest.json`,
      load: loadFormatterManifest,
    },
    {
      product: "linter",
      pack: "api",
      manifest: `${fixture}/linter/manifest.json`,
      load: loadLinterManifest,
    },
    {
      product: "lsp",
      pack: "cli",
      manifest: `${fixture}/lsp/manifest.json`,
      load: loadLspManifest,
    },
    {
      product: "typechecker",
      pack: "workspace",
      manifest: `${fixture}/typechecker/manifest.json`,
      load: loadTypecheckerManifest,
    },
  ];
}
