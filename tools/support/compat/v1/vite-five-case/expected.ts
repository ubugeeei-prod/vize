import type { V1Case } from "../support-matrix.ts";
import { V1_TOPOLOGIES } from "../support-matrix.ts";
import type { VitePage } from "./page.ts";
import {
  replaceOnce,
  viteSources,
  type ViteCombination,
  type ViteEdit,
  type ViteTopology,
} from "./plan.ts";
import { viteLayout } from "./project.ts";
import type { ViteServed, ViteServedError, ViteUpdate } from "./session.ts";

/** Scope ids hash the machine's paths, so a run's one id is written as this. */
export const VITE_SCOPE = "data-v-scope";
/** The project directory of a run, wherever that machine put it. */
export const VITE_WORKSPACE = "<workspace>";

export interface ViteBuild {
  status: number;
  /** Emitted files, and the project's own modules in bundle order. */
  output: { files: string[]; modules: string[]; css: string; page: VitePage } | null;
  error: string | null;
}
export interface ViteMalformed {
  message: ViteUpdate;
  served: ViteServed;
  overlay: ViteUpdate;
}
export interface ViteRepaired {
  message: ViteUpdate;
  status: number;
  /** The served module is the one from before the edit, HMR kind aside. */
  restored: boolean;
}
export interface ViteCase {
  topology: ViteTopology;
  source: string;
  edit: ViteEdit | null;
  /** Where the authored mistake is, as `line:column`, for a failing case. */
  range: string | null;
  observed: ViteBuild | ViteMalformed | ViteRepaired;
}
export interface ViteObservation {
  combination: string;
  vue: string;
  cases: { case: V1Case; rows: ViteCase[] }[];
}

const PLUGIN = "vite-plugin-vize:sfc";

/** Vite's code frame for `length` columns at `offset`: two lines each side. */
export function codeFrame(source: string, offset: number, length: number) {
  const before = source.slice(0, offset).split(/\r?\n/u);
  const line = before.length;
  const column = before.at(-1)!.length;
  const text = source.split(/\r?\n/u);
  const frame: string[] = [];
  for (let at = Math.max(1, line - 2); at <= Math.min(text.length, line + 2); at++) {
    frame.push(`${String(at).padEnd(3)}|  ${text[at - 1]}`.trimEnd());
    if (at === line) frame.push(`   |  ${" ".repeat(column)}${"^".repeat(length)}`);
  }
  return { line, column, frame: frame.join("\n") };
}

interface Mistake {
  message: string;
  line: number;
  column: number;
  frame: string;
}

function mistake(source: string, anchor: string, message: string): Mistake {
  const { start } = replaceOnce(source, anchor, anchor);
  const { line, column, frame } = codeFrame(source, start, anchor.trimEnd().length);
  return { message: `${message} (${line}:${column + 1})`, line, column, frame };
}

const compileFailure = (file: string, { message }: Mistake) =>
  `[vize] Compilation failed in ${file}:\n  - ${message}`;

function servedError(file: string, at: Mistake): ViteServedError {
  return {
    plugin: PLUGIN,
    message: compileFailure(file, at),
    id: file,
    frame: at.frame,
    loc: { file, line: at.line, column: at.column },
  };
}

function page(combination: ViteCombination, boundary: boolean): VitePage {
  const jsx = combination.kind.endsWith("sx");
  const label = boundary ? "default" : "hit";
  const text = jsx ? `<em ${VITE_SCOPE}="">雪🌸 ${label}</em>` : `雪🌸 ${label}`;
  const render = (count: number) => {
    const button = `<button ${VITE_SCOPE}="" class="probe" title="雪🌸">${text} ${count}</button>`;
    if (!boundary) return button;
    return count > 1
      ? `${button}<p ${VITE_SCOPE}="" class="probe">&lt;/div&gt; {{ raw }}</p>`
      : `${button}<p ${VITE_SCOPE}="">idle</p>`;
  };
  return { mounted: render(1), clicked: render(2), unmounted: "", warnings: [] };
}

function build(combination: ViteCombination, topology: ViteTopology, boundary: boolean): ViteBuild {
  const { root, probe, entry } = viteLayout(combination, topology);
  return {
    status: 0,
    output: {
      files: ["app.js", "index.css", "index.html"],
      modules: [probe, `${root}/src/App.vue`, `${root}/src/${entry}`, `${root}/index.html`].map(
        (file) => `${VITE_WORKSPACE}/${file}`,
      ),
      css: `.probe[${VITE_SCOPE}]{color: rgb(1, 2, 3);}`,
      page: page(combination, boundary),
    },
    error: null,
  };
}

export function viteExpectation(combination: ViteCombination): ViteObservation {
  const cases: ViteObservation["cases"] = [
    { case: "positive", rows: [] },
    { case: "negative", rows: [] },
    { case: "boundary", rows: [] },
    { case: "malformed-edit", rows: [] },
    { case: "repair", rows: [] },
  ];
  for (const topology of V1_TOPOLOGIES) {
    const sources = viteSources(combination, topology);
    const { probe, url } = viteLayout(combination, topology);
    const file = `${VITE_WORKSPACE}/${probe}`;
    const range = ({ line, column }: Mistake) => `${line}:${column + 1}`;
    const message: ViteUpdate = {
      type: "update",
      updates: [{ type: "js-update", path: url, acceptedPath: url }],
    };
    const negative = mistake(sources.negative, "v-else ", "v-else/v-else-if has no adjacent v-if.");
    const malformed = mistake(
      sources.malformed,
      "count + ",
      "Error parsing JavaScript expression: Unexpected token",
    );
    const error = servedError(file, malformed);
    const [positive, refused, boundary, broken, repaired] = cases;
    positive!.rows.push({
      topology,
      source: sources.positive,
      edit: null,
      range: null,
      observed: build(combination, topology, false),
    });
    refused!.rows.push({
      topology,
      source: sources.negative,
      edit: null,
      range: range(negative),
      observed: {
        status: 1,
        output: null,
        error: [
          "Build failed with 1 error:",
          "",
          `[plugin ${PLUGIN}] ${file}:${negative.line}:${negative.column}`,
          `VizeSfcCompileError: ${compileFailure(file, negative)}`,
          negative.frame,
        ].join("\n"),
      },
    });
    boundary!.rows.push({
      topology,
      source: sources.boundary,
      edit: null,
      range: null,
      observed: build(combination, topology, true),
    });
    broken!.rows.push({
      topology,
      source: sources.malformed,
      edit: sources.malformedEdit,
      range: range(malformed),
      observed: {
        message,
        served: { status: 500, code: null, error },
        overlay: { type: "error", error },
      },
    });
    repaired!.rows.push({
      topology,
      source: sources.positive,
      edit: sources.repairEdit,
      range: null,
      observed: { message, status: 200, restored: true },
    });
  }
  return { combination: combination.id, vue: combination.vue, cases };
}
