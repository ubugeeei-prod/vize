import type { V1Case } from "../support-matrix.ts";
import { V1_TOPOLOGIES } from "../support-matrix.ts";
import { ART_MISTAKES, MUSEA_VARIANTS, museaSources } from "../musea-five-case/plan.ts";
import { VITE_WORKSPACE } from "../vite-five-case/expected.ts";
import type { ViteCombination, ViteEdit, ViteTopology } from "../vite-five-case/plan.ts";
import { viteLayout } from "../vite-five-case/project.ts";
import type { McpAnswer, McpAnswers, McpPhase } from "./session.ts";

export interface McpObserved extends McpPhase {
  status: number | null;
}
export interface McpCase {
  topology: ViteTopology;
  source: string;
  edit: ViteEdit | null;
  /** Where the authored mistake is, as `line:column`, for a failing case. */
  range: string | null;
  observed: McpObserved;
}
export interface McpObservation {
  combination: string;
  vue: string;
  cases: { case: V1Case; rows: McpCase[] }[];
}

const TITLE = "Probe 雪🌸";
const lines = (...text: string[]) => text.join("\n");

/** The art file as a client names it: from the workspace, which is the server's project. */
export const artPath = (combination: ViteCombination, topology: ViteTopology) =>
  `${viteLayout(combination, topology).root}/src/Probe.art.vue`;

/** The variant that a client asks for by name. */
export const askedVariant = (boundary: boolean) =>
  MUSEA_VARIANTS[boundary ? "boundary" : "positive"][boundary ? 0 : 1];

interface Shown {
  name: string;
  template: string;
}

/** The authored markup of each variant, with the line ends of its file. */
function variants(boundary: boolean, eol: string): Shown[] {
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
  return names.map((name, index) => ({ name, template: templates[index]!.join(eol) }));
}

/** Storybook's module for the art; a story's export is what of its name an identifier may hold. */
function stories(specifier: string, shown: Shown[], eol: string): string {
  const identifiers: Record<string, string> = {
    "Primary 雪🌸": "Primary雪",
    'State: "雪🌸" / <b>': "State雪B",
  };
  const story = ({ name, template }: Shown, index: number) => {
    const identifier = identifiers[name];
    return lines(
      `export const ${identifier ?? name}: __MuseaStory = {`,
      ...(identifier ? [`  name: '${name}',`] : []),
      "  render: (args) => ({",
      "    components: { __museaComponent, Component: __museaComponent, Probe: __museaComponent },",
      "    setup() {",
      "      return { args, Probe, clicks, empty, ref, text };",
      "    },",
      `    template: \`${template}\`,`,
      "  }),",
      // The default variant opens with its source.
      ...(index === 0
        ? [
            "  parameters: {",
            "    docs: {",
            "      canvas: { sourceState: 'shown' },",
            "    },",
            "  },",
          ]
        : []),
      "};",
      "",
      "",
    );
  };
  return (
    lines(
      "import type { Meta, StoryObj } from '@storybook/vue3';",
      `import __museaComponent from '${specifier}';`,
      'import { ref } from "vue";',
      `import Probe from "${specifier}";`,
      "",
      ["const clicks = ref(1);", "const empty = [];", 'const text = "</div> {{ raw }}";'].join(eol),
      "",
      "const __museaMeta: Meta<typeof __museaComponent> = {",
      `  title: 'UI/${TITLE}',`,
      "  component: __museaComponent,",
      "  tags: ['autodocs', 'probe', '雪🌸'],",
      "};",
      "",
      "export default __museaMeta;",
      "type __MuseaStory = StoryObj<typeof __museaMeta>;",
      "",
      "",
    ) + shown.map(story).join("")
  );
}

const markdown = (specifier: string, shown: Shown[]) =>
  lines(
    `# ${TITLE}`,
    "",
    "| | |",
    "|---|---|",
    "| **Category** | `UI` |",
    "| **Tags** | `probe` `雪🌸` |",
    `| **Variants** | ${shown.length} |`,
    "",
    "## Variants",
    "",
    ...shown.flatMap(({ name, template }, index) => [
      `### ${name}${index === 0 ? " `default`" : ""}`,
      "",
      "```vue",
      template,
      "```",
      "",
      "---",
      "",
    ]),
    "## Source",
    "",
    "```",
    specifier,
    "```",
    "",
    "",
  );

