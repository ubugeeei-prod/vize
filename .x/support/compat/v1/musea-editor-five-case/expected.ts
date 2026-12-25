import type { V1Case } from "../support-matrix.ts";
import { V1_TOPOLOGIES } from "../support-matrix.ts";
import { ART_MISTAKES, MUSEA_VARIANTS, museaSources } from "../musea-five-case/plan.ts";
import type { ViteCombination, ViteEdit, ViteTopology } from "../vite-five-case/plan.ts";
import { viteLayout } from "../vite-five-case/project.ts";
import type { ArtToken } from "./look.ts";

/** What Musea's own parser reads in the file that the editor shows. */
export type ParsedArt =
  | { title: string; component: string; category: string; tags: string[]; variants: Variant[] }
  | { error: string };
interface Variant {
  name: string;
  template: string;
  isDefault: boolean;
}

export interface EditorObserved {
  /** How the one window that opened every file ended. */
  status: number;
  language: string;
  /** The extension reports nothing; a mistake shows as a different highlight. */
  diagnostics: string[];
  tokens: ArtToken[];
  parsed: ParsedArt;
}
export interface EditorCase {
  topology: ViteTopology;
  source: string;
  edit: ViteEdit | null;
  /** Where the authored mistake is, as `line:column`, for a failing case. */
  range: string | null;
  observed: EditorObserved;
}
export interface EditorObservation {
  combination: string;
  vue: string;
  cases: { case: V1Case; rows: EditorCase[] }[];
}

const TITLE = "Probe 雪🌸";
const TAG = {
  begin: "punctuation.definition.tag.begin.html",
  end: "punctuation.definition.tag.end.html",
};
const QUOTE = {
  begin: "punctuation.definition.string.begin.html",
  end: "punctuation.definition.string.end.html",
};
const EXPRESSION = "meta.embedded.expression.vue";

const open = (name: string, scope: string): ArtToken[] => [
  ["<", TAG.begin],
  [name, scope],
];
const end = (text = ">"): ArtToken[] => [[text, TAG.end]];
const close = (name: string, scope: string): ArtToken[] => [
  ["</", TAG.begin],
  [name, scope],
  ...end(),
];
const html = (name: string): [string, string] => [name, "entity.name.tag.html"];
const code = (text: string): ArtToken => [text, EXPRESSION];

/** An attribute of Musea's own tags has no scope on its `=`; one of HTML has. */
const string = (value: string, quote = '"'): ArtToken[] => {
  const scope = `string.quoted.${quote === '"' ? "double" : "single"}.html`;
  return [
    [quote, `${scope} ${QUOTE.begin}`],
    [value, scope],
    [quote, `${scope} ${QUOTE.end}`],
  ];
};
const own = (tag: "art" | "variant", name: string, value: string, quote?: string): ArtToken[] => [
  [name, `entity.other.attribute-name.${tag}.vue`],
  ["=", ""],
  ...string(value, quote),
];
const EQUALS: ArtToken = ["=", "punctuation.separator.key-value.html"];
const attribute = (name: string, value: string): ArtToken[] => [
  [name, "entity.other.attribute-name.html"],
  EQUALS,
  ...string(value),
];
/** A directive's value is code between plain quotes. */
const directive = (name: ArtToken[], value: string): ArtToken[] => [
  ...name,
  EQUALS,
  ['"', QUOTE.begin],
  code(value),
  ['"', QUOTE.end],
];
const CLICK = directive(
  [
    ["@", "punctuation.definition.directive.vue"],
    ["click", "entity.other.attribute-name.event.vue"],
  ],
  "clicks++",
);
const paragraph = (...inside: ArtToken[]): ArtToken[] => [
  ...open(...html("p")),
  ...attribute("class", "art"),
  ...end(),
  ...inside,
  ...close(...html("p")),
];

type Mistake = "unnamed" | "unclosed" | null;
const VARIANT = "entity.name.tag.variant.vue";

function variant(
  name: string | null,
  first: boolean,
  body: ArtToken[],
  quote?: string,
): ArtToken[] {
  return [
    ...open("variant", VARIANT),
    ...(name === null ? [] : own("variant", "name", name, quote)),
    ...(first
      ? [["default", "entity.other.attribute-name.variant.vue keyword.other.art.vue"] as ArtToken]
      : []),
    ...end(),
    ...body,
    ...close("variant", VARIANT),
  ];
}

function variants(boundary: boolean, mistake: Mistake): ArtToken[] {
  if (boundary)
    return [
      ...variant(
        MUSEA_VARIANTS.boundary[0],
        true,
        [
          ...open(...html("Probe")),
          ...CLICK,
          ...end("/>"),
          ...open(...html("i")),
          ...directive([["v-for", "keyword.control.directive.vue"]], "item in empty"),
          ...directive(
            [
              [":", "punctuation.definition.directive.vue"],
              ["key", "entity.other.attribute-name.binding.vue"],
            ],
            "item",
          ),
          ...end(),
          code("{{ item }}"),
          ...close(...html("i")),
          ...paragraph(code("{{ text }}"), code("{{ clicks }}")),
        ],
        "'",
      ),
      ...variant(
        MUSEA_VARIANTS.boundary[1],
        false,
        paragraph(
          ["雪🌸 ", ""],
          ["&lt;", "constant.character.entity.html"],
          ["b", ""],
          ["&gt;", "constant.character.entity.html"],
        ),
      ),
    ];
  const second = variant(mistake === "unnamed" ? null : MUSEA_VARIANTS.positive[1], false, [
    ...open(...html("Probe")),
    ...end("/>"),
  ]);
  return [
    ...variant(MUSEA_VARIANTS.positive[0], true, [
      ...open(...html("Probe")),
      ...attribute("label", "雪🌸 hit"),
      ...CLICK,
      ...end("/>"),
      ...paragraph(code("{{ clicks }}")),
    ]),
    ...(mistake === "unclosed" ? second.slice(0, -3) : second),
  ];
}

