import assert from "node:assert/strict";
import { type V1_TOPOLOGIES, type buildV1SupportMatrix } from "../support-matrix.ts";
import { hostComponent, hostNegative, type ViteHost } from "./hosts.ts";

export const VITE_SFC_KINDS = ["sfc-js", "sfc-ts", "sfc-jsx", "sfc-tsx"] as const;
export const VITE_MODULE_KINDS = [
  "jsx-explicit-include",
  "tsx-explicit-include",
  "jsx",
  "tsx",
] as const;
export type ViteKind = (typeof VITE_SFC_KINDS)[number] | (typeof VITE_MODULE_KINDS)[number];
export type ViteTopology = (typeof V1_TOPOLOGIES)[number];

/** The Vue mode comes from the matrix row; the installed Vue is an observation, not a pin. */
export interface ViteCombination {
  id: string;
  kind: ViteKind;
  vue: string;
  backend: string;
  vapor: boolean;
  /** The extension of the component's file; `jsx` and `tsx` are whole modules. */
  extension: "vue" | "jsx" | "tsx";
  typed: boolean;
  /** The compiler that owns the component, when that is not Vize. */
  host: ViteHost | null;
}

/** The frozen fixture of each Vue mode, which installs that Vue, its Vite and its hosts. */
export const VITE_VUE_FIXTURES: Readonly<Record<string, string>> = {
  "3.x": "vue-3.x",
  "3.6+-vapor": "vue-3.6",
  "2.7": "vue-2.7",
};

type Matrix = ReturnType<typeof buildV1SupportMatrix>;

/** The declared Vite rows this producer runs, in matrix order. */
export function viteCombinations(matrix: Matrix): ViteCombination[] {
  return matrix.combinations.flatMap(({ id, product, sourceKind, vue, backend }) => {
    const sfc = VITE_SFC_KINDS.find((value) => value === sourceKind);
    const module = VITE_MODULE_KINDS.find((value) => value === sourceKind);
    const kind = sfc ?? module;
    if (product !== "vite" || !kind) return [];
    // Vapor templates are not among them yet.
    if (sfc && backend === "vapor" && !kind.endsWith("sx")) return [];
    const vapor = backend === "vapor";
    const extension = module ? (module.startsWith("tsx") ? "tsx" : "jsx") : "vue";
    const typed = extension === "tsx" || kind === "sfc-ts" || kind === "sfc-tsx";
    const jsxHost = vapor ? "vue-jsx-vapor" : "vue-jsx";
    const host =
      backend === "host-vdom" ? "vue2" : kind === "jsx" || kind === "tsx" ? jsxHost : null;
    return [{ id, kind, vue, backend, vapor, extension, typed, host }];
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
 * A component written as a JSX module, in the documented form: a function bound
 * to a name. Vapor reads props from an inline type only, so its plain JSX
 * declares none, and the parent's label falls through to a single root.
 */
function moduleComponent({ typed, vapor }: ViteCombination, boundary: boolean): string {
  const fallback = '"雪🌸 default"';
  const type = typed ? ": { label?: string }" : "";
  const [parameter, label] = vapor
    ? typed
      ? [`props${type}`, `{props.label ?? ${fallback}}`]
      : ["", "雪🌸 static"]
    : [`{ label = ${fallback} }${type}`, "{label}"];
  const button = `<button class="probe" title="雪🌸" onClick={() => count.value++}>${label} {count.value}</button>`;
  return lines(
    'import { ref } from "vue";',
    `const Probe = (${parameter}) => {`,
    typed ? "  const count = ref<number>(1);" : "  const count = ref(1);",
    typed ? "  const empty: string[] = [];" : "  const empty = [];",
    '  const text = "</div> {{ raw }}";',
    ...(boundary
      ? [
          "  return <>",
          `    ${button}`,
          "    {empty.map((item) => <p key={item}>{item}</p>)}",
          '    {count.value > 1 ? <p class="probe">{text}</p> : <p>idle</p>}',
          "  </>;",
        ]
      : [`  return ${button};`]),
    "};",
    "export default Probe;",
  );
}

/**
 * Vapor JSX in an SFC is a whole component, exported from a plain script. The
 * SFC compiler erases the types that Vapor JSX would read its props from, so it
 * declares none, and the parent's label falls through to its single root.
 */
function vaporJsx({ kind, typed }: ViteCombination, boundary: boolean): string {
  const button = `<button class="probe" title="雪🌸" onClick={() => count.value++}><em>雪🌸 static</em> {count.value}</button>`;
  return lines(
    `<script lang="${kind.slice(4)}">`,
    'import { ref } from "vue";',
    "export default () => {",
    typed ? "  const count = ref<number>(1);" : "  const count = ref(1);",
    typed ? "  const empty: string[] = [];" : "  const empty = [];",
    '  const text = "</div> {{ raw }}";',
    ...(boundary
      ? [
          "  return <>",
          `    ${button}`,
          "    {empty.map((item) => <p key={item}>{item}</p>)}",
          '    {count.value > 1 ? <p class="probe">{text}</p> : <p>idle</p>}',
          "  </>;",
        ]
      : [`  return ${button};`]),
    "};",
    "</script>",
    ...STYLE,
  );
}

/** The element whose closing tag the negative JSX case gets wrong. */
export const jsxTag = ({ extension }: ViteCombination) => (extension === "vue" ? "em" : "button");

/** Whether the component itself is JSX: a module, or an SFC that is one Vapor script. */
export const isJsxComponent = ({ extension, kind, vapor }: ViteCombination) =>
  extension !== "vue" || (vapor && kind.endsWith("sx"));

/**
 * One component per source kind. Every one takes a prop from an SFC parent, owns
 * state, and carries a scoped style, so one page proves script, template, style
 * and the parent boundary together. `boundary` leaves the prop out, renders two
 * roots and an empty list, and keeps markup-like text inside a string.
 */
function component(combination: ViteCombination, boundary: boolean): string {
  const { kind, vapor, typed, host } = combination;
  if (host) return hostComponent(host, typed, boundary);
  if (combination.extension !== "vue") return moduleComponent(combination, boundary);
  if (isJsxComponent(combination)) return vaporJsx(combination, boundary);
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
  const jsx = isJsxComponent(combination);
  const [whole, broken] = jsx
    ? ["{count.value}", "{count.value + }"]
    : ["{{ count }}", "{{ count + }}"];
  const malformedEdit = replaceOnce(positive, whole, broken);
  const malformed = applyViteEdit(positive, malformedEdit);
  const repairEdit = replaceOnce(malformed, broken, whole);
  assert.equal(applyViteEdit(malformed, repairEdit), positive);
  const wrong = combination.host
    ? hostNegative(combination.host, combination.typed)
    : jsx
      ? { before: `</${jsxTag(combination)}>`, after: "</i>" }
      : { before: "<button ", after: "<button v-else " };
  return {
    positive,
    negative: applyViteEdit(positive, replaceOnce(positive, wrong.before, wrong.after)),
    boundary: layout(component(combination, true)),
    malformed,
    malformedEdit,
    repairEdit,
  };
}
