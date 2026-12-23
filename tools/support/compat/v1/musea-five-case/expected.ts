import type { V1Case } from "../support-matrix.ts";
import { V1_TOPOLOGIES } from "../support-matrix.ts";
import { VITE_SCOPE, VITE_WORKSPACE } from "../vite-five-case/expected.ts";
import { mistake, type Mistake } from "../vite-five-case/frames.ts";
import {
  type ViteCombination,
  type ViteEdit,
  type ViteSources,
  type ViteTopology,
} from "../vite-five-case/plan.ts";
import { viteLayout } from "../vite-five-case/project.ts";
import type { MuseaPreview } from "./page.ts";
import { MUSEA_VARIANTS, type MuseaPart, museaSources } from "./plan.ts";
import type { MuseaServed, MuseaSession } from "./session.ts";

/** The art file has its own scope beside the one of its component. */
export const MUSEA_SCOPE = "data-v-art";
/** A run's scope ids in the order in which a preview shows them. */
export const MUSEA_SCOPES = [VITE_SCOPE, MUSEA_SCOPE] as const;

export interface MuseaBuild {
  status: number;
  /** The static gallery: what it lists, each preview page in a DOM, and its own modules. */
  output: {
    arts: MuseaServed["arts"];
    previews: (MuseaPreview & { art: string; variant: string })[];
    modules: string[];
  } | null;
  error: string | null;
}
export type MuseaMalformed = Omit<MuseaSession["malformed"], "module"> & {
  status: number;
  error: MuseaServed["module"]["error"];
  /** The gallery still serves the art from before the edit. */
  kept: boolean;
};
export interface MuseaRepaired {
  message: MuseaSession["repaired"]["message"];
  arts: MuseaServed["arts"];
  status: number;
  /** The served module is the one from before the edit. */
  restored: boolean;
}
export interface MuseaCase {
  topology: ViteTopology;
  source: string;
  edit: ViteEdit | null;
  /** Where the authored mistake is, as `line:column`, for a failing case. */
  range: string | null;
  observed: MuseaBuild | MuseaMalformed | MuseaRepaired;
}
export interface MuseaObservation {
  combination: string;
  vue: string;
  cases: { case: V1Case; rows: MuseaCase[] }[];
}

const TITLE = "Probe 雪🌸";
const COLOR = "rgb(4, 5, 6)";
const RELOAD = { type: "full-reload" };

/**
 * Each preview after `clicks` clicks. Vue 3 passes the art's scope and listener
 * to a component with one root only; a Vue 2 component always has one root.
 */
function markup(
  { host }: ViteCombination,
  boundary: boolean,
  count: number,
  nuxt: boolean,
): string[] {
  const own = `${VITE_SCOPE}=""`;
  const outer = `${MUSEA_SCOPE}=""`;
  const legacy = host === "vue2";
  const button = (label: string, inherited: string) =>
    legacy
      ? `<button ${own} title="雪🌸" class="probe"${inherited}>雪🌸 ${label} ${count}</button>`
      : `<button ${own} class="probe" title="雪🌸"${inherited}>雪🌸 ${label} ${count}</button>`;
  const text = (body: string) =>
    legacy ? `<p ${outer} class="art">${body}</p>` : `<p class="art" ${outer}>${body}</p>`;
  const variant = (name: string, body: string) => `<div data-variant="${name}">${body}</div>`;
  // Nuxt's link takes the art's scope too; its text follows the art's own element.
  const linked = (href: string, body: string, rest: string) =>
    nuxt ? `<a data-nuxt-link="" href="${href}" ${outer}>${body} ${rest}</a>` : body;
  if (!boundary)
    return [
      variant(
        "Primary 雪🌸",
        button("hit", ` ${outer}`) +
          (legacy ? " " : "") +
          linked("/next", text(`${count}`), "雪🌸 /api Ada 雪 /雪"),
      ),
      variant("Default", button("default", ` ${outer}`)),
    ];
  const last =
    count > 1 ? `<p ${own} class="probe">&lt;/div&gt; {{ raw }}</p>` : `<p ${own}>idle</p>`;
  const roots = button("default", "") + last;
  const shown = `&lt;/div&gt; {{ raw }} ${legacy ? count : 1}`;
  return [
    variant(
      "State: &quot;雪🌸&quot; / <b>",
      legacy
        ? `<div ${own} ${outer}>${roots}</div>  ${text(shown)}`
        : roots + linked("/a?q=%E9%9B%AA+%26", text(shown), "true"),
    ),
    variant("Text", text("雪🌸 &lt;b&gt;")),
  ];
}

