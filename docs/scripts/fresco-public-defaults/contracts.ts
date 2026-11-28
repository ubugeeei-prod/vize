/** Source owners for the default contracts of direct public SFC exports. */
import { readFileSync } from "node:fs";
import { posix, resolve } from "node:path";

import { sfcComponentPropDefaults } from "../../../npm/ui/scripts/reference-docs/sfc-component-defaults.ts";
import { componentPropDefaults } from "../../../npm/ui/scripts/reference-docs/component-defaults.ts";

export const frescoGenericDefaultContracts = [
  { name: "Select", count: 11 },
  { name: "List", count: 9 },
  { name: "Menu", count: 9 },
  { name: "Tabs", count: 10 },
  { name: "Tree", count: 12 },
] as const;

export const frescoSfcDefaultContracts = [
  { name: "Divider", count: 5, contract: "layout-primitive-types.ts" },
  { name: "Stack", count: 5, contract: "layout-primitive-types.ts" },
  { name: "Link", count: 4, contract: "display-primitive-types.ts" },
  { name: "Badge", count: 4, contract: "display-primitive-types.ts" },
  { name: "Spinner", count: 5, contract: "display-primitive-types.ts" },
  { name: "Alert", count: 4, contract: "presentational-primitive-types.ts" },
  { name: "Avatar", count: 7, contract: "presentational-primitive-types.ts" },
  { name: "Breadcrumb", count: 4, contract: "presentational-primitive-types.ts" },
  { name: "Card", count: 8, contract: "presentational-primitive-types.ts" },
  { name: "Header", count: 7, contract: "presentational-primitive-types.ts" },
  { name: "Tooltip", count: 6, contract: "presentational-primitive-types.ts" },
  { name: "ScrollBox", count: 9, contract: "scroll-types.ts", file: "ScrollBox.vue" },
  { name: "ScrollBar", count: 7, contract: "scroll-types.ts", file: "ScrollBar.vue" },
  { name: "Newline", count: 1, contract: "text-utility-types.ts" },
  { name: "Transform", count: 1, contract: "text-utility-types.ts" },
  {
    name: "FrameBuffer",
    count: 9,
    contract: "frame-buffer-types.ts",
    dependencies: ["../protocol.ts"],
  },
  { name: "Markdown", count: 6, contract: "markdown-types.ts" },
  { name: "Slider", count: 17, contract: "slider-types.ts" },
] as const;

/** Read each source contract from the checkout, preserving real SFC import binding. */
export function frescoSfcDefaults() {
  const directory = resolve(import.meta.dirname, "../../../npm/fresco/src/components");
  return Object.fromEntries(
    frescoSfcDefaultContracts.map((entry) => {
      const { name, contract } = entry;
      const filename = resolve(directory, "file" in entry ? entry.file : `Fresco${name}.vue`);
      const contractFile = resolve(directory, contract);
      return [
        name,
        sfcComponentPropDefaults(
          filename,
          readFileSync(filename, "utf8"),
          `${name}Props`,
          { filename: contractFile, text: readFileSync(contractFile, "utf8") },
          "dependencies" in entry
            ? entry.dependencies.map((dependency) => {
                const filename = resolve(directory, dependency);
                return { filename, text: readFileSync(filename, "utf8") };
              })
            : [],
        ),
      ];
    }),
  );
}

/** Public implementation and interface source paths shared by metadata and runtime admission. */
export function frescoPublicPropSources() {
  const prefix = "npm/fresco/src/components/";
  return [
    ...frescoGenericDefaultContracts.map(({ name, count }) => ({
      name,
      count,
      source: `${prefix}Fresco${name}.vue`,
      contract: `${prefix}${name}.ts`,
      dependencies: [] as string[],
    })),
    ...frescoSfcDefaultContracts.map((entry) => ({
      name: entry.name,
      count: entry.count,
      source: `${prefix}${"file" in entry ? entry.file : `Fresco${entry.name}.vue`}`,
      contract: `${prefix}${entry.contract}`,
      dependencies:
        "dependencies" in entry
          ? entry.dependencies.map((dependency) => posix.join(prefix, dependency))
          : [],
    })),
  ];
}

/** Read all source-owned defaults enrolled by the fresh packed public consumer. */
export function frescoPublicDefaults() {
  const root = resolve(import.meta.dirname, "../../..");
  return {
    ...Object.fromEntries(
      frescoGenericDefaultContracts.map(({ name }) => {
        const filename = `npm/fresco/src/components/${name}.ts`;
        return [
          name,
          componentPropDefaults(
            filename,
            readFileSync(resolve(root, filename), "utf8"),
            `${name}Props`,
            name,
          ),
        ];
      }),
    ),
    ...frescoSfcDefaults(),
  };
}
