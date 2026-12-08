import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Readers for the TS-53 catalog check (davinci-diagnostic-catalog.test.ts):
// they enumerate diagnostic codes and translations from the Rust sources that
// define them, so the check never depends on a hand-kept list.

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const read = (...parts: string[]): string =>
  fs.readFileSync(path.join(repoRoot, ...parts), "utf8");

export const locales = ["en", "ja", "zh"] as const;
export type Entry = Record<(typeof locales)[number], string>;

const stringLiteral = String.raw`"(?:[^"\\]|\\.)*"`;

/** Decode a plain (non-raw) Rust string literal, quotes included. */
export function rustString(literal: string): string {
  return literal.slice(1, -1).replace(/\\(u\{([0-9a-fA-F]+)\}|.)/gu, (_, escape, hex) => {
    if (hex !== undefined) return String.fromCodePoint(Number.parseInt(hex, 16));
    const simple: Record<string, string> = { n: "\n", t: "\t", r: "\r", "0": "\0" };
    return simple[escape] ?? escape;
  });
}

/** The opt-in Japanese and Chinese catalogs (`i18n/<code>.json`, shipped as
 * `@vizejs/locale-<code>`): the text of every key in those locales. */
export function localizedCatalogs(): Record<"ja" | "zh", Record<string, string>> {
  const catalog = (code: string): Record<string, string> =>
    JSON.parse(read("crates", "vize_carton", "src", "i18n", `${code}.json`));
  return { ja: catalog("ja"), zh: catalog("zh") };
}

/** The `(key, en)` tuples of a Rust translation table, in order, with their
 * ja and zh text from the opt-in catalogs (empty when a catalog lacks it). */
export function parseEntries(
  source: string,
  catalogs = localizedCatalogs(),
): Array<[string, Entry]> {
  const tuple = new RegExp(
    String.raw`\(\s*(${stringLiteral})\s*,\s*(${stringLiteral})\s*,?\s*\)`,
    "gu",
  );
  return [...source.matchAll(tuple)].map((match) => {
    const key = rustString(match[1]);
    return [
      key,
      { en: rustString(match[2]), ja: catalogs.ja[key] ?? "", zh: catalogs.zh[key] ?? "" },
    ];
  });
}

/** The per-producer Rust catalog tables, in registration order. */
export function catalogEntries(): Array<[string, Entry]> {
  const catalogs = localizedCatalogs();
  return [
    "i18n_render.rs",
    "i18n_explain.rs",
    "i18n_compiler.rs",
    "i18n_compiler_template.rs",
    "i18n_compiler_directive.rs",
    "i18n_rules_markup.rs",
    "i18n_rules_markup_compatibility.rs",
    "i18n_rules_script.rs",
    "i18n_rules_script_more.rs",
    "i18n_rules_type_aware.rs",
    "i18n_rules_ecosystem.rs",
    "i18n_l3.rs",
    "i18n_croquis.rs",
    "i18n_croquis_more.rs",
    "i18n_croquis_rest.rs",
    "i18n_croquis_last.rs",
  ].flatMap((file) => parseEntries(read("crates", "vize_carton", "src", file), catalogs));
}

/** Every translation shipped by the older sources: `i18n/en.json` and the
 * `i18n_supplemental*.rs` tables, with their ja and zh text from the opt-in
 * catalogs, as `key → partial entry`. */
export function legacyTranslations(): Map<string, Partial<Entry>> {
  const catalogs = localizedCatalogs();
  const merged = new Map<string, Partial<Entry>>();
  const english = JSON.parse(read("crates", "vize_carton", "src", "i18n", "en.json"));
  for (const [key, en] of Object.entries(english as Record<string, string>)) {
    const entry: Partial<Entry> = { en };
    if (key in catalogs.ja) entry.ja = catalogs.ja[key];
    if (key in catalogs.zh) entry.zh = catalogs.zh[key];
    merged.set(key, entry);
  }
  for (const file of [
    "i18n_supplemental.rs",
    "i18n_supplemental_extra.rs",
    "i18n_supplemental_extra2.rs",
  ]) {
    for (const [key, entry] of parseEntries(read("crates", "vize_carton", "src", file), catalogs)) {
      merged.set(key, entry);
    }
  }
  return merged;
}

function rustFiles(dir: string): string[] {
  return fs.readdirSync(path.join(repoRoot, dir), { withFileTypes: true }).flatMap((entry) => {
    const child = path.join(dir, entry.name);
    if (entry.isDirectory()) return rustFiles(child);
    return entry.name.endsWith(".rs") ? [child] : [];
  });
}

