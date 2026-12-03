/** Prospective source-specific fixtures; never inferred from measurement output. */
export const DIRECT_CALLS = [0, 1, 4, 8, 9, 16, 64] as const;
export type Family = "nonreactive" | "reactive" | "setup-shadow";
export type Path = "bindings" | "public-effects" | "compile-request" | "cache-cold" | "cache-warm";
export const PATHS: readonly Path[] = [
  "bindings",
  "public-effects",
  "compile-request",
  "cache-cold",
  "cache-warm",
];
export interface Fixture {
  readonly id: string;
  readonly family: Family;
  readonly lang: "js" | "jsx" | "ts" | "tsx";
  readonly directCalls: number;
  readonly expectedEdges: number;
  readonly expectedOrdinaryBindings: number;
  readonly expectedSetupBindings: number;
  readonly ordinary: string;
  readonly setup: string;
  readonly source: string;
}
function fixture(
  family: Family,
  calls: number,
  lang: Fixture["lang"] = "ts",
  suffix = "",
): Fixture {
  let ordinary = "";
  let setup = "";
  if (family === "nonreactive") {
    setup = "function plain(value){return value;} const source=0;";
    for (let index = 0; index < calls; index++) setup += `const value${index}=plain(source);`;
  } else if (family === "reactive") {
    setup =
      "import {ref,computed} from 'vue';" +
      (calls === 0 ? "const source=0;" : "const source=ref(0);");
    for (let index = 1; index < calls; index++)
      setup += `const value${index}=computed(()=>source.value);`;
  } else {
    ordinary =
      "import {ref as r,computed as c} from 'vue';" +
      (calls === 0 ? "const source=0;" : "const source=r(0);");
    setup = "function c(value){return value;}";
    for (let index = 1; index < calls; index++) setup += `const value${index}=c(()=>source.value);`;
  }
  setup += suffix;
  const id = `${family}-${lang}-${calls}${suffix.length === 0 ? "" : "-grammar"}`;
  const script = (text: string, selected: boolean): string =>
    text.length === 0 ? "" : `<script${selected ? " setup" : ""} lang="${lang}">${text}</script>`;
  return Object.freeze({
    id,
    family,
    lang,
    directCalls: calls,
    expectedEdges: family === "reactive" ? Math.max(0, calls - 1) : 0,
    expectedOrdinaryBindings: family === "setup-shadow" ? 3 : 0,
    expectedSetupBindings:
      (family === "nonreactive"
        ? calls + 2
        : family === "reactive"
          ? Math.max(3, calls + 2)
          : Math.max(1, calls)) + (suffix.length === 0 ? 0 : 1),
    ordinary,
    setup,
    source: `<!--帧🧪-->\r\n${script(ordinary, false)}${script(setup, true)}<template><div>{{ source }}</div></template>`,
  });
}
export const FIXTURES: readonly Fixture[] = Object.freeze([
  ...(["nonreactive", "reactive", "setup-shadow"] as const).flatMap((family) =>
    DIRECT_CALLS.map((calls) => fixture(family, calls)),
  ),
  fixture("reactive", 4, "js", "const view=source;"),
  fixture("reactive", 4, "jsx", "const view=<span>{source.value}</span>;"),
  fixture("reactive", 4, "ts", "const view:number=source.value;"),
  fixture("reactive", 4, "tsx", "const view=<span>{source.value}</span>;"),
]);
export interface Cell {
  readonly id: string;
  readonly path: Path;
  readonly fixture: Fixture;
  readonly repetitions: number;
}
const repetitions: Readonly<Record<Path, number>> = {
  bindings: 2048,
  "public-effects": 512,
  "compile-request": 128,
  "cache-cold": 512,
  "cache-warm": 4096,
};
export const CELLS: readonly Cell[] = Object.freeze(
  PATHS.flatMap((path) =>
    FIXTURES.map((fixture) =>
      Object.freeze({
        id: `${path}--${fixture.id}`,
        path,
        fixture,
        repetitions: repetitions[path],
      }),
    ),
  ),
);
