/** Documentation-only CSS comments are safe; native style rules are unsupported. */
export function hasNativeStyleRules(content: string): boolean {
  return content.replace(/\/\*[\s\S]*?\*\//gu, "").trim() !== "";
}