/** Literal or file-local constant strings in `RuleMeta`-family declarations. */
export function parseRuleDescriptions(source: string): Array<[string, string]> {
  const value = `(?:${stringLiteral}|[A-Z][A-Z0-9_]*)`;
  const meta = new RegExp(
    String.raw`\b(?:RuleMeta|ScriptRuleMeta|CssRuleMeta|MuseaRuleMeta)\s*\{\s*name:\s*(${value})\s*,\s*description:\s*(${value})(?=\s*[,}])`,
    "gsu",
  );
  const resolveString = (expression: string): string => {
    if (expression.startsWith('"')) return rustString(expression);
    const declaration = new RegExp(
      String.raw`\bconst\s+${expression}\s*:\s*&(?:'static\s+)?str\s*=\s*(${stringLiteral})\s*;`,
      "u",
    );
    const literal = declaration.exec(source)?.[1];
    if (literal === undefined) throw new Error(`Unresolved RuleMeta string: ${expression}`);
    return rustString(literal);
  };
  const descriptions: Array<[string, string]> = [...source.matchAll(meta)].map((match) => [
    resolveString(match[1]),
    resolveString(match[2]),
  ]);

  // These local macros keep compatibility-rule families uniform. Their
  // invocations still declare concrete RuleMeta values, so include their
  // literal name and description arguments in the source-level catalogue.
  const metaInvocation = new RegExp(
    String.raw`\bRuleMeta\s*=\s*meta!\(\s*(${stringLiteral})\s*,\s*(${stringLiteral})\s*,?\s*\)`,
    "gsu",
  );
  for (const match of source.matchAll(metaInvocation)) {
    descriptions.push([rustString(match[1]), rustString(match[2])]);
  }
  const coreRuleInvocation = new RegExp(
    String.raw`\bcore_rule!\(\s*[A-Za-z_][A-Za-z0-9_]*\s*,\s*[A-Z][A-Z0-9_]*\s*,\s*(${stringLiteral})\s*,\s*(${stringLiteral})\s*,`,
    "gsu",
  );
  for (const match of source.matchAll(coreRuleInvocation)) {
    descriptions.push([rustString(match[1]), rustString(match[2])]);
  }

  return descriptions;
}

/** Every lint rule's name and `RuleMeta`-family English description. */
export function parseRules(): Map<string, string> {
  const rules = new Map<string, string>();
  for (const file of rustFiles(path.join("crates", "vize_patina", "src", "rules")).sort()) {
    for (const [name, description] of parseRuleDescriptions(read(file)))
      rules.set(name, description);
  }
  return rules;
}

/** Every rule without a description in some locale, and every catalogue
 * description whose English drifts from its rule or names no rule. */
export function ruleProblems(
  rules: Map<string, string>,
  legacy: Map<string, Partial<Entry>>,
  entries: Array<[string, Entry]>,
): string[] {
  const problems: string[] = [];
  const owned = new Map(entries.filter(([key]) => key.endsWith(".description")));
  for (const [key, entry] of owned) {
    const rule = key.slice(0, -".description".length);
    if (!rules.has(rule)) problems.push(`\`${key}\` describes no registered rule`);
    else if (entry.en !== rules.get(rule)) problems.push(`\`${key}\` en differs from its RuleMeta`);
    if (legacy.has(key)) problems.push(`\`${key}\` is catalogued twice`);
  }
  for (const rule of rules.keys()) {
    const entry: Partial<Entry> =
      owned.get(`${rule}.description`) ?? legacy.get(`${rule}.description`) ?? {};
    for (const locale of locales) {
      if ((entry[locale] ?? "").trim() === "") {
        problems.push(`\`${rule}\` has no description in ${locale}`);
      }
    }
  }
  return problems;
}

/** The body of the first `{ … }` block after `anchor`. */
export function block(source: string, anchor: string): string {
  const start = source.indexOf(anchor);
  assert.notEqual(start, -1, `missing \`${anchor}\``);
  const open = source.indexOf("{", start);
  let depth = 0;
  for (let at = open; at < source.length; at += 1) {
    if (source[at] === "{") depth += 1;
    if (source[at] === "}") depth -= 1;
    if (depth === 0) return source.slice(open + 1, at);
  }
  throw new Error(`unterminated block after \`${anchor}\``);
}

/** The `Name::Variant` list between `anchor` and the next `];`. */
export function constList(source: string, anchor: string): string[] {
  const start = source.indexOf(anchor);
  assert.notEqual(start, -1, `missing \`${anchor}\``);
  return [...source.slice(start, source.indexOf("];", start)).matchAll(/Self::(\w+)/gu)].map(
    (match) => match[1],
  );
}

