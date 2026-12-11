/** Restore the Options API binding aliases each template declared before they were program-wide. */
import assert from "node:assert/strict";

const anchor = "  // Options API template bindings\n";
const previousAliases =
  "  type $OptionsInstance<T> = T extends abstract new (...args: any) => infer I ? I : any;\n" +
  "  type $OptionsBinding<T, K extends string> = K extends keyof $OptionsInstance<T> ? $OptionsInstance<T>[K] : any;\n";

/**
 * A batch projection now reads `$OptionsInstance` and `$OptionsBinding` from
 * the program helpers. Re-declare them after the bindings comment, where each
 * template declared its own copy; authored bytes never match the comment.
 */
export function beforeSharedOptionsHelpers(source: string): string {
  // A standalone image and an older image have nothing to restore.
  if (!source.includes(anchor) || source.includes(anchor + previousAliases)) return source;
  assert.equal(source.split(anchor).length, 2, "one Options API bindings block");
  return source.replace(anchor, () => anchor + previousAliases);
}
