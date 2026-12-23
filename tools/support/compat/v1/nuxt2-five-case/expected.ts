import type { V1Case } from "../support-matrix.ts";
import { V1_TOPOLOGIES } from "../support-matrix.ts";
import type { NuxtPage } from "../nuxt-five-case/page.ts";
import { VITE_SCOPE, VITE_WORKSPACE } from "../vite-five-case/expected.ts";
import { hostFailures } from "../vite-five-case/host-expected.ts";
import {
  viteSources,
  type ViteCombination,
  type ViteEdit,
  type ViteTopology,
} from "../vite-five-case/plan.ts";
import { viteLayout, type ViteLayout } from "../vite-five-case/project.ts";
import type { Nuxt2Served } from "./dev.ts";
import { NUXT2_LIST, NUXT2_RULE, nuxt2Sources } from "./plan.ts";

/** One finding of Vize's lint, with its place in the source. */
export interface Nuxt2Finding {
  file: string;
  code: string | null;
  severity: string;
  message: string;
  range: string;
  length: number;
}
export interface Nuxt2Build {
  status: number;
  /** The project's own modules in each bundle, and what its compilation reported. */
  bundles: { name: string; errors: string[]; modules: string[] }[];
  page: NuxtPage | null;
  /** Vize's lint, run with the config that Vize's module wrote during the build. */
  lint: { status: number; findings: Nuxt2Finding[] };
}
export interface Nuxt2Case {
  topology: ViteTopology;
  source: string;
  edit: ViteEdit | null;
  /** Where the authored mistake is, as `line:column`, for a failing case. */
  range: string | null;
  observed: Nuxt2Build | Nuxt2Served;
}
export interface Nuxt2Observation {
  combination: string;
  vue: string;
  cases: { case: V1Case; rows: Nuxt2Case[] }[];
}

/** Vue 2.7 writes the class last and has one root; the server's scope has no value. */
function markup(count: number, boundary: boolean, server: boolean): string {
  const scope = server ? VITE_SCOPE : `${VITE_SCOPE}=""`;
  const label = boundary ? "default" : "hit";
  const button = `<button title="雪🌸" class="probe" ${scope}>雪🌸 ${label} ${count}</button>`;
  if (!boundary) return button;
  const text =
    count > 1 ? `<p ${scope} class="probe">&lt;/div&gt; {{ raw }}</p>` : `<p ${scope}>idle</p>`;
  return `<div ${scope}>${button}  ${text}</div>`;
}

const MISSING_KEY = `Elements in iteration expect to have 'v-bind:key' directives.
    Details:
      Element: <i>
    Help:
      Why: The :key attribute helps Vue's virtual DOM efficiently track and update list items.
      
      Fix: Add a unique identifier as the key:
      
      <li v-for="item in items" :key="item.id">
        {{ item.name }}
      </li>
      
      Best practices:
      - Use unique, stable identifiers (like database IDs)
      - Avoid using array index as key when list order may change
      - Keys must be primitive values (string or number)`;
const CODE = `vize(${NUXT2_RULE})`;

/** Nuxt's compiler refuses the second `count` twice, and then has no script to load. */
function refused(combination: ViteCombination, topology: ViteTopology, negative: string) {
  const file = { file: "Probe.vue", local: "" };
  const sources = { ...viteSources(combination, topology), negative };
  const { refused: text } = hostFailures("vue2", sources, topology, file);
  return [
    `Module Error (from vue-loader/lib/index.js):\n${text}`,
    `Module Error (from vue-loader/lib/loaders/templateLoader.js):\n${text}`,
    "Module build failed (from vue-loader/lib/index.js):\nTypeError: Cannot read properties of null (reading 'content')",
  ];
}

/** Vue 2.7 draws the template without its indent, and its first line is empty. */
function unfinished(malformed: string): string {
  const line = malformed
    .split(/\r?\n/u)
    .find((text) => text.includes(NUXT2_LIST))!
    .trimStart();
  const caret = " ".repeat(line.indexOf("{{ n +")) + "^".repeat("{{ n + }}".length);
  return [
    "Module Error (from vue-loader/lib/loaders/templateLoader.js):",
    "(Emitted value instead of an instance of Error) ",
    "",
    "  Errors compiling template:",
    "",
    "  invalid expression: Unexpected token ')' in",
    "",
    "    _s(n +)",
    "",
    "  Raw expression: {{ n + }}",
    "",
    "",
    "  1  |  ",
    `  2  |  ${line}`,
    `     |  ${caret}`,
    "  3  |  ",
    "",
  ].join("\n");
}

