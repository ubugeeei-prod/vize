/** Build hover data from complete typed prop declarations and their checked defaults. */
import assert from "node:assert/strict";

import ts from "typescript";

import type { ComponentPropDefault } from "./component-defaults.ts";
import { commentText, memberName, readDoc } from "./ts-scope.ts";

/** Refuse missing descriptions, incomplete declarations, and stale default enrollment. */
export function componentPropDocumentationMetadata(
  name: string,
  filename: string,
  text: string,
  defaults: readonly ComponentPropDefault[],
) {
  const source = ts.createSourceFile(filename, text, ts.ScriptTarget.Latest, true);
  const contracts = source.statements.filter(
    (statement): statement is ts.InterfaceDeclaration =>
      ts.isInterfaceDeclaration(statement) && statement.name.text === `${name}Props`,
  );
  const contract = contracts[0];
  assert.ok(
    contracts.length === 1 && contract && !contract.heritageClauses?.length,
    `${name}: complete prop interface required`,
  );
  const records = new Map(defaults.map((record) => [record.name, record]));
  assert.equal(records.size, defaults.length, `${name}: unique default fields`);
  const names = new Set<string>();
  const props = contract.members.map((member) => {
    assert.ok(
      ts.isPropertySignature(member) && !ts.isComputedPropertyName(member.name) && member.type,
      `${name}: named typed prop required`,
    );
    const prop = memberName(member.name);
    assert.ok(!names.has(prop), `${name}.${prop}: unique declaration`);
    names.add(prop);
    const description = readDoc(member).description;
    assert.ok(description, `${name}.${prop}: missing prop documentation`);
    const optional = member.questionToken !== undefined;
    const tags = ts
      .getJSDocTags(member)
      .filter((tag) => ["default", "defaultValue"].includes(tag.tagName.text));
    assert.equal(
      tags.length,
      optional ? 1 : 0,
      `${name}.${prop}: unambiguous default documentation required`,
    );
    const record = records.get(prop);
    assert.equal(record !== undefined, optional, `${name}.${prop}: stale default enrollment`);
    if (record) {
      assert.ok(record.documented !== null, `${name}.${prop}: missing default documentation`);
      assert.equal(
        record.documented,
        record.runtime,
        `${name}.${prop}: stale default documentation`,
      );
      assert.equal(
        commentText(tags[0]!.comment).trim(),
        record.documented,
        `${name}.${prop}: default source changed`,
      );
    }
    return {
      name: prop,
      type: member.type.getText(source),
      optional,
      description,
      default: record?.runtime ?? null,
    };
  });
  for (const prop of records.keys())
    assert.ok(names.has(prop), `${name}.${prop}: default has no declaration`);
  return {
    typeParameters: contract.typeParameters?.map((parameter) => parameter.getText(source)) ?? [],
    props,
  };
}