/** Every token of the art file. An open variant takes the rest of the file as its markup. */
function tokens(specifier: string, boundary: boolean, mistake: Mistake): ArtToken[] {
  const script = [
    'import { ref } from "vue";',
    `import Probe from ${JSON.stringify(specifier)};`,
    "const clicks = ref(1);",
    "const empty = [];",
    'const text = "</div> {{ raw }}";',
  ].join("");
  const style = ".art { color: rgb(4, 5, 6); }";
  const unclosed = mistake === "unclosed";
  const STYLE = "entity.name.tag.style.html";
  return [
    ...open("script", "entity.name.tag.script.html"),
    ["setup", "entity.other.attribute-name.html"],
    ...end(),
    [script, "meta.embedded.block.javascript"],
    ...close("script", "entity.name.tag.script.html"),
    ...open("art", "entity.name.tag.art.vue"),
    ...own("art", "title", TITLE),
    ...own("art", "category", "UI"),
    ...own("art", "tags", "probe, 雪🌸"),
    ...end(),
    ...variants(boundary, mistake),
    ...(unclosed ? close(...html("art")) : close("art", "entity.name.tag.art.vue")),
    ...(unclosed ? open(...html("style")) : open("style", STYLE)),
    unclosed ? [" scoped", ""] : ["scoped", "entity.other.attribute-name.html"],
    ...end(),
    [style, unclosed ? "" : "meta.embedded.block.css"],
    ...(unclosed ? close(...html("style")) : close("style", STYLE)),
  ];
}

/** The parsed art names what the editor highlights, with the line ends of its file. */
function parsed(specifier: string, boundary: boolean, eol: string): ParsedArt {
  const names = MUSEA_VARIANTS[boundary ? "boundary" : "positive"];
  const templates = boundary
    ? [
        [
          '<Probe @click="clicks++" />',
          '    <i v-for="item in empty" :key="item">{{ item }}</i>',
          '    <p class="art">{{ text }} {{ clicks }}</p>',
        ],
        ['<p class="art">雪🌸 &lt;b&gt;</p>'],
      ]
    : [
        ['<Probe label="雪🌸 hit" @click="clicks++" />', '    <p class="art">{{ clicks }}</p>'],
        ["<Probe />"],
      ];
  return {
    title: TITLE,
    component: specifier,
    category: "UI",
    tags: ["probe", "雪🌸"],
    variants: names.map((name, index) => ({
      name,
      template: templates[index]!.join(eol),
      isDefault: index === 0,
    })),
  };
}

export function editorExpectation(combination: ViteCombination): EditorObservation {
  const rows = {
    positive: [] as EditorCase[],
    negative: [] as EditorCase[],
    boundary: [] as EditorCase[],
    "malformed-edit": [] as EditorCase[],
    repair: [] as EditorCase[],
  };
  for (const topology of V1_TOPOLOGIES) {
    const sources = museaSources(combination, topology, ART_MISTAKES);
    const { specifier } = viteLayout(combination, topology);
    const eol = topology === "crlf" ? "\r\n" : "\n";
    const line = (source: string, tag: string) =>
      source.slice(0, source.lastIndexOf(tag)).split("\n").length;
    const row = (
      source: string,
      boundary = false,
      mistake: Mistake = null,
      error?: string,
    ): EditorCase => ({
      topology,
      source,
      edit: null,
      range: null,
      observed: {
        status: 0,
        language: "art-vue",
        diagnostics: [],
        tokens: tokens(specifier, boundary, mistake),
        parsed: error === undefined ? parsed(specifier, boundary, eol) : { error },
      },
    });
    const negative = line(sources.negative, "<variant>");
    const malformed = line(sources.malformed, "<variant ");
    rows.positive.push(row(sources.positive));
    rows.boundary.push(row(sources.boundary, true));
    rows.negative.push({
      ...row(
        sources.negative,
        false,
        "unnamed",
        `Missing required 'name' attribute in <variant> block at line ${negative}`,
      ),
      range: `${negative}:3`,
    });
    rows["malformed-edit"].push({
      ...row(
        sources.malformed,
        false,
        "unclosed",
        `Parse error at line ${malformed}: Missing </variant> closing tag`,
      ),
      edit: sources.malformedEdit,
      range: `${malformed}:3`,
    });
    rows.repair.push({ ...row(sources.positive), edit: sources.repairEdit });
  }
  return {
    combination: combination.id,
    vue: combination.vue,
    cases: Object.entries(rows).map(([name, list]) => ({ case: name as V1Case, rows: list })),
  };
}
