/**
 * Undo the component display names in a projection for historical byte oracles.
 *
 * A checked component's instance alias is named after its file
 * (`type ChildInstance = …`) instead of `$ComponentInstance`, and its default
 * export is typed through `type ChildComponent = …` whose options object is
 * inline instead of the separate `$VueComponentOptions` alias. This restores
 * exactly those generated spellings; authored bytes never match them.
 */
import assert from "node:assert/strict";
import ts from "typescript";

const INSTANCE = "$ComponentInstance";
const OPTIONS = "$VueComponentOptions";
const EXPORT = "declare const __vize_component__: ";
/** The options a generic component declared without being referenced. */
const GENERIC_OPTIONS = `{
  name?: string;
  __name?: string;
  __file?: string;
  __vccOpts?: any;
  props?: any;
  emits?: any;
  slots?: any;
  setup?: any;
  render?: Function;
  components?: any;
  directives?: any;
  inheritAttrs?: boolean;
  compatConfig?: any;
  call?: (this: unknown, ...args: unknown[]) => never;
  __isFragment?: never;
  __isTeleport?: never;
  __isSuspense?: never;
  __defaults?: any;
  __vapor?: boolean;
  __multiRoot?: boolean;
  __isKeepAlive?: boolean;
  __isBuiltIn?: boolean;
}`;

const replaceIdentifier = (source: string, name: string, next: string) =>
  source.replace(
    new RegExp(`(?<![\\w$])${name.replaceAll("$", "\\$")}(?![\\w$])`, "gu"),
    () => next,
  );

/** The never-printed constructor spellings, short because every projection repeats them. */
const CONSTRUCTOR = ["$Ctor", "$ComponentConstructor"] as const;
const CONSTRUCTOR_PARAMETERS = [
  ["$a", "$AuthoredProps"],
  ["$j", "$JsxProps"],
  ["$s", "$JsxSource"],
] as const;

/** Restore the long constructor alias and parameter spellings. */
function beforeShortConstructorNames(source: string): string {
  if (!new RegExp(`(?<![\\w$])\\${CONSTRUCTOR[0]}(?![\\w$])`, "u").test(source)) return source;
  assert.ok(!source.includes(`type ${CONSTRUCTOR[1]} = `));
  const parsed = ts.createSourceFile("projection.ts", source, ts.ScriptTarget.Latest, true);
  const alias = parsed.statements.find(
    (statement): statement is ts.TypeAliasDeclaration =>
      ts.isTypeAliasDeclaration(statement) && statement.name.text === CONSTRUCTOR[0],
  );
  assert.ok(alias, "the short constructor alias is declared");
  const start = alias.getStart(parsed);
  let body = source.slice(start, alias.end);
  for (const [short, long] of CONSTRUCTOR_PARAMETERS) body = replaceIdentifier(body, short, long);
  source = source.slice(0, start) + body + source.slice(alias.end);
  return replaceIdentifier(source, CONSTRUCTOR[0], CONSTRUCTOR[1]);
}

/** The slots contract's generated spelling before it took the public `Slots` name. */
const SLOTS = "$Slots";
const PUBLIC_SLOTS = "Slots";

/**
 * Restore `$Slots` where the projection declares the slots contract as
 * `Slots`. The component still re-exports it under that public name.
 */
function beforePublicSlotsName(source: string): string {
  if (!/(?:^|\n)type Slots(?:<[^\n=]*>)? = /u.test(source)) return source;
  assert.ok(!/(?:^|\n)type \$Slots(?:<[^\n=]*>)? = /u.test(source));
  const exported = `export type { ${PUBLIC_SLOTS} as ${PUBLIC_SLOTS} };`;
  const placeholder = "\u0000vize-public-slots-export\u0000";
  assert.ok(source.split(exported).length <= 2);
  source = source.replace(exported, placeholder);
  source = source.replace(/(?<![\w$.'"])Slots(?![\w$'"])/gu, () => SLOTS);
  return source.replace(placeholder, `export type { ${SLOTS} as ${PUBLIC_SLOTS} };`);
}

export function beforeComponentDisplayNames(source: string): string {
  source = beforePublicSlotsName(source);
  source = beforeShortConstructorNames(source);
  const instance = /\$ComponentInstanceFor<([A-Za-z]\w*Instance_*), /u.exec(source)?.[1];
  if (instance !== undefined) {
    assert.ok(!source.includes(`type ${INSTANCE} = `));
    assert.ok(source.includes(`type ${instance} = `));
    source = replaceIdentifier(source, instance, INSTANCE);
  }
  const declaration = new RegExp(`\\n${EXPORT}([A-Za-z]\\w*Component_*);\\n`, "u").exec(source);
  if (!declaration) return source;
  const name = declaration[1]!;
  const parsed = ts.createSourceFile("projection.ts", source, ts.ScriptTarget.Latest, true);
  const alias = parsed.statements.find(
    (statement): statement is ts.TypeAliasDeclaration =>
      ts.isTypeAliasDeclaration(statement) && statement.name.text === name,
  );
  assert.ok(alias, `${name} declares the checked component`);
  let body = alias.type.getText(parsed);
  let options = GENERIC_OPTIONS;
  const inline = body.lastIndexOf("$ComponentConstructor & {\n");
  if (inline >= 0) {
    const start = inline + "$ComponentConstructor & ".length;
    const end = body.indexOf("\n}", start) + 2;
    options = body.slice(start, end);
    body = body.slice(0, start) + OPTIONS + body.slice(end);
  }
  const start = alias.getStart(parsed);
  const end = declaration.index + declaration[0].length;
  assert.equal(source.slice(alias.end, declaration.index), "");
  // A constructor whose public type names the options keeps their alias.
  const kept = source.includes(`type ${OPTIONS} = `);
  const declared = kept ? "" : `type ${OPTIONS} = ${options};\n`;
  return source.slice(0, start) + `${declared}${EXPORT}${body};\n` + source.slice(end);
}
