import path from "node:path";
import { type Finding, node, nodes, offset, scriptAt, setupScript, statements } from "./sfc_ast.ts";

// The native prefer-use-template-ref rule's supported factory import policy;
// foreign wrappers and project aliases deliberately remain unsupported. See
// crates/vize_patina/src/rules/script/prefer_use_template_ref/binding_tests.rs.
const canonicalModules = new Set([
  "vue",
  "@vue/composition-api",
  "@nuxtjs/composition-api",
  "#imports",
]);

/** The exact reported ref call reaches a foreign import without any shadow or write. */
function foreignRefFactory(finding: Finding, source: string): boolean {
  const start = offset(source, finding.line, finding.column),
    end = offset(source, finding.endLine, finding.endColumn);
  if (start === null || end === null) return false;
  const script = scriptAt(source, start);
  if (script === null) return false;
  const all = nodes(script.program),
    calls = all.filter(
      (call) =>
        call?.type === "CallExpression" &&
        call.start === start - script.start &&
        call.end === end - script.start,
    );
  if (calls.length !== 1) return false;
  const callee = node(calls[0]?.callee);
  if (callee?.type !== "Identifier") return false;
  const allowed = new Set([callee]);
  const imported = statements(script.program).some((statement) => {
    const module = node(statement.source)?.value;
    return (
      statement.type === "ImportDeclaration" &&
      statement.importKind !== "type" &&
      typeof module === "string" &&
      !canonicalModules.has(module) &&
      Array.isArray(statement.specifiers) &&
      statement.specifiers.some((value) => {
        const specifier = node(value),
          imported = node(specifier?.imported)?.name;
        const matches =
          specifier?.type === "ImportSpecifier" &&
          specifier.importKind !== "type" &&
          (imported === "ref" || imported === "shallowRef") &&
          node(specifier.local)?.name === callee.name;
        if (matches) {
          for (const identifier of [node(specifier.local), node(specifier.imported)])
            if (identifier !== null) allowed.add(identifier);
        }
        return matches;
      })
    );
  });
  if (!imported) return false;
  for (const current of all) {
    const called = current.type === "CallExpression" ? node(current.callee) : null;
    if (called?.type === "Identifier" && called.name === callee.name) allowed.add(called);
  }
  // Refuse even an unrelated shadow: only calls and this exact import may use
  // the factory name. Parameters, declarations, destructuring and assignment
  // targets therefore cannot make a foreign-looking call qualify.
  return !all.some(
    (current) =>
      current.type === "Identifier" && current.name === callee.name && !allowed.has(current),
  );
}

export function runtimeContractBaselineReason(finding: Finding, source: string): string | null {
  try {
    if (finding.ruleId === "vue/prefer-use-template-ref" && foreignRefFactory(finding, source))
      return "Patina requires a resolved canonical Vue factory import before suggesting useTemplateRef; this ref or shallowRef call imports a foreign wrapper or project alias, whose migration contract is unknown.";
    if (
      finding.ruleId === "vue/require-default-export" &&
      finding.message === "Missing default export."
    ) {
      const setup = setupScript(source),
        start = offset(source, finding.line, finding.column),
        end = offset(source, finding.endLine, finding.endColumn);
      if (
        setup?.implicitVapor &&
        start === setup.end &&
        end === start + "</script>".length &&
        source.slice(start, end) === "</script>"
      )
        return "Vue 3.6 treats <script vapor> as implicit script setup and supplies its default component export; eslint-plugin-vue still requires an authored export for this block.";
    }
  } catch {
    // Invalid or unavailable source cannot establish a semantic difference.
  }
  return null;
}

export function runtimeContractPatinaReason(
  finding: Finding & { file: string },
  source: string,
): string | null {
  if (finding.ruleId !== "vue/multi-word-component-names") return null;
  try {
    const setup = setupScript(source),
      filename = path.posix.basename(finding.file.replaceAll("\\", "/"), ".vue");
    if (
      setup?.implicitVapor &&
      offset(source, finding.line, finding.column) === 0 &&
      offset(source, finding.endLine, finding.endColumn) === 0 &&
      finding.message ===
        `[vize:vue/multi-word-component-names] Component name "${filename}" should be multi-word to avoid conflicts with HTML elements` &&
      !nodes(setup.program).some(
        (current) =>
          current.type === "CallExpression" && node(current.callee)?.name === "defineOptions",
      )
    )
      return "Patina applies the filename-based component-name policy to Vue 3.6 implicit Vapor setup; eslint-plugin-vue does not establish a component definition for this block.";
  } catch {
    // Invalid or unavailable source cannot establish a semantic difference.
  }
  return null;
}
