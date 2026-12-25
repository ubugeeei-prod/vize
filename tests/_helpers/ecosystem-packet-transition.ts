import assert from "node:assert/strict";
import ts from "../../cli/npm/vize/node_modules/typescript/lib/typescript.js";
import { beforeBoundPropsChecker } from "./bound-props-checker-transition.ts";

/**
 * The reviewed generated-source successor of the pinned ecosystem packet.
 *
 * The pinned `current-complete.snap` was produced at 463bb1ce6f. Two producer
 * changes since then rewrite its SFC virtual sources, and nothing else:
 *
 * - The bound whole-props checker (50b50355fd, named after the usage's checker
 *   since 1216c02831): the whole-props call of a constructor usage reads the
 *   `$props` of the instance an inert copy of its literal constructs.
 * - The binding read (5c87a43239, shared per template function since
 *   e359228339): a script binding passed as a prop is read through one
 *   overload alias declared at the end of the template function instead of
 *   the plain identity call.
 *
 * Every derived byte comes from the pinned preimage and the reviewed site
 * classification below; no observed output is an input.
 */

const templateScope = "  // ========== Template Scope (inherits from setup) ==========\n";
const templateEnd = "\n\n  // Mark used components as referenced\n";
const previousRead = "(<__V,>(__v: __V) => __v)(";
const currentRead = "(undefined as unknown as __vize_binding_read)(";
const readDeclaration =
  "  type __vize_binding_read = { <__V extends () => unknown>(__v: __V): __V; <__V extends (...__a: never[]) => unknown>(__v: __V): [__V][__V extends unknown ? 0 : never]; <__V>(__v: __V): __V };\n";
const inlineOverloads = "{ <__V extends () => unknown>(__v: __V): __V;";
const virtualTs = 'import("vize:virtual-ts")';

/** Why a whole-props call keeps the usage's own checker. */
export type UnboundReason = "no-props" | "root-slot-host" | "sfc-import";
export type SfcTransition = {
  readonly reads: number;
  readonly bound: number;
  /** Every reason that holds for each usage that keeps its own checker. */
  readonly unbound: Readonly<Record<string, readonly UnboundReason[]>>;
};

/** The reviewed classification of every whole-props call of the pinned packet. */
export const ecosystemSfcTransitions: Readonly<Record<string, SfcTransition>> = {
  "src/ComposablesAndRouting.vue": {
    reads: 3,
    bound: 1,
    unbound: { __RouterLink_Check_1: ["root-slot-host"] },
  },
  "src/GraphAnd3D.vue": { reads: 3, bound: 8, unbound: {} },
  "src/MediaAndDataViz.vue": {
    reads: 5,
    bound: 3,
    unbound: {
      __SwiperSlide_Check_0: ["no-props"],
      __RecycleScroller_Check_4: ["root-slot-host"],
    },
  },
  "src/NaiveUiOptionsApi.vue": { reads: 3, bound: 5, unbound: {} },
  "src/PrimeVueOptionsApi.vue": { reads: 2, bound: 3, unbound: {} },
  "src/UiLibraries.vue": {
    reads: 17,
    bound: 33,
    unbound: {
      __DialogTitle_Check_3: ["no-props"],
      __DialogPortal_Check_7: ["no-props"],
      __UInput_Check_13: ["sfc-import"],
      __UButton_Check_14: ["sfc-import"],
      __UCard_Check_15: ["root-slot-host", "sfc-import"],
      __IonItem_Check_29: ["no-props"],
      __IonItem_Check_31: ["no-props"],
    },
  },
};

/** Forward the identity binding read to the per-template-function alias. */
export function forwardBindingRead(source: string, reads: number): string {
  assert.equal(count(source, currentRead), 0, "the preimage cannot already read the alias");
  assert.equal(count(source, "__vize_binding_read"), 0, "the alias name must be unused");
  assert.equal(count(source, inlineOverloads), 0, "the preimage has no inline overload read");
  assert.equal(count(source, templateScope), 1, "one template function");
  assert.equal(count(source, templateEnd), 1, "one template function end");
  const start = source.indexOf(templateScope);
  const end = source.indexOf(templateEnd);
  assert.ok(start < end);
  assert.equal(count(source.slice(0, start), previousRead), 0, "a read outside the template");
  assert.equal(count(source.slice(end), previousRead), 0, "a read outside the template");
  assert.equal(count(source, previousRead), reads, "reviewed binding read count");
  if (reads === 0) return source;
  const body = source.slice(start, end).replaceAll(previousRead, currentRead);
  return `${source.slice(0, start)}${body}\n${readDeclaration}${source.slice(end + 1)}`;
}

