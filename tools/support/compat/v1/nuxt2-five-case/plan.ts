import type { buildV1SupportMatrix } from "../support-matrix.ts";
import {
  applyViteEdit,
  replaceOnce,
  viteSources,
  type ViteCombination,
  type ViteSources,
  type ViteTopology,
} from "../vite-five-case/plan.ts";

/** The frozen fixture of the Vue mode, which installs that Vue and its Nuxt. */
export const NUXT2_VUE_FIXTURES: Readonly<Record<string, string>> = { "2.7": "vue-2.7" };

type Matrix = Pick<ReturnType<typeof buildV1SupportMatrix>, "combinations">;

/** Nuxt 2 compiles the SFCs of the Vue 2.7 Vite rows with its own compiler. */
export function nuxt2Combinations({ combinations }: Matrix): ViteCombination[] {
  return combinations
    .filter((row) => row.product === "nuxt" && row.vue in NUXT2_VUE_FIXTURES)
    .map(({ id, vue, backend, sourceKind }) => ({
      id,
      kind: sourceKind === "sfc-ts" ? "sfc-ts" : "sfc-js",
      vue,
      backend,
      vapor: false,
      extension: "vue",
      typed: sourceKind === "sfc-ts",
      host: "vue2",
    }));
}

/** The rule that the project turns on, and that the list in both broken sources breaks. */
export const NUXT2_RULE = "vue/require-v-for-key";
const WHOLE = "{{ count }}";
const list = (item: string) => `<i v-for="n in count">{{ ${item} }}</i>`;

/**
 * Nuxt's compiler refuses each broken source, for a second `count` or for an
 * unfinished expression, and Vize's lint places the missing key of its list.
 */
export function nuxt2Sources(combination: ViteCombination, topology: ViteTopology): ViteSources {
  const { positive, negative, boundary } = viteSources(combination, topology);
  const malformedEdit = replaceOnce(positive, WHOLE, list("n +"));
  const malformed = applyViteEdit(positive, malformedEdit);
  return {
    positive,
    negative: applyViteEdit(negative, replaceOnce(negative, WHOLE, list("n"))),
    boundary,
    malformed,
    malformedEdit,
    repairEdit: replaceOnce(malformed, list("n +"), WHOLE),
  };
}

/** How the element without a key starts in each broken source. */
export const NUXT2_LIST = "<i v-for";
