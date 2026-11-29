/** Documented `@default` values must equal the defaults Vue applies to the public component. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { inspect } from "node:util";
import ts from "typescript";
import { test } from "vitest";
import { camelize } from "vue";

import * as components from "./index.js";
import { List } from "./List.js";
import { Menu } from "./Menu.js";
import { Select } from "./Select.js";
import { Tabs } from "./Tabs.js";
import { Tree } from "./Tree.js";

// Generic SFCs forward omitted props to these runtime components, whose defaults then apply.
const forwarded: Readonly<Record<string, unknown>> = { List, Menu, Select, Tabs, Tree };

interface RuntimeProp {
  readonly type?: unknown;
  readonly default?: unknown;
}

function runtimeProps(component: unknown): Readonly<Record<string, RuntimeProp | null>> {
  assert.ok(component !== null && typeof component === "object" && "props" in component);
  return component.props as Readonly<Record<string, RuntimeProp | null>>;
}

/** Random focus identifiers have no literal spelling to document. */
const generatedIdentifier = /^(?:modal|popover)-[0-9a-z]+$/u;

/** Apply Vue's default resolution, including implicit `false` for Boolean props. */
function runtimeDefault(component: unknown, name: string): unknown {
  const prop = runtimeProps(component)[camelize(name)];
  if (prop === null || prop === undefined) return undefined;
  const option = typeof prop === "object" && !Array.isArray(prop) ? prop : { type: prop };
  const types = [option.type].flat();
  if (!("default" in option)) return types.includes(Boolean) ? false : undefined;
  if (typeof option.default !== "function" || types.includes(Function)) return option.default;
  return (option.default as (props: object) => unknown)({});
}

function effectiveDefault(name: string, component: unknown, prop: string): unknown {
  const value = runtimeDefault(component, prop);
  return value === undefined && name in forwarded ? runtimeDefault(forwarded[name], prop) : value;
}

/** Spell a runtime default the way the documentation does. */
function display(value: unknown): string {
  if (typeof value === "function") return value.toString();
  if (typeof value !== "string") return inspect(value);
  return generatedIdentifier.test(value) ? "A generated identifier" : JSON.stringify(value);
}

interface DocumentedProp {
  readonly name: string;
  readonly documented: string | undefined;
}

function documentedProps(): ReadonlyMap<string, readonly DocumentedProp[]> {
  const result = new Map<string, readonly DocumentedProp[]>();
  for (const file of readdirSync(import.meta.dirname)) {
    if (!file.endsWith(".ts") || /\.(?:test|spec|test-d)\.ts$/u.test(file)) continue;
    const text = readFileSync(join(import.meta.dirname, file), "utf8");
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    for (const statement of source.statements) {
      if (!ts.isInterfaceDeclaration(statement) || !statement.name.text.endsWith("Props")) continue;
      result.set(
        statement.name.text.slice(0, -"Props".length),
        statement.members.filter(ts.isPropertySignature).flatMap((member) => {
          if (!member.questionToken) return [];
          const tag = ts.getJSDocTags(member).find(({ tagName }) => tagName.text === "default");
          const name = ts.isStringLiteral(member.name) ? member.name.text : member.name.getText();
          const documented = ts.getTextOfJSDocComment(tag?.comment)?.trim();
          return [{ name, documented }];
        }),
      );
    }
  }
  return result;
}

const documented = documentedProps();

for (const [name, component] of Object.entries(components)) {
  const props = documented.get(name);
  if (!props) continue;
  test(`${name} documents the default of every optional prop`, () => {
    assert.deepEqual(
      Object.fromEntries(props.map((prop) => [prop.name, prop.documented])),
      Object.fromEntries(
        props.map((prop) => [prop.name, display(effectiveDefault(name, component, prop.name))]),
      ),
    );
  });
}