type Call = {
  readonly checker: string;
  readonly idx: string;
  readonly lineStart: number;
  readonly callee: ts.TypeReferenceNode;
  readonly literal: ts.ObjectLiteralExpression;
  readonly indent: string;
};

/** Forward every reviewed constructor usage to its bound whole-props checker. */
export function forwardBoundPropsChecker(source: string, transition: SfcTransition): string {
  const parsed = ts.createSourceFile("projection.ts", source, ts.ScriptTarget.Latest, true);
  assert.equal(count(source, "__vize_check_bound_"), 0, "the preimage has no bound checker");
  const calls: Call[] = [];
  const aliases = new Map<string, ts.TypeAliasDeclaration>();
  const sfcImports = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (
      ts.isTypeAliasDeclaration(node) &&
      /^__\w+_(?:Check|Component|Props)_\d+$/u.test(node.name.text)
    ) {
      assert.equal(aliases.has(node.name.text), false, `duplicate alias ${node.name.text}`);
      aliases.set(node.name.text, node);
    }
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text.endsWith(".vue") &&
      node.importClause?.name &&
      !node.importClause.isTypeOnly
    ) {
      sfcImports.add(node.importClause.name.text);
    }
    if (ts.isExpressionStatement(node) && ts.isCallExpression(node.expression)) {
      const call = wholePropsCall(node, node.expression);
      if (call) calls.push(call);
    }
    ts.forEachChild(node, visit);
  };
  const wholePropsCall = (statement: ts.Statement, call: ts.CallExpression): Call | undefined => {
    const callee = call.expression;
    if (!ts.isParenthesizedExpression(callee) || !ts.isAsExpression(callee.expression)) return;
    const outer = callee.expression;
    if (!ts.isTypeReferenceNode(outer.type)) return;
    const match = /^__\w+_Check_(\d+)$/u.exec(outer.type.typeName.getText(parsed));
    if (!match) return;
    assert.equal(outer.expression.getText(parsed), "undefined as unknown");
    assert.equal(call.arguments.length, 1);
    const [literal] = call.arguments;
    assert.ok(literal && ts.isObjectLiteralExpression(literal));
    const lineStart = source.lastIndexOf("\n", statement.getStart(parsed) - 1) + 1;
    const indent = source.slice(lineStart, statement.getStart(parsed));
    assert.match(indent, /^ *$/u);
    assert.equal(source[statement.end], "\n");
    return {
      checker: match[0],
      idx: match[1]!,
      lineStart,
      callee: outer.type,
      literal,
      indent,
    };
  };
  visit(parsed);

  const checkers = calls.map(({ checker }) => checker);
  assert.equal(new Set(checkers).size, checkers.length, "one whole-props call per usage");
  for (const checker of Object.keys(transition.unbound)) {
    assert.ok(checkers.includes(checker), `reviewed unbound usage ${checker} is missing`);
  }
  const bound = calls.filter(({ checker }) => !(checker in transition.unbound));
  assert.equal(bound.length, transition.bound, "reviewed bound usage count");

  // A usage whose checker repeats an earlier one's names that checker.
  const owner = (checker: string): string => {
    const alias = aliases.get(checker);
    assert.ok(alias, `${checker} is declared`);
    const target = alias.type.getText(parsed);
    return /^__\w+_Check_\d+$/u.test(target) ? owner(target) : checker;
  };
  const component = (call: Call) => {
    const alias = aliases.get(owner(call.checker).replace(/_Check_(\d+)$/u, "_Component_$1"));
    assert.ok(alias && ts.isTypeQueryNode(alias.type), `${call.checker} has a component alias`);
    return alias.type.exprName.getText(parsed);
  };
  const rootSlotHost = (call: Call) => {
    const props = aliases.get(owner(call.checker).replace(/_Check_(\d+)$/u, "_Props_$1"));
    return /^import\("vize:virtual-ts"\)\.\$UsageInstanceProps<typeof [\w.]+, \(typeof __vize_slot_host_\d+_instances\.withArguments /u.test(
      props?.type.getText(parsed) ?? "",
    );
  };
  // An event witness is a listener key, not an authored prop to infer from.
  const authored = (literal: ts.ObjectLiteralExpression) =>
    literal.properties.filter(
      (property) =>
        !(
          ts.isSpreadAssignment(property) &&
          /^\{\} as \{ "on[^"]+": never \}$/u.test(property.expression.getText(parsed))
        ) &&
        !(
          ts.isPropertyAssignment(property) &&
          property.initializer.getText(parsed) === "undefined as never"
        ),
    ).length;
  const reasons: Record<UnboundReason, (call: Call) => boolean> = {
    "no-props": (call) => authored(call.literal) === 0,
    "root-slot-host": rootSlotHost,
    "sfc-import": (call) => sfcImports.has(component(call)),
  };
  for (const call of calls) {
    const held = (Object.keys(reasons) as UnboundReason[]).filter((name) => reasons[name](call));
    assert.deepEqual(
      held,
      transition.unbound[call.checker] ?? [],
      `${call.checker} classification`,
    );
  }

  const edits: { start: number; end: number; text: string }[] = [];
  for (const call of bound) {
    const ref = component(call);
    const checkAlias = aliases.get(owner(call.checker))!.type.getText(parsed);
    assert.ok(
      checkAlias.startsWith(`${virtualTs}.$PropChecker<`),
      "the usage reads the hoisted shared preamble",
    );
    const { indent, checker } = call;
    const gate = `__vize_check_bound_${call.idx}`;
    const parameters = `globalThis.ConstructorParameters<${gate}_ctor>`;
    const literal = inferenceLiteral(
      source.slice(call.literal.getStart(parsed), call.literal.end),
      call.idx,
    );
    edits.push(
      {
        start: call.lineStart,
        end: call.lineStart,
        text:
          `${indent}// @ts-ignore Inference-only gate.\n` +
          `${indent}type ${gate}_ctor = typeof ${ref} extends { readonly __vizeComponentMarker: true } ? any : typeof ${ref}; type ${gate}_length = ${parameters}["length"]; type ${gate} = number extends ${gate}_length ? false : 0 extends ${gate}_length ? false : 1 extends ${gate}_length ? true : 2 extends ${gate}_length ? true : false; type ${gate}_input = ${gate} extends true ? ${parameters}[0] : never;\n` +
          `${indent}// @ts-ignore Inference-only bound instance; the mapped whole-props call owns diagnostics.\n` +
          `${indent}const ${gate}_instance = new (undefined as unknown as (${gate} extends true ? typeof ${ref} : any))(${literal});\n` +
          `${indent}// @ts-ignore An instance may lack the member.\n` +
          `${indent}type ${checker}_bound = ${gate} extends true ? 0 extends (1 & (typeof ${gate}_instance)["$props"]) ? ${checker} : ${virtualTs}.$PropChecker<typeof ${ref}, (typeof ${gate}_instance)["$props"] & ${virtualTs}.$EmitListeners<typeof ${ref}>, $ComponentCheckTail<typeof ${ref}>> : ${checker};\n`,
      },
      { start: call.callee.getStart(parsed), end: call.callee.end, text: `${checker}_bound` },
    );
  }
  let current = source;
  let boundary = source.length;
  for (const edit of edits.sort((left, right) => right.start - left.start)) {
    assert.ok(edit.end <= boundary, "bound checker edits cannot overlap");
    current = current.slice(0, edit.start) + edit.text + current.slice(edit.end);
    boundary = edit.start;
  }
  return current;
}

/**
 * The inert copy of a whole-props literal. Only the mapped call reuses the ARIA
 * value contract checked by its per-prop check; the copy keeps the raw value.
 */
function inferenceLiteral(literal: string, idx: string): string {
  const contract = new RegExp(
    String.raw`^( *\.\.\.__vizeComponentAriaPropEntries\("[^"\n]+", "[^"\n]+", .+), \(undefined as unknown as __\w+_${idx}_prop_\w+\)\),$`,
    "gmu",
  );
  return literal.replace(contract, "$1),");
}

/** Derive the current virtual source of one pinned packet file. */
export function forwardEcosystemVirtualTs(file: string, source: string): string {
  const transition = ecosystemSfcTransitions[file];
  if (!transition) {
    assert.equal(file.endsWith(".vue"), false, `unreviewed SFC ${file}`);
    return source;
  }
  const read = forwardBindingRead(source, transition.reads);
  const current = forwardBoundPropsChecker(read, transition);
  // The reviewed inverse of the bound checker must restore the read-forwarded preimage.
  assert.equal(beforeBoundPropsChecker(current), read, `${file} bound checker round trip`);
  return current;
}

function count(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}
