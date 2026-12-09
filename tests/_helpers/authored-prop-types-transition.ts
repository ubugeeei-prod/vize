/** Restore the generated props-check spellings that predate authored display. */
import assert from "node:assert/strict";

const publicAttrsGuard = (name: string) =>
  `({ v: ${name} } extends { v: { readonly __vizeUnresolved: true } } ? {} : ${name})`;
const currentPublicAttrs = `  type $PublicComponentAttrs = ${["$VueVNodeProps", "$VueAllowedComponentProps", "$VueComponentCustomProps"].map(publicAttrsGuard).join(" & ")};\n`;
const previousPublicAttrs =
  "  interface $PublicComponentAttrs extends $VueVNodeProps, $VueAllowedComponentProps, $VueComponentCustomProps {}\n";
const currentCheckedProps = "(props: { readonly [K in keyof P]: P[K] } & T) => void";
const previousCheckedProps = "(props: $ComponentCheckProps<P, T>) => void";
const checkPropsAlias =
  "  type $ComponentCheckProps<P, T> = { readonly [K in keyof P]: P[K] } & T;\n";
const publicPropsAlias =
  "  type $PublicProps<C> = C extends abstract new (...args: any[]) => infer __I ";
const setupProps =
  /  const __vize_setup_props_type = undefined as unknown as ([\s\S]*?);\n  type \$SetupProps = typeof __vize_setup_props_type;\n/gu;

/**
 * A component's whole-props check now prints in authored terms: the checked
 * parameter is inline, Vue's public attrs are an intersection and a
 * setup-scoped props type is read through `typeof`. Undo exactly those
 * generated spellings; authored bytes never match them.
 */
export function beforeAuthoredPropTypes(source: string): string {
  source = source.replaceAll(currentPublicAttrs, previousPublicAttrs);
  source = source.replace(setupProps, (_, inner: string) => `  type $SetupProps = ${inner};\n`);
  if (source.includes(currentCheckedProps)) {
    const alias = source.indexOf(publicPropsAlias);
    assert.notEqual(alias, -1, "a standalone checker keeps its public props alias");
    assert.equal(source.indexOf(publicPropsAlias, alias + 1), -1, "one standalone checker");
    source = source.slice(0, alias) + checkPropsAlias + source.slice(alias);
    source = source.replaceAll(currentCheckedProps, previousCheckedProps);
  }
  return source;
}
