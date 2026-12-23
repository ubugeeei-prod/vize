import path from "node:path";
import type { V1Case } from "../support-matrix.ts";
import { V1_TOPOLOGIES } from "../support-matrix.ts";
import { mistake, type Mistake } from "./frames.ts";
import { hostFailures, vue2Page, type HostFailures } from "./host-expected.ts";
import type { VitePage } from "./page.ts";
import {
  isJsxComponent,
  jsxTag,
  viteSources,
  type ViteCombination,
  type ViteEdit,
  type ViteSources,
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
  /** Where the compiler places the authored mistake, as `line:column`, for a failing case. */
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

const compileFailure = (file: string, { message }: Mistake) =>
  `[vize] Compilation failed in ${file}:\n  - ${message}`;

/**
 * The dev server maps a position back through the source map of the module.
 * That map has no entry for the end of a line, so such a position lands on the
 * last character.
 */
const servedColumn = (source: string, { line, column }: Mistake) =>
  Math.min(column, source.split(/\r?\n/u)[line - 1]!.length - 1);

function servedError(plugin: string, file: string, source: string, at: Mistake): ViteServedError {
  return {
    plugin,
    message: compileFailure(file, at),
    id: file,
    frame: at.frame,
    loc: { file, line: at.line, column: servedColumn(source, at) },
  };
}

function page(combination: ViteCombination, boundary: boolean): VitePage {
  const { kind, extension, vapor, typed, host } = combination;
  if (host === "vue2") return vue2Page(VITE_SCOPE, boundary);
  const module = extension !== "vue";
  const scope = module ? "" : ` ${VITE_SCOPE}=""`;
  const jsx = isJsxComponent(combination);
  // Vapor reads props from an inline type, which only a TSX module can keep.
  const undeclared = !host && jsx && vapor && !(module && typed);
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
  const css =
    combination.host === "vue2"
      ? `\n.probe[${VITE_SCOPE}] { color: rgb(1, 2, 3);\n}`
      : `.probe[${VITE_SCOPE}]{color: rgb(1, 2, 3);}`;
  return {
    status: 0,
    output: {
      files: ["app.js", ...(styled ? ["index.css"] : []), "index.html"],
      modules: [probe, `${root}/src/App.vue`, `${root}/src/${entry}`, `${root}/index.html`].map(
        (file) => `${VITE_WORKSPACE}/${file}`,
      ),
      css: styled ? css : null,
      page: page(combination, boundary),
    },
    error: null,
  };
}

/** What Vize says of the two mistakes, and where it places them. */
function vizeMistakes(combination: ViteCombination, { negative, malformed }: ViteSources) {
  if (isJsxComponent(combination)) {
    const closing = `Expected corresponding JSX closing tag for '${jsxTag(combination)}'.`;
    return {
      negative: mistake(negative, "</", "i", closing),
      malformed: mistake(malformed, "{count.value + ", "}", "Unexpected token"),
    };
  }
  const branch = "v-else/v-else-if has no adjacent v-if.";
  const expression = "Error parsing JavaScript expression:";
  if (combination.vapor) {
    // Vapor lists what is wrong with a template and places it where the template starts.
    const listed = (source: string, message: string) =>
      mistake(source, "<template>", "", `Vapor template compilation errors: ["${message}"]`);
    return {
      negative: listed(negative, branch),
      malformed: listed(malformed, `${expression} invalid expression`),
    };
  }
  return {
    negative: mistake(negative, "<button ", "v-else", branch),
    malformed: mistake(malformed, "{{ ", "count +", `${expression} Unexpected token`),
  };
}

/** How a build and the dev server pass those mistakes on. */
export function vizeFailures(
  combination: ViteCombination,
  sources: ViteSources,
  file: string,
): HostFailures {
  const { negative, malformed } = vizeMistakes(combination, sources);
  const refused = [
    "Build failed with 1 error:",
    "",
    `[plugin ${plugin(combination)}] ${file}:${negative.line}:${negative.column}`,
    `VizeSfcCompileError: ${compileFailure(file, negative)}`,
    negative.frame,
  ].join("\n");
  return {
    negative,
    refused,
    malformed,
    served: servedError(plugin(combination), file, sources.malformed, malformed),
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
    const { root, probe, url } = viteLayout(combination, topology);
    const file = `${VITE_WORKSPACE}/${probe}`;
    const range = ({ line, column }: Mistake) => `${line}:${column + 1}`;
    // Vize's own JSX modules do not accept their update, so the parent does.
    const accepted = combination.extension === "vue" || combination.host ? url : "/src/App.vue";
    const message: ViteUpdate = {
      type: "update",
      updates: [{ type: "js-update", path: accepted, acceptedPath: accepted }],
    };
    const failures = combination.host
      ? hostFailures(combination.host, sources, topology, {
          file,
          local: path.posix.relative(root, probe),
        })
      : vizeFailures(combination, sources, file);
    const error = failures.served;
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
      range: range(failures.negative),
      observed: {
        status: 1,
        output: null,
        error: failures.refused,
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
      range: range(failures.malformed),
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
