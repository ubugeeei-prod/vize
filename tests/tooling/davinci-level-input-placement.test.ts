// `levels.inputs` (docs/next/decisions/2026-11-17-input-neutral-levels.md):
// input-specific code ends at L2. L2→L3, L3 and L4 name no input format
// (JSX, TSX, TSRX, SFC, Pug) in a module path, a file name or a Rust identifier,
// and they have no `lang/` module. L1 follows the target layout: one sibling per
// markup grammar and per style language, and one Vue owner. No level module is
// named by migration status (`native`: `status:` modules, `ident:` files declaring a
// type or function so named), L1 code
// names no product (`lint:` entries), and every htmlish ledger row has its
// fixtures (`fixture:` entries).
// Present differences are listed in docs/next/plan/input-placement-owed.json,
// which can only shrink; the gate passes when the list is empty. Test code is exempt.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { rustPackageDirectory } from "../../.x/support/repository-layout.ts";
import { maskRustSource } from "./davinci-storage-rust-syntax.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const owedFile = "docs/next/plan/input-placement-owed.json";
const neutralCrates = ["vize_ir_l2_to_l3", "vize_ir_l3", "vize_compiler_emitter"];
const inputWords = new Set(["jsx", "tsx", "tsrx", "sfc", "pug"]);

// L1's target layout. A top-level entry is a `name.rs` file or a `name/` directory.
const l1TopLevel = new Set([
  "lib",
  "container",
  "markup",
  "style",
  "embed",
  "framework",
  "registry",
  "edit",
  "slice",
]);
const l1Children: Record<string, Set<string>> = {
  markup: new Set(["token", "profile", "grammar", "entity", "htmlish", "pug", "tsrx"]),
  style: new Set([
    "structure",
    "classes",
    "nesting",
    "css",
    "scss",
    "sass",
    "less",
    "stylus",
    "tests",
  ]),
};

function rustFiles(root: string): string[] {
  return fs.readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(root, entry.name);
    if (entry.isDirectory()) return rustFiles(file);
    return entry.isFile() && file.endsWith(".rs") ? [file] : [];
  });
}

function isTestFile(relative: string): boolean {
  const segments = relative.split("/");
  return (
    segments.slice(0, -1).some((segment) => /(?:^|_)tests?$/u.test(segment)) ||
    /(?:^|_)tests?\.rs$/u.test(segments.at(-1) ?? "")
  );
}

/** The lower-case words of an identifier: `JsxChildValue` → jsx, child, value. */
export function identifierWords(identifier: string): string[] {
  return identifier
    .replace(/([a-z0-9])([A-Z])/gu, "$1_$2")
    .replace(/([A-Z]+)([A-Z][a-z])/gu, "$1_$2")
    .toLowerCase()
    .split(/_+/u)
    .filter(Boolean);
}

export function namesInput(text: string): boolean {
  return (text.match(/[A-Za-z_][A-Za-z0-9_]*/gu) ?? []).some((identifier) =>
    identifierWords(identifier).some((word) => inputWords.has(word)),
  );
}

/** The source folder of a level crate, relative to the repository. */
function sourceOf(crate: string): string {
  const directory = rustPackageDirectory(repoRoot, crate);
  assert.ok(directory, `no package is named ${crate}`);
  return `${directory}/src`;
}

/** The Rust files of a level crate, each with its path inside `src/`. */
function levelFiles(crate: string): { relative: string; inner: string }[] {
  const source = sourceOf(crate);
  return rustFiles(path.join(repoRoot, source))
    .map((file) => path.relative(repoRoot, file).split(path.sep).join("/"))
    .filter((relative) => !isTestFile(relative))
    .map((relative) => ({ relative, inner: relative.slice(source.length + 1) }));
}

/** Non-test L2→L3/L3/L4 files that name an input in their path or code. */
function neutralOffenders(): string[] {
  return neutralCrates
    .flatMap(levelFiles)
    .filter(({ relative, inner }) => {
      if (inner === "lang.rs" || inner.startsWith("lang/")) return true;
      if (namesInput(inner.replace(/\.rs$/u, "").replaceAll("/", " "))) return true;
      return namesInput(maskRustSource(fs.readFileSync(path.join(repoRoot, relative), "utf8")));
    })
    .map(({ relative }) => relative);
}

function entries(directory: string): string[] {
  if (!fs.existsSync(directory)) return [];
  return [
    ...new Set(
      fs
        .readdirSync(directory, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() || entry.name.endsWith(".rs"))
        .map((entry) => entry.name.replace(/\.rs$/u, "")),
    ),
  ];
}

/** L1 top-level entries, and children of `markup/` and `style/`, outside the target. */
function l1Offenders(): string[] {
  const source = path.join(repoRoot, sourceOf("vize_ir_l1"));
  const relative = (...parts: string[]) =>
    path
      .relative(repoRoot, path.join(source, ...parts))
      .split(path.sep)
      .join("/");
  const found = entries(source)
    .filter((name) => !l1TopLevel.has(name))
    .map((name) => relative(name));
  for (const [parent, allowed] of Object.entries(l1Children))
    for (const name of entries(path.join(source, parent)))
      if (!allowed.has(name)) found.push(relative(parent, name));
  return found;
}

