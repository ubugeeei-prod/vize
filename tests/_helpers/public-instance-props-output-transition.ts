/** Undo only the two generated public-instance prop intersections from #14332. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { beforeLazyPublicReturn } from "../../tools/support/compat/content-mapper/component-constructor-export-transition.ts";
import { beforeLazyConstructorReturn } from "./lazy-constructor-return-output-transition.ts";
import { recordedSource } from "../../tools/support/compat/content-mapper/reviewed-source.ts";

type Edit = { start: number; end: number };
const sourcePath = "crates/vize_canon/src/virtual_ts/generator/component_constructors.rs";
const producer = beforeLazyPublicReturn(
  sourcePath,
  readFileSync(recordedSource(sourcePath), "utf8"),
);
assert.equal(
  createHash("sha256").update(producer).digest("hex"),
  "12b632fb19ef40ef48780b47ebd2b302dcb1989feb5a523e9fb767c86720c9bb",
  "the complete producer must still be the reviewed readonly-prop successor",
);

/** Character ranges inside compiler-owned aliases, never authored type aliases. */
export function readonlyPublicPropEdits(source: string, expected = 2): Edit[] {
  const parsed = ts.createSourceFile("projection.ts", source, ts.ScriptTarget.Latest, true);
  const edits: Edit[] = [];
  for (const statement of parsed.statements) {
    if (
      !ts.isTypeAliasDeclaration(statement) ||
      !["$ComponentInstance", "$ComponentConstructor"].includes(statement.name.text)
    )
      continue;
    const visit = (node: ts.Node) => {
      if (
        ts.isTypeReferenceNode(node) &&
        node.typeName.getText(parsed) === "Readonly" &&
        node.typeArguments?.length === 1
      ) {
        const props = node.typeArguments[0]!;
        if (
          ts.isTypeReferenceNode(props) &&
          ["Props", "$ResolvedProps"].includes(props.typeName.getText(parsed)) &&
          ts.isIntersectionTypeNode(node.parent)
        ) {
          assert.equal(source.slice(node.end, node.end + 3), " & ");
          edits.push({ start: node.getStart(parsed), end: node.end + 3 });
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(statement.type);
  }
  if (source.includes("type $ComponentConstructor = new <")) assert.equal(edits.length, expected);
  else assert.equal(edits.length, 0);
  return edits;
}

export function beforeReadonlyPublicProps(source: string): string {
  source = beforeLazyConstructorReturn(source);
  const edits = readonlyPublicPropEdits(source);
  const ranges = edits.map((edit) => [
    Buffer.byteLength(source.slice(0, edit.start)),
    Buffer.byteLength(source.slice(0, edit.end)),
  ]);
  const point = (at: number) => {
    assert.ok(ranges.every(([start, end]) => at <= start! || at >= end!));
    return at - ranges.reduce((n, [start, end]) => n + (end! <= at ? end! - start! : 0), 0);
  };
  let previous = source;
  for (const edit of edits.toReversed()) {
    previous = previous.slice(0, edit.start) + previous.slice(edit.end);
  }
  return previous.replace(
    /@vize-map: (\d+):(\d+) -> /gu,
    (_, start, end) => `@vize-map: ${point(Number(start))}:${point(Number(end))} -> `,
  );
}

/** Forward the exact edit for the retained router golden; no other member changes. */
export function addReadonlyPublicProps(source: string): string {
  const parsed = ts.createSourceFile("projection.ts", source, ts.ScriptTarget.Latest, true);
  const sites: number[] = [];
  for (const statement of parsed.statements) {
    if (
      !ts.isTypeAliasDeclaration(statement) ||
      !["$ComponentInstance", "$ComponentConstructor"].includes(statement.name.text)
    )
      continue;
    const visit = (node: ts.Node) => {
      if (ts.isTypeReferenceNode(node) && node.typeName.getText(parsed) === "$ComponentPublicBase")
        sites.push(node.getStart(parsed));
      ts.forEachChild(node, visit);
    };
    visit(statement.type);
  }
  assert.equal(sites.length, 2);
  assert.equal(readonlyPublicPropEdits(source, 0).length, 0);
  const byteSites = sites.map((at) => Buffer.byteLength(source.slice(0, at)));
  let current = source;
  for (const at of sites.toReversed())
    current = current.slice(0, at) + "Readonly<Props> & " + current.slice(at);
  const shift = (at: number) => at + byteSites.filter((site) => site <= at).length * 18;
  return current.replace(
    /@vize-map: (\d+):(\d+) -> /gu,
    (_, start, end) => `@vize-map: ${shift(Number(start))}:${shift(Number(end))} -> `,
  );
}
