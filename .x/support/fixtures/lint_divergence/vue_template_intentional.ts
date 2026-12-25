import { type Finding, offset, type TemplateNode, templateRoot } from "./sfc_ast.ts";

/** Classify only the authored range owned by a Vue template construct. */
export function vueTemplateBaselineReason(finding: Finding, source: string): string | null {
  const classRead =
    finding.ruleId === "vue/no-parsing-error" &&
    finding.message === "Parsing error: Unexpected end of expression.";
  const slotKey =
    finding.ruleId === "vue/require-v-for-key" &&
    finding.message === "Elements in iteration expect to have 'v-bind:key' directives.";
  if (!classRead && !slotKey) return null;

  const start = offset(source, finding.line, finding.column);
  const end = offset(source, finding.endLine, finding.endColumn);
  if (start === null || end === null) return null;
  let root: TemplateNode | null;
  try {
    root = templateRoot(source);
  } catch {
    return null;
  }
  if (root === null) return null;
  const pending = [{ element: root, parentIsComponent: false }];
  while (pending.length) {
    const { element, parentIsComponent } = pending.pop()!;
    const children = element.children ?? [];
    for (const child of children)
      pending.push({ element: child, parentIsComponent: element.tagType === 1 });
    const props = element.props ?? [];
    if (
      classRead &&
      start === end &&
      props.some(
        (prop) =>
          prop.type === 7 &&
          prop.name === "bind" &&
          prop.arg?.isStatic &&
          prop.arg.content === "class" &&
          prop.exp?.loc.source === "class" &&
          prop.exp.loc.end.offset === start,
      )
    )
      return "Vue rewrites the exact class identifier in this binding to a context read before JavaScript parsing (#14912).";

    if (!slotKey || !parentIsComponent || element.tag !== "template") continue;
    const loop = props.find((prop) => prop.type === 7 && prop.name === "for");
    const slot = props.find((prop) => prop.type === 7 && prop.name === "slot");
    const alias = loop?.exp?.content?.match(/^\s*([a-zA-Z_$][\w$]*)\s+(?:in|of)\s+\S/u)?.[1];
    if (!alias || slot?.arg?.isStatic !== false || slot.arg.content !== alias) continue;
    if (
      children.some(
        (child) =>
          child.type === 1 &&
          child.loc.start.offset === start &&
          child.loc.end.offset === end &&
          !child.props?.some((prop) => prop.type === 7 && prop.name === "for"),
      )
    )
      return "Vue iterates over dynamic slot declarations. Each direct child renders inside its own slot function, so there is no sibling list to key (#14913).";
  }
  return null;
}
