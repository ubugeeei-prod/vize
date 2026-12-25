import { authoredProject, type AuthoredFinding, type AuthoredStep } from "./check-five-case.ts";
import { buildV1SupportMatrix } from "./support-matrix.ts";

const layouts = ["crlf", "symlink", "unicode 雪🌸"] as const;
/** `src/symlink` points here, so TypeScript reaches those files through a link. */
export const MAPPER_LINK_TARGET = "linked";

export function mapperSelectors() {
  return buildV1SupportMatrix().caseSelectors.filter((row) => row.product === "content-mapper");
}

/** A finding in the format of `tsc --pretty false`, with the mapper's own code. */
function diagnostic(file: string, { line, column, message }: AuthoredFinding): string {
  const typescript = /^\[(TS\d+)\] (.+)$/u.exec(message);
  const [code, text] = typescript ? typescript.slice(1) : ["vize100002", message];
  return `${file}(${line},${column}): error ${code}: ${text}\n`;
}

function step({ files, edits, findings }: AuthoredStep) {
  return {
    files,
    edits,
    status: findings.length > 0 ? 2 : 0,
    stdout: files
      .flatMap(({ file }) => findings.map((finding) => diagnostic(file, finding)))
      .join(""),
  };
}

export function mapperProjects() {
  const combinations = new Map(mapperSelectors().map((row) => [row.combinationId, row.vue]));
  return [...combinations].map(([combination, vue]) => {
    const { mode, cases, control } = authoredProject(vue, "vue", layouts);
    return {
      combination,
      vue,
      tsconfig: {
        compilerOptions: {
          lib: ["ESNext", "DOM"],
          module: "ESNext",
          moduleResolution: "Bundler",
          noEmit: true,
          strict: true,
          target: "ESNext",
          types: [],
        },
        vueCompilerOptions: { target: mode.target },
        contentMappers: [{ package: "vize", extensions: [".vue"] }],
        include: ["src"],
      },
      cases: cases.map((row) => ({
        id: `${combination}/${row.case}`,
        case: row.case,
        ...step(row),
      })),
      control: step(control),
    };
  });
}

export type MapperProject = ReturnType<typeof mapperProjects>[number];
