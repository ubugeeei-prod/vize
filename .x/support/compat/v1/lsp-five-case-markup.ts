import {
  INITIALIZERS,
  initializerFindings,
  LSP_VUE_LINES,
  typeFinding,
  type Finding,
  type LspVueLine,
  type Variant,
} from "./lsp-five-case-findings.ts";

/** A render-function module: the JSX of its own component misses a prop when it is wrong. */
export function jsxModule(kind: "jsx" | "tsx", line: LspVueLine, variant: Variant) {
  const { removedApis } = LSP_VUE_LINES[line];
  const hook = removedApis && variant !== "wrong" ? "unmounted" : "destroyed";
  const card = variant === "wrong" ? "<Card />" : "<Card size={count} />";
  const text = [
    "/* 雪🌸 */",
    'import { defineComponent } from "vue";',
    'import { label } from "@shared/label";',
    `/* 🌸 */ export const count${kind === "tsx" ? ": number" : ""} = ${INITIALIZERS[variant]};`,
    "const Card = defineComponent({",
    "  props: { size: { type: Number, required: true } },",
    "  render: () => <i />,",
    "});",
    `/* 🌸 */ export default defineComponent({ ${hook}() {}, render: () => <p title="雪🌸">{label} ${card}</p> });`,
    "",
  ];
  const unexpected = (anchor: string): Finding => ({
    anchor,
    token: ";",
    details: { message: "Unexpected token", severity: 1, source: "vize/jsx" },
  });
  // The parser owns a module it cannot read; an unfinished member name still checks.
  if (variant === "broken") return { text, findings: [unexpected("= ;")] };
  const findings = initializerFindings(variant);
  if (variant === "half-typed") findings.unshift(unexpected("label.;"));
  if (variant === "wrong") {
    findings.push(typeFinding("<Card />", "Card", 2345, "Missing required prop `size`."));
    if (removedApis)
      findings.push(typeFinding("destroyed", "destroyed", 6385, "'destroyed' is deprecated.", 4));
  }
  return { text, findings };
}
