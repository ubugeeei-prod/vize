import assert from "node:assert/strict";
import { V1_CASES, buildV1SupportMatrix, type V1Case } from "./support-matrix.ts";

const layouts = ["crlf", "unicode 雪🌸"] as const;
const extensions = { vue: "vue", ts: "ts", "d-ts": "d.ts", "js-allow-js": "js" } as const;
type SourceKind = keyof typeof extensions;

interface VueMode {
  /** `vueCompilerOptions.target` of the project. */
  target: number;
  /** A value and a type that only this mode's `vue` package exports. */
  value: string;
  type: string;
  /** Template syntax that only this mode accepts. */
  attribute: string;
  /** Another mode that must refuse this mode's sources. */
  foreign: string;
  refusals: { value: string; type: string; attribute: string | null };
}

// Keyed by the selector's Vue mode, never by one preferred Vue version.
export const CHECK_VUE_MODES: Readonly<Record<string, VueMode>> = {
  "2.7": {
    target: 2.7,
    value: "del",
    type: "VueConstructor",
    attribute: ' v-on="$listeners"',
    foreign: "3.x",
    refusals: {
      value: `[TS2305] Module '"vue"' has no exported member 'del'.`,
      type: `[TS2305] Module '"vue"' has no exported member 'VueConstructor'.`,
      attribute:
        "[TS2339] Property '$listeners' does not exist on type 'ComponentPublicInstance<{}, {}, {}, {}, {}, {}, {}, {}, false, ComponentOptionsBase<any, any, any, any, any, any, any, any, any, {}, {}, string, {}, {}, {}, string, ComponentProvideOptions>, ... 4 more ..., any>'.",
    },
  },
  "3.x": {
    target: 3,
    value: "createApp",
    type: "App",
    attribute: "",
    foreign: "2.7",
    refusals: {
      value: `[TS2614] Module '"vue"' has no exported member 'createApp'. Did you mean to use 'import createApp from "vue"' instead?`,
      type: `[TS2614] Module '"vue"' has no exported member 'App'. Did you mean to use 'import App from "vue"' instead?`,
      attribute: null,
    },
  },
};

type Finding = { at: string; message: string; offset?: number; template?: string };
type Mutation = { replace: Array<[string, string]>; findings: Finding[] };

const spelling = "[TS2551] Property 'trimm' does not exist on type 'string'. Did you mean 'trim'?";
const assignment = "[TS2322] Type 'string' is not assignable to type 'number'.";

function positive(kind: SourceKind, mode: VueMode): string {
  const imports = `import { ${mode.value}, ref } from "vue";`;
  if (kind === "vue")
    return `<script setup lang="ts">
/* 雪🌸 */
${imports}

const label = ref<string>();
const count: number = 1;
defineExpose({ mode: ${mode.value} });
</script>

<template>
  <!-- 雪🌸 -->
  <div${mode.attribute}>
    <p v-if="label" title="雪🌸">{{ label.trim() }}</p>
    <p v-else title="雪🌸">{{ count.toFixed(1) }}</p>
  </div>
</template>
`;
  if (kind === "d-ts")
    return `/* 雪🌸 */
import type { ${mode.type}, Ref } from "vue";

export declare const app: ${mode.type};
export declare const label: Ref<string>;
export type Pair = ["雪🌸", number];
export declare const count: Pair[1];
`;
  const script = kind === "js-allow-js";
  return `/* 雪🌸 */
${imports}

const label = ${script ? '/** @type {import("vue").Ref<string | undefined>} */ (ref())' : "ref<string>()"};
${script ? "/** @type {number} */\n" : ""}export const count${script ? "" : ": number"} = 1;
export const mode = ${mode.value};
export const read = () => (label.value ? label.value.trim() : "雪🌸");
`;
}

