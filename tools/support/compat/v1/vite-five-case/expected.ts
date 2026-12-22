import type { V1Case } from "../support-matrix.ts";
import { V1_TOPOLOGIES } from "../support-matrix.ts";
import type { VitePage } from "./page.ts";
import {
  isJsxComponent,
  jsxTag,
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
  output: { files: string[]; modules: string[]; css: string | null; page: VitePage } | null;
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

/** SFCs and plain modules belong to different plugins of the package. */
const plugin = ({ extension }: ViteCombination) =>
  extension === "vue" ? "vite-plugin-vize:sfc" : "vite-plugin-vize";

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

/** The mistake is `text`, whose one place in the source is right after `before`. */
function mistake(source: string, before: string, text: string, message: string): Mistake {
  const { start } = replaceOnce(source, before + text, "");
  const { line, column, frame } = codeFrame(source, start + before.length, text.length);
  return { message: `${message} (${line}:${column + 1})`, line, column, frame };
}

const compileFailure = (file: string, { message }: Mistake) =>
  `[vize] Compilation failed in ${file}:\n  - ${message}`;

function servedError(plugin: string, file: string, at: Mistake): ViteServedError {
  return {
    plugin,
    message: compileFailure(file, at),
    id: file,
    frame: at.frame,
    loc: { file, line: at.line, column: at.column },
  };
}

function page(combination: ViteCombination, boundary: boolean): VitePage {
  const { kind, extension, vapor, typed } = combination;
  const module = extension !== "vue";
  const scope = module ? "" : ` ${VITE_SCOPE}=""`;
  const jsx = isJsxComponent(combination);
  // Vapor reads props from an inline type, which only a TSX module can keep.
  const undeclared = jsx && vapor && !(module && typed);
  const label = undeclared ? "static" : boundary ? "default" : "hit";
  const fallthrough = undeclared && !boundary ? ' label="雪🌸 hit"' : "";
  const text =
    kind.startsWith("sfc-") && kind.endsWith("sx")
      ? `<em${scope}>雪🌸 ${label}</em>`
      : `雪🌸 ${label}`;
  const render = (count: number) => {
    const button = `<button${scope} class="probe" title="雪🌸"${fallthrough}>${text} ${count}</button>`;
    if (!boundary) return button;
    return count > 1
      ? `${button}<p${scope} class="probe">&lt;/div&gt; {{ raw }}</p>`
      : `${button}<p${scope}>idle</p>`;
  };
  return { mounted: render(1), clicked: render(2), unmounted: "", warnings: [] };
}

function build(combination: ViteCombination, topology: ViteTopology, boundary: boolean): ViteBuild {
  const { root, probe, entry } = viteLayout(combination, topology);
  const styled = combination.extension === "vue";
  return {
    status: 0,
    output: {
      files: ["app.js", ...(styled ? ["index.css"] : []), "index.html"],
      modules: [probe, `${root}/src/App.vue`, `${root}/src/${entry}`, `${root}/index.html`].map(
        (file) => `${VITE_WORKSPACE}/${file}`,
      ),
      css: styled ? `.probe[${VITE_SCOPE}]{color: rgb(1, 2, 3);}` : null,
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
    // An SFC accepts its own update. A module does not, so its parent does.
    const accepted = combination.extension === "vue" ? url : "/src/App.vue";
    const message: ViteUpdate = {
      type: "update",
      updates: [{ type: "js-update", path: accepted, acceptedPath: accepted }],
    };
    const jsx = isJsxComponent(combination);
    const negative = jsx
      ? mistake(
          sources.negative,
          "</",
          "i",
          `Expected corresponding JSX closing tag for '${jsxTag(combination)}'.`,
        )
      : mistake(sources.negative, "<button ", "v-else", "v-else/v-else-if has no adjacent v-if.");
    const malformed = jsx
      ? mistake(sources.malformed, "{count.value + ", "}", "Unexpected token")
      : mistake(
          sources.malformed,
          "{{ ",
          "count +",
          "Error parsing JavaScript expression: Unexpected token",
        );
    const error = servedError(plugin(combination), file, malformed);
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
          `[plugin ${plugin(combination)}] ${file}:${negative.line}:${negative.column}`,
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
