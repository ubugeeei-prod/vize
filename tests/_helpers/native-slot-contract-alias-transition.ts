/**
 * Move projections across the per-usage native slot contract alias.
 *
 * A component usage whose slot names are checked against a native functional
 * return now declares the contract once, right before its first slot check
 * (`type <capture>_slots = …; void (… <capture>_slots['a']);`), and every
 * slot name indexes that alias. Before, each slot name spelled the contract
 * inline as `(…)['a']`. Authored bytes never contain these generated
 * spellings, so the two functions restore or forward exactly them.
 */
import assert from "node:assert/strict";

const VOID = "void (undefined as unknown as ";
const declaration = /type (__vize_native_slot_check_\d+(?:_\d+)?)_slots = ([^;\n]*); /g;
const inline =
  /void \(undefined as unknown as \((0 extends \(1 & typeof [^;\n]*? \? any : 0 extends \(1 & typeof (__vize_native_slot_check_\d+(?:_\d+)?)\)[^;\n]*?)\)\[/g;

/** Historical oracles: re-spell each alias inline at every slot name. */
export function beforeNativeSlotContractAliases(source: string): string {
  if (!source.includes("_slots = ")) return source;
  const aliases: { name: string; contract: string }[] = [];
  let restored = source.replace(declaration, (_text, name: string, contract: string) => {
    aliases.push({ name, contract });
    return "";
  });
  for (const { name, contract } of aliases) {
    const reference = `${VOID}${name}_slots[`;
    assert.notEqual(restored.split(reference).length, 1, `${name} indexes its alias`);
    restored = restored.split(reference).join(`${VOID}(${contract})[`);
  }
  return restored;
}

/** Recorded predecessors: declare each usage's contract once and index it. */
export function forwardNativeSlotContractAliases(source: string): string {
  if (!source.includes("__vize_native_slot_check_")) return source;
  const declared = new Set<string>();
  return source.replace(inline, (_text, contract: string, name: string) => {
    const reference = `${VOID}${name}_slots[`;
    if (declared.has(name)) return reference;
    declared.add(name);
    return `type ${name}_slots = ${contract}; ${reference}`;
  });
}
