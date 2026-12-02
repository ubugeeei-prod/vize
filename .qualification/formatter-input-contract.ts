/** Source and data contract for the two unchanged formatter input recipes. */
import type { corpusInventory } from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";

export const FORMATTER_GENERATOR_SHA =
  "05b0e726cf92f18895fd044c5296072104576fc7ed2e430c5d48e296f1a3b1c8";
export const FORMATTER_SFC_INVENTORY_SHA =
  "cab8a5930bc8e2fe036985bb7626636649f095681e6549496301119c4e1143f3";
export const FORMATTER_VUE_PACKAGE_SHA =
  "cee6c3f39c78ad85415fa0afbfd19fd3f9fdee0f04d92f1d33ce1fcc3ad757b9";
export type Inventory = ReturnType<typeof corpusInventory>;
export type InputWorkload = "c2" | "optional-observer";
export type InputManifest = {
  schema: "vize.formatter-inputs";
  version: 1;
  generatorSha256: string;
  vue: {
    originalRoot: string;
    packageJsonSha256: string;
    version: "3.6.0-beta.10";
    inventory: Inventory;
  };
  corpora: Record<
    InputWorkload,
    {
      inventory: Inventory;
      definition: { args: string[]; count: 1000; context: InputWorkload };
      definitionSha256: string;
      configContextSha256: string;
    }
  >;
};