function build(
  combination: ViteCombination,
  topology: ViteTopology,
  boundary: boolean,
  part: MuseaPart,
): MuseaBuild {
  const { root, probe } = viteLayout(combination, topology);
  const names = MUSEA_VARIANTS[boundary ? "boundary" : "positive"];
  const [mounted, clicked] = [1, 2].map((count) =>
    markup(combination, boundary, count, part === "nuxt"),
  );
  const art = `${VITE_WORKSPACE}/${root}/src/Probe.art.vue`;
  // Musea finds a linked component by the path the art names; Vue 2's plugin by its real one.
  const linked = topology === "symlink" && combination.host !== "vue2";
  const component = linked ? `${root}/src/components/Probe.vue` : probe;
  return {
    status: 0,
    output: {
      arts: [{ title: TITLE, variants: [...names] }],
      previews: names.map((variant, index) => ({
        art: "src/Probe.art.vue",
        variant,
        mounted: mounted![index]!,
        clicked: clicked![index]!,
        color: mounted![index]!.includes('class="art"') ? COLOR : null,
        warnings: [],
      })),
      modules: [
        ...(part === "nuxt" ? [`${VITE_WORKSPACE}/${root}/musea.preview.ts`] : []),
        `${VITE_WORKSPACE}/${component}`,
        ...(combination.host === "vue2" ? [] : names.map((name) => `variant:${art}:${name}`)),
        `art:${art}`,
      ],
    },
    error: null,
  };
}

interface Failures {
  negative: { range: string; error: string };
  malformed: Pick<MuseaMalformed, "status" | "error" | "kept" | "overlay" | "terminal"> & {
    range: string;
  };
}

/** Vue 3's variants are compiled with the art, each mistake at its place in the file. */
function compiled(sources: ViteSources, file: string): Failures {
  const range = ({ line, column }: Mistake) => `${line}:${column + 1}`;
  const message = (at: Mistake) =>
    `[musea] Failed to compile variant "Primary 雪🌸" in ${file}:\n  - ${at.message}`;
  const negative = mistake(
    sources.negative,
    "<p ",
    "v-else",
    "v-else/v-else-if has no adjacent v-if.",
  );
  const malformed = mistake(
    sources.malformed,
    "{{ ",
    "clicks +",
    "Error parsing JavaScript expression: Unexpected token",
  );
  const error = {
    plugin: "vite-plugin-musea",
    message: message(malformed),
    id: file,
    frame: malformed.frame,
    loc: { file, line: malformed.line, column: malformed.column },
  };
  return {
    negative: {
      range: range(negative),
      error: [
        "Build failed with 1 error:",
        "",
        `[plugin vite-plugin-musea] ${file}:${negative.line}:${negative.column}`,
        `Error: ${message(negative)}`,
        negative.frame,
      ].join("\n"),
    },
    malformed: {
      range: range(malformed),
      status: 500,
      error,
      kept: false,
      overlay: { type: "error", error },
      terminal: [],
    },
  };
}

/** The art's own syntax fails before any variant; a running gallery keeps the last good art. */
function parsed(sources: ViteSources): Failures {
  const refused = "[musea] Failed to process src/Probe.art.vue: ";
  const second = (source: string, tag: string) =>
    source.slice(0, source.lastIndexOf(tag)).split("\n").length;
  const negative = second(sources.negative, "<variant>");
  const malformed = second(sources.malformed, "<variant ");
  return {
    negative: {
      range: `${negative}:3`,
      error: `${refused}Missing required 'name' attribute in <variant> block at line ${negative}`,
    },
    malformed: {
      range: `${malformed}:3`,
      status: 200,
      error: null,
      kept: true,
      overlay: null,
      terminal: [`${refused}Parse error at line ${malformed}: Missing </variant> closing tag`],
    },
  };
}

export function museaExpectation(
  combination: ViteCombination,
  part: MuseaPart = "vite-gallery",
): MuseaObservation {
  const rows = {
    positive: [] as MuseaCase[],
    negative: [] as MuseaCase[],
    boundary: [] as MuseaCase[],
    "malformed-edit": [] as MuseaCase[],
    repair: [] as MuseaCase[],
  };
  const arts = [{ title: TITLE, variants: [...MUSEA_VARIANTS.positive] }];
  for (const topology of V1_TOPOLOGIES) {
    const sources = museaSources(combination, topology, undefined, part);
    const file = `${VITE_WORKSPACE}/${viteLayout(combination, topology).root}/src/Probe.art.vue`;
    const { negative, malformed } =
      combination.host === "vue2" ? parsed(sources) : compiled(sources, file);
    const row = (source: string, observed: MuseaCase["observed"]): MuseaCase => ({
      topology,
      source,
      edit: null,
      range: null,
      observed,
    });
    rows.positive.push(row(sources.positive, build(combination, topology, false, part)));
    rows.boundary.push(row(sources.boundary, build(combination, topology, true, part)));
    rows.negative.push({
      ...row(sources.negative, { status: 1, output: null, error: negative.error }),
      range: negative.range,
    });
    const { range, ...observed } = malformed;
    rows["malformed-edit"].push({
      ...row(sources.malformed, { ...observed, arts, message: RELOAD }),
      edit: sources.malformedEdit,
      range,
    });
    rows.repair.push({
      ...row(sources.positive, { message: RELOAD, arts, status: 200, restored: true }),
      edit: sources.repairEdit,
    });
  }
  return {
    combination: combination.id,
    vue: combination.vue,
    cases: Object.entries(rows).map(([name, list]) => ({ case: name as V1Case, rows: list })),
  };
}
