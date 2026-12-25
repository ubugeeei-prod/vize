/** What each authored document variant holds and what a correct server says about it. */
export const LSP_VUE_LINES = {
  "2.7": { mode: "2.7", runtime: "vue-2.7", removedApis: false },
  "3.x": { mode: "3", runtime: "vue-3.x", removedApis: true },
} as const;
export type LspVueLine = keyof typeof LSP_VUE_LINES;

export type Position = { line: number; character: number };
export type Range = { start: Position; end: Position };
export type Diagnostic = {
  range: Range;
  severity: number;
  code?: string | number;
  codeDescription?: { href: string };
  source: string;
  message: string;
};
/** `anchor` occurs once in the document and contains the reported `token`. */
export type Finding = { anchor: string; token: string; details: Omit<Diagnostic, "range"> };

export const typeFinding = (
  anchor: string,
  token: string,
  code: number,
  message: string,
  severity = 1,
): Finding => ({
  anchor,
  token,
  details: { code, message, severity, source: "vize/types" },
});

export type Variant = "clean" | "wrong" | "edge" | "half-typed" | "broken";
export const INITIALIZERS: Record<Variant, string> = {
  clean: "label.length",
  wrong: "label.missing",
  edge: "label.𠮷野",
  "half-typed": "label.",
  broken: "",
};

/** What the checker reports on the initializer each variant leaves behind. */
export function initializerFindings(variant: Variant): Finding[] {
  const absent = (name: string) =>
    typeFinding("label." + name, name, 2339, `Property '${name}' does not exist on type 'string'.`);
  return {
    clean: [],
    wrong: [absent("missing")],
    edge: [absent("𠮷野")],
    "half-typed": [typeFinding("label.;", ";", 1003, "Identifier expected.")],
    broken: [typeFinding("= ;", ";", 1109, "Expression expected.")],
  }[variant];
}

/** Vue 3 removed `.native`, which Vue 2.7 needs to reach a child's root element. */
export const NATIVE_MODIFIER: Finding = {
  anchor: "@click.native",
  token: "native",
  details: {
    code: "vue/no-deprecated-v-on-native-modifier",
    codeDescription: {
      href: "https://eslint.vuejs.org/rules/no-deprecated-v-on-native-modifier.html",
    },
    message:
      ".native modifier on v-on is deprecated and was removed in Vue 3\n\nHelp: Vue 3 removed the .native modifier: listeners that are not declared component events fall through to the root element automatically. Remove .native (e.g. @click.native -> @click).",
    severity: 1,
    source: "vize/lint",
  },
};