// Migration status is not a concept: no level module is named `native`.
const levelCrates = [
  "vize_shared_lib",
  "vize_ir_l1",
  "vize_ir_l1_to_l2",
  "vize_ir_l2",
  "vize_ir_l2_to_l3",
  "vize_ir_l3",
  "vize_compiler_emitter",
];
const statusSegment = /^native(?:_|$)|_native$/u;

/** `status:<module>` for the outermost module whose name is a migration status. */
function statusOffenders(): string[] {
  const found = new Set<string>();
  for (const crate of levelCrates)
    for (const { inner } of levelFiles(crate)) {
      const segments = inner.replace(/\.rs$/u, "").split("/");
      const at = segments.findIndex((segment) => statusSegment.test(segment));
      if (at >= 0) found.add("status:" + [sourceOf(crate), ...segments.slice(0, at + 1)].join("/"));
    }
  return [...found];
}

/** `ident:<file>` for non-test level code declaring a type or function named `native`. */
function statusIdentifierOffenders(): string[] {
  const declaration =
    /\b(?:struct|enum|union|trait|type|fn|const|static)\s+([A-Za-z_][A-Za-z0-9_]*)/gu;
  return levelCrates
    .flatMap(levelFiles)
    .filter(({ relative }) =>
      [
        ...maskRustSource(fs.readFileSync(path.join(repoRoot, relative), "utf8")).matchAll(
          declaration,
        ),
      ].some((match) => identifierWords(match[1]).includes("native")),
    )
    .map(({ relative }) => "ident:" + relative);
}

/** `lint:<file>` for L1 code that names a product (lint). */
function productOffenders(): string[] {
  return levelFiles("vize_ir_l1")
    .filter(({ relative, inner }) => {
      const words = (text: string) =>
        (text.match(/[A-Za-z_][A-Za-z0-9_]*/gu) ?? []).some((identifier) =>
          identifierWords(identifier).includes("lint"),
        );
      return (
        words(inner.replace(/\.rs$/u, "").replaceAll("/", " ")) ||
        words(maskRustSource(fs.readFileSync(path.join(repoRoot, relative), "utf8")))
      );
    })
    .map(({ relative }) => "lint:" + relative);
}

/** `fixture:<row>:<dialect>` for each htmlish ledger row without a fixture. */
function fixtureOffenders(): string[] {
  const ledger = JSON.parse(
    fs.readFileSync(path.join(repoRoot, "docs/next/plan/htmlish-divergences.json"), "utf8"),
  ) as { rows: { id: string; fixtures: Record<string, string | null> }[] };
  return ledger.rows.flatMap((row) =>
    Object.entries(row.fixtures)
      .filter(([, fixture]) => fixture === null)
      .map(([dialect]) => `fixture:${row.id}:${dialect}`),
  );
}

export function offenders(): string[] {
  return [
    ...neutralOffenders(),
    ...l1Offenders(),
    ...statusOffenders(),
    ...statusIdentifierOffenders(),
    ...productOffenders(),
    ...fixtureOffenders(),
  ].sort();
}

function owed(): string[] {
  const value = JSON.parse(fs.readFileSync(path.join(repoRoot, owedFile), "utf8")) as {
    schema?: unknown;
    entries?: unknown;
  };
  assert.equal(value.schema, "vize.level-input-placement-owed");
  assert.ok(Array.isArray(value.entries));
  return value.entries as string[];
}

test("no new input-specific code outside L1 and L1→L2, and no new L1 layout drift", () => {
  const list = owed();
  assert.deepEqual(
    offenders().filter((file) => !list.includes(file)),
    [],
    "move input-specific code to its L1/L1→L2 owner (see the input-neutral levels record)",
  );
});

test("the owed list only shrinks and stays sorted", () => {
  const found = new Set(offenders());
  const list = owed();
  assert.deepEqual(
    list.filter((file) => !found.has(file)),
    [],
    "fixed entries must leave the owed list",
  );
  assert.deepEqual([...list].sort(), list, "keep the owed list sorted");
});

test("input names are matched as identifier words, not substrings", () => {
  assert.deepEqual(identifierWords("JsxChildValue"), ["jsx", "child", "value"]);
  assert.deepEqual(identifierWords("JSXElement"), ["jsx", "element"]);
  assert.deepEqual(identifierWords("_sfc_render"), ["sfc", "render"]);
  assert.equal(namesInput("enum TsrxIssue {}"), true);
  assert.equal(namesInput("fn compile_pug_block() {}"), true);
  assert.equal(namesInput("let tsxish = jsxlike + sfcs;"), false);
  assert.equal(namesInput("struct ChildValue; fn render() {}"), false);
  assert.equal(namesInput(maskRustSource('// jsx\nconst NAME: &str = "sfc";\n')), false);
});