function answers(
  combination: ViteCombination,
  topology: ViteTopology,
  boundary: boolean,
): McpAnswers {
  const { specifier, probe } = viteLayout(combination, topology);
  const file = artPath(combination, topology);
  const eol = topology === "crlf" ? "\r\n" : "\n";
  const shown = variants(boundary, eol);
  const names = shown.map(({ name }) => name);
  const uri = (kind: string) => `musea://${kind}/${encodeURIComponent(file)}`;
  const match = {
    matchedBy: "path",
    matchValue: file,
    score: 999,
    reasons: ["exact path match"],
    alternatives: [],
  };
  const component = { title: TITLE, path: file };
  const named = { ...component, componentReference: specifier };
  const answer = (result: unknown): McpAnswer => ({ result });
  // The server reads no bundler configuration, so it cannot follow Vite's alias.
  const aliased = topology === "alias-package-export";
  const controls = aliased
    ? []
    : [{ name: "label", control: "text", required: false, options: [] }];
  return {
    list: answer([
      {
        path: file,
        title: TITLE,
        component: specifier,
        category: "UI",
        status: "ready",
        tags: ["probe", "雪🌸"],
        variantCount: names.length,
        variantNames: names,
        defaultVariant: names[0],
        resources: {
          component: uri("component"),
          docs: uri("docs"),
          source: uri("source"),
          componentSource: uri("component-source"),
          variants: names.map((name) => ({
            name,
            uri: `${uri("variant")}/${encodeURIComponent(name)}`,
          })),
        },
      },
    ]),
    variant: answer({
      component: named,
      match,
      variant: {
        ...shown.find(({ name }) => name === askedVariant(boundary)),
        isDefault: askedVariant(boundary) === names[0],
        skipVrt: false,
      },
      relatedVariants: names,
    }),
    stories: answer({
      component,
      match,
      filename: "Probe.stories.ts",
      code: stories(specifier, shown, eol),
    }),
    docs: answer({
      component,
      match,
      markdown: markdown(specifier, shown),
      variantCount: shown.length,
      title: TITLE,
      category: "UI",
    }),
    analysis: aliased
      ? {
          error: {
            code: -32602,
            message: `MCP error -32602: Component source not found: ${file.replace("Probe.art.vue", "@/Probe.vue")}`,
          },
        }
      : answer({
          component: {
            title: TITLE,
            artPath: file,
            componentReference: specifier,
            componentPath: probe,
          },
          match,
          props: [{ name: "label", type: "string", required: false }],
          emits: [],
        }),
    palette: answer({
      component: named,
      match,
      title: TITLE,
      controls,
      groups: [],
      json: JSON.stringify({ title: TITLE, controls }, null, 2),
      typescript: aliased
        ? "export interface Probe雪Props {\n}\n"
        : "export interface Probe___Props {\n    label?: string;\n}\n",
    }),
    generated: generated(probe),
  };
}

/** A new art file for the component, which needs no art file to exist or to parse. */
const generated = (component: string): McpAnswer => ({
  result: {
    componentPath: component,
    componentName: "Probe",
    artFileContent: lines(
      '<script setup lang="ts">',
      'import Probe from "./Probe.vue";',
      "",
      "defineArtMeta({",
      '  title: "Probe",',
      "});",
      "</script>",
      "",
      "<art>",
      '  <variant name="Default" default>',
      "    <Probe />",
      "  </variant>",
      "",
      "</art>",
      "",
    ),
    variants: [
      { name: "Default", isDefault: true, props: {}, description: "Probe with default props" },
    ],
  },
});

/** An art file that does not parse is no component; the server's log says why. */
function refused(file: string, component: string): McpAnswers {
  const message = `MCP error -32602: No component matched "${file}". Try list_components or search_components first.`;
  const error: McpAnswer = { error: { code: -32602, message } };
  return {
    list: { result: [] },
    variant: error,
    stories: error,
    docs: error,
    analysis: error,
    palette: error,
    generated: generated(component),
  };
}

const STARTED = [
  `[musea-mcp] Starting server for project: ${VITE_WORKSPACE}`,
  "[musea-mcp] Server started",
];

export function mcpExpectation(combination: ViteCombination): McpObservation {
  const rows = {
    positive: [] as McpCase[],
    negative: [] as McpCase[],
    boundary: [] as McpCase[],
    "malformed-edit": [] as McpCase[],
    repair: [] as McpCase[],
  };
  for (const topology of V1_TOPOLOGIES) {
    const sources = museaSources(combination, topology, ART_MISTAKES);
    const file = artPath(combination, topology);
    const component = viteLayout(combination, topology).probe;
    const second = (source: string, tag: string) =>
      source.slice(0, source.lastIndexOf(tag)).split("\n").length;
    const failed = (why: string) => `Failed to parse ${VITE_WORKSPACE}/${file}: Error: ${why}`;
    const row = (source: string, given: McpAnswers, log: string[]): McpCase => ({
      topology,
      source,
      edit: null,
      range: null,
      observed: { status: 0, answers: given, log },
    });
    const negative = second(sources.negative, "<variant>");
    const malformed = second(sources.malformed, "<variant ");
    rows.positive.push(row(sources.positive, answers(combination, topology, false), STARTED));
    rows.boundary.push(row(sources.boundary, answers(combination, topology, true), STARTED));
    rows.negative.push({
      ...row(sources.negative, refused(file, component), [
        ...STARTED,
        failed(`Missing required 'name' attribute in <variant> block at line ${negative}`),
      ]),
      range: `${negative}:3`,
    });
    rows["malformed-edit"].push({
      ...row(sources.malformed, refused(file, component), [
        failed(`Parse error at line ${malformed}: Missing </variant> closing tag`),
      ]),
      edit: sources.malformedEdit,
      range: `${malformed}:3`,
    });
    rows.repair.push({
      ...row(sources.positive, answers(combination, topology, false), []),
      edit: sources.repairEdit,
    });
  }
  return {
    combination: combination.id,
    vue: combination.vue,
    cases: Object.entries(rows).map(([name, list]) => ({ case: name as V1Case, rows: list })),
  };
}