function mutations(kind: SourceKind): Record<"negative" | "boundary" | "malformed-edit", Mutation> {
  if (kind === "vue")
    return {
      negative: {
        replace: [
          ["number = 1", 'number = "雪🌸"'],
          ["label.trim()", "label.trimm()"],
        ],
        findings: [
          { at: "count: number", message: assignment },
          { at: "trimm", message: spelling, template: "" },
        ],
      },
      // The guarded read stays valid; the same read in `v-else` does not.
      boundary: {
        replace: [["count.toFixed(1)", "label.trim()"]],
        findings: [
          { at: "label.trim", message: "[TS18048] 'label' is possibly 'undefined'.", template: "" },
        ],
      },
      "malformed-edit": {
        replace: [["toFixed(1)", "toFixed(1"]],
        findings: [
          {
            at: "count.toFixed(",
            message: "Error parsing JavaScript expression: Expected `)` but found `EOF`",
            template: "",
          },
        ],
      },
    };
  if (kind === "d-ts")
    return {
      negative: {
        replace: [
          ["Ref<string>", "Ref<Missing>"],
          ['"雪🌸", number', '"雪🌸", Absent'],
        ],
        findings: [
          { at: "Missing", message: "[TS2304] Cannot find name 'Missing'." },
          { at: "Absent", message: "[TS2304] Cannot find name 'Absent'." },
        ],
      },
      // The first index past the end of a two-element tuple.
      boundary: {
        replace: [["Pair[1]", "Pair[2]"]],
        findings: [
          {
            at: "2]",
            message: "[TS2493] Tuple type 'Pair' of length '2' has no element at index '2'.",
          },
        ],
      },
      "malformed-edit": {
        replace: [["Ref<string>", "Ref<string"]],
        findings: [{ at: "Ref<string;", offset: 10, message: "[TS1005] '>' expected." }],
      },
    };
  return {
    negative: {
      replace: [
        ["= 1;", '= "雪🌸";'],
        ["value.trim()", "value.trimm()"],
      ],
      findings: [
        { at: "count", message: assignment },
        { at: "trimm", message: spelling },
      ],
    },
    boundary: {
      replace: [[': "雪🌸"', ": label.value.trim()"]],
      findings: [
        { at: "label.value.trim", message: "[TS18048] 'label.value' is possibly 'undefined'." },
      ],
    },
    "malformed-edit": {
      replace: [["trim() :", "trim( :"]],
      findings: [
        { at: "trim( :", offset: 6, message: "[TS1135] Argument expression expected." },
        { at: '"雪🌸"', message: "[TS2554] Expected 0 arguments, but got 1." },
        { at: ");", offset: 1, message: "[TS1005] ':' expected." },
      ],
    },
  };
}

/** A finding in the CLI's own format, at the 1-based UTF-16 column of its last token. */
function diagnostic(text: string, { at, message, offset = 0, template }: Finding): string {
  const index = text.lastIndexOf(at);
  assert.ok(index >= 0, at);
  const lines = text.slice(0, index + offset).split("\n");
  const source = text.split("\n")[lines.length - 1]!.trim();
  return `error:${lines.length}:${lines.at(-1)!.length + 1} ${message}${template === undefined ? "" : ` (source: ${source}${template})`}`;
}

export interface CheckEdit {
  start: number;
  end: number;
  newText: string;
}

/** The one-token UTF-8 edit between two versions of a file. */
function editBetween(before: string, after: string): CheckEdit {
  const [left, right] = [Buffer.from(before), Buffer.from(after)];
  let start = 0;
  while (start < left.length && left[start] === right[start]) start++;
  let tail = 0;
  while (
    tail < Math.min(left.length, right.length) - start &&
    left[left.length - 1 - tail] === right[right.length - 1 - tail]
  )
    tail++;
  return {
    start,
    end: left.length - tail,
    newText: right.subarray(start, right.length - tail).toString("utf8"),
  };
}

export function applyCheckEdit(source: Buffer, edit: CheckEdit): Buffer {
  return Buffer.concat([
    source.subarray(0, edit.start),
    Buffer.from(edit.newText),
    source.subarray(edit.end),
  ]);
}

export function checkSelectors() {
  return buildV1SupportMatrix().caseSelectors.filter(
    (row) => row.product === "vize-check" && Object.hasOwn(extensions, row.sourceKind),
  );
}

function tsconfig(kind: SourceKind, mode: VueMode) {
  return {
    compilerOptions: {
      ...(kind === "js-allow-js" ? { allowJs: true, checkJs: true } : {}),
      lib: ["ESNext", "DOM"],
      module: "ESNext",
      moduleResolution: "Bundler",
      noEmit: true,
      strict: true,
      target: "ESNext",
      types: [],
    },
    vueCompilerOptions: { target: mode.target },
    include: ["src"],
  };
}

/** The complete `vize check --format json` document. */
function report(
  files: Array<{ file: string; diagnostics: string[] }>,
  compilerOptions: ReturnType<typeof tsconfig>["compilerOptions"],
) {
  return {
    files,
    programs: [
      { root: ".", tsconfig: "tsconfig.json", compilerOptions, files: files.map((f) => f.file) },
    ],
    errorCount: files.reduce((total, f) => total + f.diagnostics.length, 0),
    warningCount: 0,
    fileCount: files.length,
  };
}

