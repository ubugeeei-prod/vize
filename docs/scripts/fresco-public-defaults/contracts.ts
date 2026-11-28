/** Source owners for the literal default contracts of direct public SFC exports. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { sfcComponentPropDefaults } from "../../../npm/ui/scripts/reference-docs/sfc-component-defaults.ts";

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
        sfcComponentPropDefaults(filename, readFileSync(filename, "utf8"), `${name}Props`, {
          filename: contractFile,
          text: readFileSync(contractFile, "utf8"),
        }),
      ];
    }),
  );
}