/** `Prefix::Variant => "text"` arms (a braced single-string arm included). */
export function stringArms(body: string, prefix: string): Map<string, string> {
  const arm = new RegExp(`${prefix}::(\\w+) =>\\s*\\{?\\s*(${stringLiteral})`, "gu");
  return new Map([...body.matchAll(arm)].map((match) => [match[1], rustString(match[2])]));
}

export interface Vocabulary {
  variants: string[];
  all: string[];
  keys: Map<string, string>;
  english: Map<string, string>;
}

/** The renderer's `Phrase` vocabulary, read from its source. */
export function parseVocabulary(source: string): Vocabulary {
  const variants = [...block(source, "pub enum Phrase").matchAll(/^\s*(\w+),$/gmu)].map(
    (match) => match[1],
  );
  return {
    variants,
    all: constList(source, "pub const ALL"),
    keys: stringArms(block(source, "pub const fn key"), "Self"),
    english: stringArms(block(source, "impl Catalog for EnglishCatalog"), "Phrase"),
  };
}

const placeholders = (text: string): string =>
  [...text.matchAll(/\{(\w+)\}/gu)]
    .map((match) => match[1])
    .sort()
    .join(",");

/** Every malformed table entry: duplicates, blanks, drifted placeholders. */
export function tableProblems(entries: Array<[string, Entry]>): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const [key, entry] of entries) {
    if (seen.has(key)) problems.push(`duplicate catalog key \`${key}\``);
    seen.add(key);
    for (const locale of locales) {
      if (entry[locale].trim() === "") problems.push(`\`${key}\` is empty in ${locale}`);
    }
    for (const locale of ["ja", "zh"] as const) {
      if (placeholders(entry[locale]) !== placeholders(entry.en)) {
        problems.push(`\`${key}\` in ${locale} does not use the en placeholders`);
      }
    }
  }
  return problems;
}

/** Every way the renderer vocabulary and the table disagree. */
export function vocabularyProblems(
  vocabulary: Vocabulary,
  entries: Array<[string, Entry]>,
): string[] {
  const problems: string[] = [];
  const table = new Map(entries);
  if (vocabulary.all.join(",") !== vocabulary.variants.join(",")) {
    problems.push("Phrase::ALL does not list every variant in declaration order");
  }
  for (const variant of vocabulary.variants) {
    const key = vocabulary.keys.get(variant);
    if (key === undefined) {
      problems.push(`Phrase::${variant} has no key`);
      continue;
    }
    const entry = table.get(key);
    if (entry === undefined) {
      problems.push(`Phrase::${variant} (\`${key}\`) is missing from the catalog`);
    } else if (vocabulary.english.get(variant) !== entry.en) {
      problems.push(`EnglishCatalog disagrees with the en catalog for \`${key}\``);
    }
  }
  return problems;
}

export interface CompilerCodes {
  variants: string[];
  all: string[];
  codes: Map<string, string>;
  messages: Map<string, string>;
}

/** `vize_relief::ErrorCode`: variants, `ALL`, `code()` and `message()`. */
export function parseCompilerCodes(): CompilerCodes {
  const errors = read("davinci", "vize_l0", "src", "compiler_error.rs");
  const codes = read("davinci", "vize_l0", "src", "compiler_error", "codes.rs");
  const variants = [...block(errors, "pub enum ErrorCode").matchAll(/^\s*(\w+) = \d+,$/gmu)].map(
    (match) => match[1],
  );
  return {
    variants,
    all: constList(codes, "pub const ALL"),
    codes: stringArms(block(codes, "pub const fn code"), "Self"),
    messages: stringArms(block(errors, "pub fn message"), "Self"),
  };
}

const kebab = (variant: string): string =>
  variant.replace(/(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/gu, "-").toLowerCase();

/** Every compiler code without a stable name, a catalog entry or its English. */
export function compilerProblems(
  compiler: CompilerCodes,
  entries: Array<[string, Entry]>,
): string[] {
  const problems: string[] = [];
  const table = new Map(entries);
  if (compiler.all.join(",") !== compiler.variants.join(",")) {
    problems.push("ErrorCode::ALL does not list every variant in declaration order");
  }
  for (const variant of compiler.variants) {
    const code = compiler.codes.get(variant);
    if (code !== `compiler/${kebab(variant)}`) {
      problems.push(`ErrorCode::${variant} is not named \`compiler/${kebab(variant)}\``);
      continue;
    }
    for (const part of ["message", "help"]) {
      if (!table.has(`${code}.${part}`)) problems.push(`\`${code}.${part}\` is not catalogued`);
    }
    const english = table.get(`${code}.message`)?.en;
    if (english !== undefined && english !== compiler.messages.get(variant)) {
      problems.push(`\`${code}.message\` en differs from ErrorCode::message()`);
    }
  }
  return problems;
}
