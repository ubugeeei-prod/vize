import type { V1Case } from "../support-matrix.ts";
import { V1_TOPOLOGIES } from "../support-matrix.ts";
import { VITE_SCOPE, VITE_WORKSPACE, vizeFailures } from "../vite-five-case/expected.ts";
import {
  viteSources,
  type ViteCombination,
  type ViteEdit,
  type ViteTopology,
} from "../vite-five-case/plan.ts";
import { viteLayout } from "../vite-five-case/project.ts";
import type { NuxtServed } from "./dev.ts";
import type { NuxtPage } from "./page.ts";

export interface NuxtBuild {
  status: number;
  /** The project's own modules in each bundle's order, and the page they serve. */
  output: { bundles: { name: string; modules: string[] }[]; page: NuxtPage } | null;
  error: string | null;
}
export interface NuxtMalformed {
  page: NuxtServed["page"];
  module: NuxtServed["module"];
  report: string;
}
export interface NuxtRepaired {
  page: NuxtServed["page"];
  status: number;
  /** The served module is the one from before the edit, HMR kind aside. */
  restored: boolean;
}
export interface NuxtCase {
  topology: ViteTopology;
  source: string;
  edit: ViteEdit | null;
  /** Where the authored mistake is, as `line:column`, for a failing case. */
  range: string | null;
  observed: NuxtBuild | NuxtMalformed | NuxtRepaired;
}
export interface NuxtObservation {
  combination: string;
  vue: string;
  cases: { case: V1Case; rows: NuxtCase[] }[];
}

/** The component's markup; the server writes a scope id without a value. */
function markup(
  { vapor }: ViteCombination,
  count: number,
  boundary: boolean,
  server: boolean,
): string {
  const scope = server ? VITE_SCOPE : `${VITE_SCOPE}=""`;
  const label = boundary ? "default" : "hit";
  const text = `雪🌸 ${label} ${count}</button>`;
  // The app's root is a Vapor component then too, and marks the range of its page.
  const page = (html: string) => (vapor ? `<!--[-->${html}<!--]-->` : html);
  // The server merges what the parent passes into a single root.
  if (!boundary) return page(`<button title="雪🌸" class="probe" ${scope}>${text}`);
  const list = "<!--[--><!--]-->";
  const last =
    count > 1 ? `<p ${scope} class="probe">&lt;/div&gt; {{ raw }}</p>` : `<p ${scope}>idle</p>`;
  const button = `<button class="probe" title="雪🌸" ${scope}>`;
  return page(`${vapor ? "<!--[$-->" : "<!--[-->"}${button}${text}${list}${last}<!--]-->`);
}

function build(combination: ViteCombination, topology: ViteTopology, boundary: boolean): NuxtBuild {
  const { root, probe } = viteLayout(combination, topology);
  const modules = [probe, `${root}/src/App.vue`].map((file) => `${VITE_WORKSPACE}/${file}`);
  return {
    status: 0,
    output: {
      bundles: ["client", "ssr"].map((name) => ({ name, modules })),
      page: {
        server: markup(combination, 1, boundary, true),
        css: `.probe[${VITE_SCOPE}]{color:#010203}`,
        mounted: markup(combination, 1, boundary, false),
        clicked: markup(combination, 2, boundary, false),
        // Vapor leaves the opening marks of hydrated ranges, whichever compiler wrote the page.
        unmounted: combination.vapor && boundary ? "<!--[$--><!--[-->" : "",
        warnings: [],
      },
    },
    error: null,
  };
}

export function nuxtExpectation(combination: ViteCombination): NuxtObservation {
  const rows = {
    positive: [] as NuxtCase[],
    negative: [] as NuxtCase[],
    boundary: [] as NuxtCase[],
    "malformed-edit": [] as NuxtCase[],
    repair: [] as NuxtCase[],
  };
  for (const topology of V1_TOPOLOGIES) {
    const sources = viteSources(combination, topology);
    const file = `${VITE_WORKSPACE}/${viteLayout(combination, topology).probe}`;
    const { negative, refused, malformed, served } = vizeFailures(combination, sources, file);
    const row = (source: string, observed: NuxtCase["observed"]): NuxtCase => ({
      topology,
      source,
      edit: null,
      range: null,
      observed,
    });
    const at = ({ line, column }: { line: number; column: number }) => `${line}:${column + 1}`;
    rows.positive.push(row(sources.positive, build(combination, topology, false)));
    rows.boundary.push(row(sources.boundary, build(combination, topology, true)));
    rows.negative.push({
      ...row(sources.negative, { status: 1, output: null, error: refused }),
      range: at(negative),
    });
    rows["malformed-edit"].push({
      ...row(sources.malformed, {
        page: {
          status: 500,
          html: null,
          error: `Vite Error: Compilation failed in ${file}:`,
        },
        module: { status: 404, code: null },
        report: served.message,
      }),
      edit: sources.malformedEdit,
      range: at(malformed),
    });
    rows.repair.push({
      ...row(sources.positive, {
        page: { status: 200, html: markup(combination, 1, false, true), error: null },
        status: 200,
        restored: true,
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
