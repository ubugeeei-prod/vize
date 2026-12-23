/**
 * Move batch projections across the shared usage contracts.
 *
 * A native slot contract and the probe for a type the installed `vue` lacks
 * used to be spelled in every module. A batch module now instantiates one
 * shared copy of each. Authored bytes never contain these generated
 * spellings, so the two functions restore or forward exactly them.
 */
import assert from "node:assert/strict";

const capture = String.raw`__vize_native_slot_check_\d+(?:_\d+)?`;
const shared = String.raw`import\("(vize:virtual-ts|vize\/virtual-ts)"\)\.`;
const sharedContract = new RegExp(
  String.raw`type (${capture})_slots = ${shared}\$NativeSlotContract<typeof ([^;\n]+), typeof \1>; `,
  "g",
);
const sharedAttrs = new RegExp(
  String.raw`type \$PublicComponentAttrs = (?:${shared}\$ResolvedVueType<\$\w+>(?: & )?){3};`,
  "g",
);

const vueTypes = ["$VueVNodeProps", "$VueAllowedComponentProps", "$VueComponentCustomProps"];
export const spelledAttrs = `type $PublicComponentAttrs = ${vueTypes
  .map(
    (name) => `({ v: ${name} } extends { v: { readonly __vizeUnresolved: true } } ? {} : ${name})`,
  )
  .join(" & ")};`;

export function spelledContract(name: string, component: string): string {
  return `type ${name}_slots = 0 extends (1 & typeof ${component}) ? any : typeof ${component} extends { readonly __vizeComponentMarker: true } ? any : typeof ${component} extends abstract new (...args: never[]) => unknown ? any : 0 extends (1 & typeof ${name}) ? any : (typeof ${name} extends infer R ? R extends { __ctx?: { slots: unknown } } ? R : never : never) extends infer N ? [N] extends [never] ? any : N extends { __ctx?: { slots: infer S } } ? 0 extends (1 & S) ? any : unknown extends S ? any : [S] extends [never] ? any : S : any : any; `;
}

/** Historical oracles: spell each shared contract in the module again. */
export function beforeSharedUsageContracts(source: string): string {
  const restored = source
    .replace(sharedContract, (_text, name: string, _module, component: string) =>
      spelledContract(name, component),
    )
    .replace(sharedAttrs, () => spelledAttrs);
  assert(!restored.includes("$NativeSlotContract<") && !restored.includes("$ResolvedVueType<"));
  return restored;
}

/** Recorded predecessors: instantiate the shared copies in a batch module. */
export function forwardSharedUsageContracts(source: string): string {
  const helper = /import\("(?:vize:virtual-ts|vize\/virtual-ts)"\)\./.exec(source)?.[0];
  // A standalone projection declares its helpers itself and keeps both spellings.
  if (helper === undefined) return source;
  const contract = new RegExp(
    String.raw`type (${capture})_slots = 0 extends \(1 & typeof ([^;\n]+?)\) \? any : [^;\n]*; `,
    "g",
  );
  return source
    .replace(contract, (text, name: string, component: string) => {
      assert.equal(text, spelledContract(name, component), `${name} spells the known contract`);
      return `type ${name}_slots = ${helper}$NativeSlotContract<typeof ${component}, typeof ${name}>; `;
    })
    .replace(spelledAttrs, () => {
      const members = vueTypes.map((name) => `${helper}$ResolvedVueType<${name}>`).join(" & ");
      return `type $PublicComponentAttrs = ${members};`;
    });
}
