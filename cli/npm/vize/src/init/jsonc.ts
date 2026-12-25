/**
 * Text-preserving edits to a JSON or JSONC document.
 *
 * `turbo.json` is hand-written and often carries comments, so re-serializing it
 * would drop them and reflow every inline array. These helpers only insert
 * text: they locate an object's members by scanning past strings and comments,
 * then append new members after the last existing one. Anything the scanner
 * does not understand makes the caller refuse instead of guessing.
 */

export type JsonIndent = string;

/** Parses JSONC (comments, trailing commas). Returns `undefined` on failure. */
export function parseJsonc(source: string): unknown {
  try {
    return JSON.parse(stripJsonc(source)) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * Replaces comments with spaces and drops trailing commas, keeping offsets
 * stable for everything else.
 */
export function stripJsonc(source: string): string {
  let output = "";
  let index = 0;
  while (index < source.length) {
    const char = source[index]!;
    if (char === '"') {
      const end = skipString(source, index);
      output += source.slice(index, end);
      index = end;
      continue;
    }
    const commentEnd = skipComment(source, index);
    if (commentEnd !== index) {
      output += source.slice(index, commentEnd).replace(/[^\n]/gu, " ");
      index = commentEnd;
      continue;
    }
    if (char === ",") {
      const next = nextSignificant(source, index + 1);
      if (next < source.length && (source[next] === "}" || source[next] === "]")) {
        output += " ";
        index += 1;
        continue;
      }
    }
    output += char;
    index += 1;
  }
  return output;
}

/** Index of the `{` that opens the root object, or -1. */
export function rootObjectStart(source: string): number {
  const start = nextSignificant(source, source.charCodeAt(0) === 0xfeff ? 1 : 0);
  return source[start] === "{" ? start : -1;
}

/**
 * Index of the `{` that opens the object value of `key` directly inside the
 * object opened at `objectStart`, -1 when the key is absent, or null when the
 * key is present with a non-object value.
 */
export function memberObjectStart(source: string, objectStart: number, key: string): number | null {
  let index = objectStart + 1;
  let depth = 0;
  while (index < source.length) {
    const char = source[index]!;
    const commentEnd = skipComment(source, index);
    if (commentEnd !== index) {
      index = commentEnd;
      continue;
    }
    if (char === '"') {
      const end = skipString(source, index);
      if (depth === 0 && source[nextSignificant(source, end)] === ":") {
        const name = JSON.parse(source.slice(index, end)) as string;
        if (name === key) {
          const value = nextSignificant(source, nextSignificant(source, end) + 1);
          return source[value] === "{" ? value : null;
        }
      }
      index = end;
      continue;
    }
    if (char === "{" || char === "[") depth += 1;
    if (char === "}" || char === "]") {
      if (depth === 0) return -1;
      depth -= 1;
    }
    index += 1;
  }
  return -1;
}

/**
 * Appends `members` (already rendered as `"key": value`) to the object opened
 * at `objectStart`. Each member lands on its own line at `memberIndent`.
 */
export function appendMembers(
  source: string,
  objectStart: number,
  members: readonly string[],
  memberIndent: string,
  closingIndent: string,
): string {
  const close = matchingClose(source, objectStart);
  let last = -1;
  let index = objectStart + 1;
  while (index < close) {
    const commentEnd = skipComment(source, index);
    if (commentEnd !== index) {
      index = commentEnd;
      continue;
    }
    const char = source[index]!;
    if (char === '"') {
      index = skipString(source, index);
      last = index - 1;
      continue;
    }
    if (char === "{" || char === "[") {
      index = matchingClose(source, index) + 1;
      last = index - 1;
      continue;
    }
    if (!/\s/u.test(char)) last = index;
    index += 1;
  }
  const body = members.map((member) => `${memberIndent}${member}`).join(",\n");
  if (last === -1) {
    return `${source.slice(0, objectStart + 1)}\n${body}\n${closingIndent}${source.slice(close)}`;
  }
  const separator = source[last] === "," ? "" : ",";
  // A line comment trailing the last member stays with that member.
  const lineEnd = source.indexOf("\n", last + 1);
  const rest = lineEnd === -1 ? "" : source.slice(last + 1, lineEnd);
  if (lineEnd !== -1 && lineEnd < close && /^[\t ]*\/\/.*$/u.test(rest)) {
    return `${source.slice(0, last + 1)}${separator}${rest}\n${body}${source.slice(lineEnd)}`;
  }
  return `${source.slice(0, last + 1)}${separator}\n${body}${source.slice(last + 1)}`;
}

/**
 * Renders a JSON value at `level`. Arrays of primitives stay on one line when
 * short, matching how `turbo.json` files are usually written.
 */
export function renderJsonValue(value: unknown, indent: JsonIndent, level: number): string {
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    const inline = `[${value.map((entry) => JSON.stringify(entry)).join(", ")}]`;
    if (value.every((entry) => typeof entry !== "object") && inline.length <= 72) {
      return inline;
    }
    const inner = indent.repeat(level + 1);
    const entries = value.map((entry) => `${inner}${renderJsonValue(entry, indent, level + 1)}`);
    return `[\n${entries.join(",\n")}\n${indent.repeat(level)}]`;
  }
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value as Record<string, unknown>).filter(
      ([, entry]) => entry !== undefined,
    );
    if (entries.length === 0) return "{}";
    const inner = indent.repeat(level + 1);
    const members = entries.map(
      ([key, entry]) =>
        `${inner}${JSON.stringify(key)}: ${renderJsonValue(entry, indent, level + 1)}`,
    );
    return `{\n${members.join(",\n")}\n${indent.repeat(level)}}`;
  }
  return JSON.stringify(value);
}

/** The indentation unit a JSON file uses; two spaces when it cannot tell. */
export function detectIndentUnit(source: string): JsonIndent {
  return /^([\t ]+)["}/]/mu.exec(source)?.[1] ?? "  ";
}

function matchingClose(source: string, open: number): number {
  let depth = 0;
  let index = open;
  while (index < source.length) {
    const commentEnd = skipComment(source, index);
    if (commentEnd !== index) {
      index = commentEnd;
      continue;
    }
    const char = source[index]!;
    if (char === '"') {
      index = skipString(source, index);
      continue;
    }
    if (char === "{" || char === "[") depth += 1;
    if (char === "}" || char === "]") {
      depth -= 1;
      if (depth === 0) return index;
    }
    index += 1;
  }
  return source.length;
}

function nextSignificant(source: string, from: number): number {
  let index = from;
  while (index < source.length) {
    const commentEnd = skipComment(source, index);
    if (commentEnd !== index) {
      index = commentEnd;
      continue;
    }
    if (!/\s/u.test(source[index]!)) return index;
    index += 1;
  }
  return index;
}

function skipComment(source: string, index: number): number {
  if (source[index] !== "/") return index;
  const next = source[index + 1];
  if (next === "/") {
    const end = source.indexOf("\n", index);
    return end === -1 ? source.length : end;
  }
  if (next === "*") {
    const end = source.indexOf("*/", index + 2);
    return end === -1 ? source.length : end + 2;
  }
  return index;
}

function skipString(source: string, index: number): number {
  let cursor = index + 1;
  while (cursor < source.length) {
    const char = source[cursor]!;
    if (char === "\\") {
      cursor += 2;
      continue;
    }
    if (char === '"') return cursor + 1;
    cursor += 1;
  }
  return source.length;
}
