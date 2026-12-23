import type { buildV1SupportMatrix } from "../support-matrix.ts";
import type { ViteCombination } from "../vite-five-case/plan.ts";

/** The frozen fixture of each Vue mode, which installs that Vue and its Nuxt. */
export const NUXT_VUE_FIXTURES: Readonly<Record<string, string>> = {
  "3.x": "vue-3.x",
  "3.6+-vapor": "vue-3.6",
};

type Matrix = Pick<ReturnType<typeof buildV1SupportMatrix>, "combinations">;

/** Nuxt pages take the SFCs of the Vite rows, so both products meet one source. */
export function nuxtCombinations({ combinations }: Matrix): ViteCombination[] {
  return combinations
    .filter((row) => row.product === "nuxt" && row.vue in NUXT_VUE_FIXTURES)
    .map(({ id, vue, backend, sourceKind }) => ({
      id,
      kind: sourceKind === "sfc-ts" ? "sfc-ts" : "sfc-js",
      vue,
      backend,
      vapor: backend === "vapor",
      extension: "vue",
      typed: sourceKind === "sfc-ts",
      host: null,
    }));
}
