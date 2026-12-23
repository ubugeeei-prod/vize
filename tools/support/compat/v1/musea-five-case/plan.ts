import assert from "node:assert/strict";
import type { buildV1SupportMatrix } from "../support-matrix.ts";
import {
  applyViteEdit,
  replaceOnce,
  VITE_VUE_FIXTURES,
  type ViteCombination,
  type ViteSources,
  type ViteTopology,
} from "../vite-five-case/plan.ts";
import { viteLayout } from "../vite-five-case/project.ts";

type Matrix = Pick<ReturnType<typeof buildV1SupportMatrix>, "combinations">;

/** An art file shows the component of the Vite row with the same Vue. */
export function museaCombinations({ combinations }: Matrix): ViteCombination[] {
  return combinations
    .filter((row) => row.product === "musea" && row.vue in VITE_VUE_FIXTURES)
    .map(({ id, vue, backend }) => ({
      id,
      kind: "sfc-js",
      vue,
      backend,
      vapor: false,
      extension: "vue",
      typed: false,
      host: backend === "host-vdom" ? "vue2" : null,
    }));
}

/** The rows that also ask for each other part of Musea: Nuxt, MCP and the editor. */
export function integrationCombinations(matrix: Matrix): ViteCombination[] {
  const asked = new Set(
    matrix.combinations
      .filter((row) => row.requiredQualificationSets.includes("musea-vue3-integrations"))
      .map(({ id }) => id),
  );
  return museaCombinations(matrix).filter(({ id }) => asked.has(id));
}

/** The gallery alone, or with the Nuxt layer that a component of a Nuxt app needs. */
export type MuseaPart = "vite-gallery" | "nuxt";

/** What Musea's Nuxt layer is told, which its previews then show. */
export const NUXT_MOCKS = {
  route: { path: "/雪", params: { id: "雪🌸" } },
  runtimeConfig: { public: { apiBase: "/api" } },
  fetchMocks: { "/api/user": { name: "Ada 雪" } },
};

/** The variants of each art file, in authored order. */
export const MUSEA_VARIANTS = {
  positive: ["Primary 雪🌸", "Default"],
  boundary: ['State: "雪🌸" / <b>', "Text"],
} as const;

/**
 * One art file per Vue. Its variants pass a prop, own state that a click in the
 * component changes, and carry a scoped style. `boundary` names a variant with
 * markup-like text, renders an empty list and markup inside a string, and has a
 * variant without any component. The Nuxt part reads Nuxt's own imports and wraps
 * the art in Nuxt's components; its boundary asks for a request without a mock.
 */
function art(
  combination: ViteCombination,
  topology: ViteTopology,
  boundary: boolean,
  part: MuseaPart,
): string {
  const nuxt = part === "nuxt";
  const { specifier } = viteLayout(combination, topology);
  // Vue 2 hears a click inside a component only when asked for the native one.
  const click = combination.host === "vue2" ? "@click.native" : "@click";
  const variants = boundary
    ? [
        `  <variant name='${MUSEA_VARIANTS.boundary[0]}' default>`,
        `    <Probe ${click}="clicks++" />`,
        '    <i v-for="item in empty" :key="item">{{ item }}</i>',
        nuxt
          ? `    <NuxtLink :to="{ path: '/a', query: { q: '雪 &' } }"><p class="art">{{ text }} {{ clicks }}</p> {{ data === null }}</NuxtLink>`
          : '    <p class="art">{{ text }} {{ clicks }}</p>',
        "  </variant>",
        `  <variant name="${MUSEA_VARIANTS.boundary[1]}">`,
        nuxt
          ? '    <ClientOnly><p class="art">雪🌸 &lt;b&gt;</p></ClientOnly>'
          : '    <p class="art">雪🌸 &lt;b&gt;</p>',
        "  </variant>",
      ]
    : [
        `  <variant name="${MUSEA_VARIANTS.positive[0]}" default>`,
        `    <Probe label="雪🌸 hit" ${click}="clicks++" />`,
        nuxt
          ? '    <NuxtLink to="/next"><p class="art">{{ clicks }}</p> {{ route.params.id }} {{ config.public.apiBase }} {{ data.name }} {{ $route.path }}</NuxtLink>'
          : '    <p class="art">{{ clicks }}</p>',
        "  </variant>",
        `  <variant name="${MUSEA_VARIANTS.positive[1]}">`,
        "    <Probe />",
        "  </variant>",
      ];
  return [
    "<script setup>",
    nuxt
      ? 'import { ref, useFetch, useRoute, useRuntimeConfig } from "#imports";'
      : 'import { ref } from "vue";',
    `import Probe from ${JSON.stringify(specifier)};`,
    "const clicks = ref(1);",
    "const empty = [];",
    'const text = "</div> {{ raw }}";',
    ...(nuxt
      ? [
          "const route = useRoute();",
          "const config = useRuntimeConfig();",
          `const { data } = useFetch("${boundary ? "/api/none" : "/api/user"}");`,
        ]
      : []),
    "</script>",
    "",
    '<art title="Probe 雪🌸" category="UI" tags="probe, 雪🌸">',
    ...variants,
    "</art>",
    "",
    "<style scoped>",
    ".art { color: rgb(4, 5, 6); }",
    "</style>",
    "",
  ].join("\n");
}

/** One authored mistake for the negative case and one for the live edit, as `[before, after]`. */
export interface MuseaMistakes {
  negative: readonly [string, string];
  malformed: readonly [string, string];
}

/** Mistakes in the art's own syntax, which every reader of an art file refuses. */
export const ART_MISTAKES: MuseaMistakes = {
  negative: ['<variant name="Default">', "<variant>"],
  malformed: ["  </variant>\n</art>", "</art>"],
};
const TEMPLATE_MISTAKES: MuseaMistakes = {
  negative: ['<p class="art">', '<p v-else class="art">'],
  malformed: ["{{ clicks }}", "{{ clicks + }}"],
};

/** Vue 2 compiles templates in the browser, so only the art's own syntax can fail there. */
const galleryMistakes = ({ host }: ViteCombination) =>
  host === "vue2" ? ART_MISTAKES : TEMPLATE_MISTAKES;

export function museaSources(
  combination: ViteCombination,
  topology: ViteTopology,
  { negative, malformed }: MuseaMistakes = galleryMistakes(combination),
  part: MuseaPart = "vite-gallery",
): ViteSources {
  const layout = (text: string) => (topology === "crlf" ? text.replaceAll("\n", "\r\n") : text);
  const positive = layout(art(combination, topology, false, part));
  const [whole, broken] = malformed.map(layout) as [string, string];
  const malformedEdit = replaceOnce(positive, whole, broken);
  const refused = applyViteEdit(positive, malformedEdit);
  const repairEdit = { start: malformedEdit.start, before: broken, after: whole };
  assert.equal(applyViteEdit(refused, repairEdit), positive);
  return {
    positive,
    negative: applyViteEdit(positive, replaceOnce(positive, ...negative)),
    boundary: layout(art(combination, topology, true, part)),
    malformed: refused,
    malformedEdit,
    repairEdit,
  };
}