/** Everything the command prints on stderr, with the project directory replaced. */
function progress(kind: SourceKind, files: string[], diagnostics: string[]) {
  // Script syntax errors come from the fast CLI pass first. That pass cannot
  // finish the semantic diagnostics, so the command repeats it on a session.
  const syntax = diagnostics.flatMap((diagnostic) => {
    const match = /^error:(\d+):(\d+) \[(TS1\d{3})\] (.+)$/u.exec(diagnostic);
    return match && kind !== "vue" ? [match.slice(1)] : [];
  });
  return [
    `Building Corsa virtual project for ${files.length} files under <project>...`,
    `Running Corsa diagnostics for ${files.length} files...`,
    ...files.flatMap((file) =>
      syntax.map(
        ([line, column, code, text]) => `${file}(${line},${column}): error ${code}: ${text}`,
      ),
    ),
    ...(syntax.length > 0
      ? [
          "\u001b[33mwarning:\u001b[0m corsa: Corsa CLI fast path unavailable; degraded to the slower project-session API (check failure: corsa error (exit code 2): Corsa CLI semantic diagnostics are incomplete after a syntax error:). Type checking continues on a slower path.",
        ]
      : []),
    "",
  ].join("\n");
}

function step(kind: SourceKind, mode: VueMode, text: string, diagnostics: string[]) {
  const files = layouts.map((layout) => ({
    file: `src/${layout}/Probe.${extensions[kind]}`,
    text: layout === "crlf" ? text.replaceAll("\n", "\r\n") : text,
  }));
  return {
    files,
    edits: null as CheckEdit[] | null,
    status: diagnostics.length > 0 ? 1 : 0,
    progress: progress(
      kind,
      files.map((f) => f.file),
      diagnostics,
    ),
    report: report(
      files.map(({ file }) => ({ file, diagnostics })),
      tsconfig(kind, mode).compilerOptions,
    ),
  };
}

function project(vue: string, kind: SourceKind, combination: string) {
  const mode = CHECK_VUE_MODES[vue];
  assert.ok(mode, `no vize check mode for Vue ${vue}`);
  const good = positive(kind, mode);
  const changes = mutations(kind);
  const cases = V1_CASES.map((name: V1Case) => {
    const mutation = name === "positive" || name === "repair" ? null : changes[name];
    let text = good;
    for (const [from, to] of mutation?.replace ?? []) {
      assert.ok(text.includes(from), from);
      text = text.replace(from, () => to);
    }
    const run = step(
      kind,
      mode,
      text,
      (mutation?.findings ?? []).map((finding) => diagnostic(text, finding)),
    );
    return { id: `${combination}/${name}`, case: name, ...run };
  });
  const clean = cases.find((row) => row.case === "positive")!;
  const broken = cases.find((row) => row.case === "malformed-edit")!;
  const repaired = cases.find((row) => row.case === "repair")!;
  broken.edits = clean.files.map((f, i) => editBetween(f.text, broken.files[i]!.text));
  repaired.edits = broken.files.map((f, i) => editBetween(f.text, repaired.files[i]!.text));
  // The clean sources of the other mode prove which Vue this project checks.
  const other = CHECK_VUE_MODES[mode.foreign]!;
  const foreign = positive(kind, other);
  const name = kind === "d-ts" ? other.type : other.value;
  const refusals = [
    diagnostic(foreign, {
      at: `${name}, ${kind === "d-ts" ? "Ref" : "ref"} }`,
      message: kind === "d-ts" ? other.refusals.type : other.refusals.value,
    }),
  ];
  if (kind === "vue" && other.refusals.attribute !== null)
    refusals.push(
      diagnostic(foreign, {
        at: "$listeners",
        message: other.refusals.attribute,
        template: "; binding: v-on",
      }),
    );
  return {
    combination,
    vue,
    tsconfig: tsconfig(kind, mode),
    cases,
    control: step(kind, mode, foreign, refusals),
  };
}

export function checkProjects() {
  const combinations = new Map(checkSelectors().map((row) => [row.combinationId, row]));
  return [...combinations.values()].map((row) =>
    project(row.vue, row.sourceKind as SourceKind, row.combinationId),
  );
}

export type CheckProject = ReturnType<typeof checkProjects>[number];
export type CheckStep = CheckProject["cases"][number];
