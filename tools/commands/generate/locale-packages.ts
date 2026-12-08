/**
 * Copies the opt-in locale catalogs into their npm packages.
 *
 * Usage: node tools/commands/generate/locale-packages.ts [--check]
 *
 * `crates/vize_carton/src/i18n/<code>.json` is the single source of every
 * Japanese and Chinese message. The Rust crate embeds it only under its
 * `embedded-locales` test feature; shipped binaries load it at runtime from
 * `@vizejs/locale-<code>/messages.json`, which must be a byte-identical copy.
 * `--check` fails instead of writing when a copy is stale.
 */
import fs from "node:fs";
import path from "node:path";

import {
  isEntrypoint,
  printLine,
  repositoryRoot,
  runEntrypoint,
} from "../../support/command-runtime.ts";

/** The opt-in locales: every built-in locale except English. */
export const OPT_IN_LOCALES = ["ja", "zh"] as const;
export type OptInLocale = (typeof OPT_IN_LOCALES)[number];

/** The canonical catalog of `code`, relative to the repository root. */
export const catalogSource = (code: OptInLocale): string =>
  `crates/vize_carton/src/i18n/${code}.json`;

/** The catalog an npm package ships, relative to the repository root. */
export const catalogPackageCopy = (code: OptInLocale): string => `npm/locale/${code}/messages.json`;

export function generateLocalePackages(args: readonly string[] = process.argv.slice(2)): number {
  const check = args.includes("--check");
  if (args.some((arg) => arg !== "--check")) {
    printLine("Usage: node tools/commands/generate/locale-packages.ts [--check]");
    return 1;
  }
  const root = repositoryRoot(import.meta.url);
  let stale = 0;
  for (const code of OPT_IN_LOCALES) {
    const source = fs.readFileSync(path.join(root, catalogSource(code)));
    const target = path.join(root, catalogPackageCopy(code));
    const current = fs.existsSync(target) ? fs.readFileSync(target) : null;
    if (current !== null && current.equals(source)) continue;
    if (check) {
      printLine(`${catalogPackageCopy(code)} differs from ${catalogSource(code)}`);
      stale += 1;
      continue;
    }
    fs.writeFileSync(target, source);
  }
  if (stale > 0) {
    printLine("Run: node tools/commands/generate/locale-packages.ts");
    return 1;
  }
  return 0;
}

if (isEntrypoint(import.meta.url)) runEntrypoint(() => generateLocalePackages());
