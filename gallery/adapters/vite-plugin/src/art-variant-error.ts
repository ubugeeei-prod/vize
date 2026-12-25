/**
 * A failed variant compile, told at the author's place.
 *
 * A variant compiles inside a generated component, so the compiler's positions
 * count in a text nobody wrote. They are followed back into the art file here,
 * and dropped where the generated text did not come from the variant's template.
 */

import {
  codeFrame,
  errorLines,
  LINE_BREAK,
  located,
  type SfcErrorDetail,
} from "../../../../builders/shared/code-frame.ts";
import { artScopeAttribute } from "./art-style.js";

/** What musea writes into the target tag to apply the variant's props and attributes. */
export const VARIANT_BINDINGS_ATTRIBUTE = 'v-bind="__museaVariantBindings"';

export interface FailedVariant {
  /** The art file and its text. */
  file: string;
  text: string;
  name: string;
  /** The component that was compiled for the variant. */
  generated: string;
  errors: readonly string[];
  details?: readonly SfcErrorDetail[];
}

export type VariantCompileError = Error & {
  /** Vite and Rollup read `id`, `loc` and `frame` off a plugin's error. */
  id: string;
  loc?: { file: string; line: number; column: number };
  frame?: string;
};

export function variantCompileError(failed: FailedVariant): VariantCompileError {
  const { file, text, name, errors } = failed;
  const details = failed.details?.map((detail) => authoredDetail(failed, detail));
  const lines = details?.length ? errorLines(details) : errors;
  const error: VariantCompileError = Object.assign(
    new Error(
      `[musea] Failed to compile variant "${name}" in ${file}:\n${lines.map((line) => `  - ${line}`).join("\n")}`,
    ),
    { id: file },
  );
  const first = details?.find(located);
  if (first) {
    error.loc = { file, line: first.line, column: first.column ?? 0 };
    const frame = codeFrame(text, first);
    if (frame !== undefined) error.frame = frame;
  }
  return error;
}

function authoredDetail(failed: FailedVariant, detail: SfcErrorDetail): SfcErrorDetail {
  const { message, code } = detail;
  const plain = { message, ...(code === undefined ? {} : { code }) };
  const start = authoredOffset(failed, offsetAt(failed.generated, detail.line, detail.column));
  if (start === undefined) return plain;
  const end = authoredOffset(failed, offsetAt(failed.generated, detail.endLine, detail.endColumn));
  const from = positionAt(failed.text, start);
  const to = end === undefined ? undefined : positionAt(failed.text, end);
  return { ...plain, ...from, ...(to ? { endLine: to.line, endColumn: to.column } : {}) };
}

/** The art file's offset of the generated component's `offset`, if the author wrote it. */
function authoredOffset(failed: FailedVariant, offset: number | undefined): number | undefined {
  if (offset === undefined) return undefined;
  const { file, text, name, generated } = failed;
  const wrapper = /<\/script>\n<template><div data-variant="[^"]*">/u.exec(generated);
  if (!wrapper) return undefined;
  const template = wrapper.index + wrapper[0].length;
  if (offset < template) return undefined;
  const added = [` ${artScopeAttribute(file)}`, ` ${VARIANT_BINDINGS_ATTRIBUTE}`];
  for (const start of variantStarts(text, name)) {
    const found = follow(generated, template, offset, text, start, added);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** A comment, or a tag with its name; a quoted attribute value may hold a `>`. */
const COMMENT_OR_TAG =
  /<!--[\s\S]*?(?:-->|$)|<(\/?[a-z][^\s/>]*)(?=[\s/>])(?:[^>"']|"[^"]*"|'[^']*')*>/giu;
const RAW_TEXT = new Set(["script", "style", "textarea", "title"]);

/**
 * Where the template of each `<variant>` with this name starts. Only elements
 * of the `<art>` block count, not a comment, raw text, another block or a
 * variant inside another variant. As in the native block scan, only a root
 * `<template>` ends at its matching end tag; other blocks end at the first one.
 */
function* variantStarts(text: string, name: string): Generator<number> {
  let inArt = false;
  let depth = 0;
  let templates = 0;
  const scan = new RegExp(COMMENT_OR_TAG);
  for (let match = scan.exec(text); match; match = scan.exec(text)) {
    const [source, tag] = match;
    if (tag === undefined) continue;
    const end = scan.lastIndex;
    if (tag === "/art" && inArt) return;
    const opens = !tag.startsWith("/") && !source.endsWith("/>");
    if (tag === "template" && !inArt) templates += opens ? 1 : 0;
    else if (tag === "/template" && templates > 0) templates -= 1;
    else if (tag === "art" && templates === 0) inArt = true;
    else if (tag === "/variant" && depth > 0) depth -= 1;
    else if (tag === "variant" && inArt) {
      const nested = depth > 0;
      if (opens) depth += 1;
      if (nested || attributeValue(source, "name") !== name) continue;
      yield end + /^\s*/u.exec(text.slice(end))![0].length;
    } else if (opens && (RAW_TEXT.has(tag) || (!inArt && templates === 0))) {
      scan.lastIndex = Math.max(end, text.indexOf(`</${tag}`, end));
    }
  }
}

const ATTRIBUTE = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>][^\s>]*)))?/gu;

/** The value of the first attribute with this name that carries one, quoted or bare. */
function attributeValue(tag: string, name: string): string | undefined {
  for (const [, key, double, single, bare] of tag.matchAll(ATTRIBUTE)) {
    const value = double ?? single ?? bare;
    if (key === name && value !== undefined) return value;
  }
  return undefined;
}

/**
 * Walks the generated and the authored template together up to `target`. They
 * differ by the attributes musea adds and by the spacing inside a tag; any
 * other difference means that the authored text is not where this came from.
 */
function follow(
  generated: string,
  from: number,
  target: number,
  text: string,
  start: number,
  added: readonly string[],
): number | undefined {
  const space = (char: string | undefined) => char !== undefined && /\s/u.test(char);
  let at = start;
  let index = from;
  while (index < target) {
    const attribute = added.find((value) => generated.startsWith(value, index));
    if (attribute && !text.startsWith(attribute, at)) index += attribute.length;
    else if (generated[index] === text[at]) {
      index += 1;
      at += 1;
    } else if (space(generated[index])) index += 1;
    else if (space(text[at])) at += 1;
    else return undefined;
  }
  return at;
}

function offsetAt(text: string, line: number | undefined, column = 0): number | undefined {
  if (line === undefined) return undefined;
  const breaks = [...text.matchAll(new RegExp(LINE_BREAK, "gu"))];
  if (line === 1) return column;
  const before = breaks[line - 2];
  return before ? before.index + before[0].length + column : undefined;
}

function positionAt(text: string, offset: number): { line: number; column: number } {
  const lines = text.slice(0, offset).split(LINE_BREAK);
  return { line: lines.length, column: lines.at(-1)!.length };
}
