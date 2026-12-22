import assert from "node:assert/strict";
import { type V1_TOPOLOGIES, type buildV1SupportMatrix } from "../support-matrix.ts";

export const VITE_SFC_KINDS = ["sfc-js", "sfc-ts", "sfc-jsx", "sfc-tsx"] as const;
export type ViteSfcKind = (typeof VITE_SFC_KINDS)[number];
export type ViteTopology = (typeof V1_TOPOLOGIES)[number];

/** The Vue mode comes from the matrix row; the installed Vue is an observation, not a pin. */
export interface ViteCombination {
  id: string;
  kind: ViteSfcKind;
  vue: string;
  backend: string;
  vapor: boolean;
}

/** The package that the runtime fixture installs for each Vue mode. */
export const VITE_VUE_PACKAGES: Readonly<Record<string, string>> = {
  "3.x": "vue",
  "3.6+-vapor": "vue-vapor",
};

type Matrix = ReturnType<typeof buildV1SupportMatrix>;

/** The renderers this producer runs so far. */
const RENDERERS: readonly string[] = ["vdom"];

/** The declared Vite rows this producer runs, in matrix order. */
export function viteCombinations(matrix: Matrix): ViteCombination[] {
  return matrix.combinations.flatMap((row) => {
    const kind = VITE_SFC_KINDS.find((value) => value === row.sourceKind);
    if (row.product !== "vite" || !kind || !RENDERERS.includes(row.backend)) return [];
    return [
      { id: row.id, kind, vue: row.vue, backend: row.backend, vapor: row.backend === "vapor" },
    ];
  });
}

export interface ViteEdit {
  start: number;
  before: string;
  after: string;
}

export function replaceOnce(source: string, before: string, after: string): ViteEdit {
  const start = source.indexOf(before);
  assert.ok(start >= 0, `missing edit anchor: ${before}`);
  assert.equal(source.indexOf(before, start + 1), -1, `ambiguous edit anchor: ${before}`);
  return { start, before, after };
}

export function applyViteEdit(source: string, edit: ViteEdit): string {
  const end = edit.start + edit.before.length;
  assert.equal(source.slice(edit.start, end), edit.before);
  return source.slice(0, edit.start) + edit.after + source.slice(end);
}

const lines = (...text: string[]) => [...text, ""].join("\n");
const STYLE = ["<style scoped>", ".probe { color: rgb(1, 2, 3); }", "</style>"];

/**
 * One component per source kind. Every one takes a prop from an SFC parent, owns
 * state, and carries a scoped style, so one page proves script, template, style
 * and the parent boundary together. `boundary` leaves the prop out, renders two
 * roots and an empty list, and keeps markup-like text inside a string.
 */
function component(combination: ViteCombination, boundary: boolean): string {
  const { kind, vapor } = combination;
  const typed = kind === "sfc-ts" || kind === "sfc-tsx";
  const jsx = kind === "sfc-jsx" || kind === "sfc-tsx";
  const lang = kind === "sfc-js" ? "" : ` lang="${kind.slice(4)}"`;
  const props = typed
    ? [
        'import type { ProbeProps } from "./probe-props";',
        "const {",
        '  label = "雪🌸 default",',
        "} = defineProps<ProbeProps>();",
      ]
    : ["const {", '  label = "雪🌸 default",', "} = defineProps({ label: String });"];
  const state = [
    typed ? "const count = ref<number>(1);" : "const count = ref(1);",
    typed ? "const empty: string[] = [];" : "const empty = [];",
    'const text = "</div> {{ raw }}";',
    ...(jsx ? ["const Label = () => <em>{label}</em>;"] : []),
  ];
  const shown = jsx ? "<Label />" : "{{ label }}";
  const button = `<button class="probe" title="雪🌸" @click="count++">${shown} {{ count }}</button>`;
  const template = boundary
    ? [
        "<template>",
        `  ${button}`,
        '  <p v-for="item in empty" :key="item">{{ item }}</p>',
        '  <p v-if="count > 1" class="probe">{{ text }}</p>',
        "  <p v-else>idle</p>",
        "</template>",
      ]
    : ["<template>", `  ${button}`, "</template>"];
  return lines(
    `<script setup${lang}${vapor ? " vapor" : ""}>`,
    'import { ref } from "vue";',
    ...props,
    ...state,
    "</script>",
    ...template,
    ...STYLE,
  );
}

export interface ViteSources {
  positive: string;
  negative: string;
  boundary: string;
  malformed: string;
  malformedEdit: ViteEdit;
  repairEdit: ViteEdit;
}

export function viteSources(combination: ViteCombination, topology: ViteTopology): ViteSources {
  const layout = (text: string) => (topology === "crlf" ? text.replaceAll("\n", "\r\n") : text);
  const positive = layout(component(combination, false));
  const [whole, broken] = ["{{ count }}", "{{ count + }}"] as const;
  const malformedEdit = replaceOnce(positive, whole, broken);
  const malformed = applyViteEdit(positive, malformedEdit);
  const repairEdit = replaceOnce(malformed, broken, whole);
  assert.equal(applyViteEdit(malformed, repairEdit), positive);
  return {
    positive,
    negative: applyViteEdit(positive, replaceOnce(positive, "<button ", "<button v-else ")),
    boundary: layout(component(combination, true)),
    malformed,
    malformedEdit,
    repairEdit,
  };
}
