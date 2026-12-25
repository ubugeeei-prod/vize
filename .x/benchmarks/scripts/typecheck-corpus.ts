#!/usr/bin/env node
/**
 * The type-check corpus: the generated SFCs every compared checker accepts as
 * Vue. `node typecheck-corpus.ts <count>` generates a corpus whose selection
 * reaches `count` files.
 */
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { generateCorpus, SFC_TEMPLATES } from "./generate.mjs";

// An undecorated exported class is not a Vue component for Vue's runtime or for
// vue-tsc, so the type-check corpus leaves this template out; every checker
// then reads only SFCs that all of them accept as Vue.
export const CLASS_STYLE_TEMPLATE_INDEX: number = SFC_TEMPLATES.findIndex((template: string) =>
  template.includes("export default class "),
);

const excluded = (index: number) =>
  CLASS_STYLE_TEMPLATE_INDEX >= 0 && index % SFC_TEMPLATES.length === CLASS_STYLE_TEMPLATE_INDEX;

/** The first `limit` generated files every compared type checker accepts as Vue. */
export function typecheckCorpusFiles(files: string[], limit = Infinity): string[] {
  return files
    .filter((file) => {
      const index = Number(/^Component(\d+)\.vue$/u.exec(file)?.[1]);
      return !Number.isInteger(index) || !excluded(index);
    })
    .slice(0, limit);
}

/** How many of the first `size` generated files the type-check corpus keeps. */
function eligibleTypecheckFiles(size: number): number {
  let kept = 0;
  for (let index = 0; index < size; index++) if (!excluded(index)) kept++;
  return kept;
}

/** The smallest generated corpus whose type-check selection reaches `count` files. */
export function corpusSizeForTypecheck(count: number): number {
  let size = count;
  while (eligibleTypecheckFiles(size) < count) size++;
  return size;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const count = Number.parseInt(process.argv[2] ?? "", 10);
  if (!(count > 0)) throw new Error("usage: typecheck-corpus.ts <type-checked file count>");
  generateCorpus({ fileCount: corpusSizeForTypecheck(count) });
}