/** The start tag that Vize underlines. */
const LIST_LENGTH = '<i v-for="n in count">'.length;
const isBeside = ({ root, probe }: ViteLayout) => !probe.startsWith(`${root}/`);
const relative = (layout: ViteLayout) =>
  isBeside(layout)
    ? `${VITE_WORKSPACE}/${layout.probe}`
    : layout.probe.slice(layout.root.length + 1);

function place(source: string, anchor: string): string {
  const before = source.slice(0, source.indexOf(anchor));
  return `${before.split("\n").length}:${before.length - before.lastIndexOf("\n")}`;
}

export function nuxt2Expectation(combination: ViteCombination): Nuxt2Observation {
  const rows = {
    positive: [] as Nuxt2Case[],
    negative: [] as Nuxt2Case[],
    boundary: [] as Nuxt2Case[],
    "malformed-edit": [] as Nuxt2Case[],
    repair: [] as Nuxt2Case[],
  };
  for (const topology of V1_TOPOLOGIES) {
    const sources = nuxt2Sources(combination, topology);
    const layout = viteLayout(combination, topology);
    const modules = [
      layout.probe,
      `${layout.root}/src/App.vue`,
      `${layout.root}/src/pages/index.vue`,
    ]
      .map((file) => `${VITE_WORKSPACE}/${file}`)
      .toSorted();
    const row = (source: string, observed: Nuxt2Case["observed"]): Nuxt2Case => ({
      topology,
      source,
      edit: null,
      range: null,
      observed,
    });
    const build = (boundary: boolean): Nuxt2Build => ({
      status: 0,
      bundles: ["client", "server"].map((name) => ({ name, errors: [], modules })),
      page: {
        server: markup(1, boundary, true),
        css: `.probe[${VITE_SCOPE}]{color:#010203}`,
        mounted: markup(1, boundary, false),
        clicked: markup(2, boundary, false),
        unmounted: markup(2, boundary, false),
        warnings: [],
      },
      lint: { status: 0, findings: [] },
    });
    const negative = place(sources.negative, NUXT2_LIST);
    const malformed = place(sources.malformed, NUXT2_LIST);
    rows.positive.push(row(sources.positive, build(false)));
    rows.boundary.push(row(sources.boundary, build(true)));
    const file = `${VITE_WORKSPACE}/${layout.probe}`;
    // A linked component is linted where the app sees it.
    const seen = topology === "symlink" ? "src/components/Probe.vue" : relative(layout);
    const found = { file: seen, severity: "error" };
    rows.negative.push({
      ...row(sources.negative, {
        status: 1,
        // The server's bundle waits for a client that never comes.
        bundles: [
          { name: "client", errors: refused(combination, topology, sources.negative), modules },
        ],
        page: null,
        lint: {
          status: 1,
          findings: [
            {
              ...found,
              code: null,
              message: "Identifier `count` has already been declared",
              range: place(sources.negative, "count = ref"),
              length: "count".length,
            },
            { ...found, code: CODE, message: MISSING_KEY, range: negative, length: LIST_LENGTH },
          ],
        },
      }),
      range: negative,
    });
    const compiler = unfinished(sources.malformed);
    const shown = isBeside(layout) ? file : relative(layout);
    rows["malformed-edit"].push({
      ...row(sources.malformed, {
        status: 200,
        html: "<!---->",
        compiled: [
          {
            name: "client",
            errors: [compiler, `${shown}:${malformed}  error  ${MISSING_KEY} (${CODE})\n`],
          },
          { name: "server", errors: [compiler] },
        ],
      }),
      edit: sources.malformedEdit,
      range: malformed,
    });
    rows.repair.push({
      ...row(sources.positive, {
        status: 200,
        html: markup(1, false, true),
        compiled: ["client", "server"].map((name) => ({ name, errors: [] })),
      }),
      edit: sources.repairEdit,
    });
  }
  return {
    combination: combination.id,
    vue: combination.vue,
    cases: Object.entries(rows).map(([name, list]) => ({ case: name as V1Case, rows: list })),
  };
}
