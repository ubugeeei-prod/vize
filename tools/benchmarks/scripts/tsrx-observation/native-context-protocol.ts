/** Finite b909 context/schema subset; no IO transport or campaign authority. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
type Role = "base" | "head";
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export const object = (v: unknown): Record<string, unknown> => {
  assert.ok(v !== null && typeof v === "object" && !Array.isArray(v));
  return v as Record<string, unknown>;
};
export const string = (v: unknown): string => {
  assert.equal(typeof v, "string");
  return v as string;
};
export const number = (v: unknown): number => {
  assert.ok(typeof v === "number" && Number.isSafeInteger(v));
  return v;
};
export const array = (v: unknown): unknown[] => {
  assert.ok(Array.isArray(v));
  return v;
};
export const strings = (v: unknown): string[] => array(v).map(string);
export const sha = (v: string | Uint8Array): string => createHash("sha256").update(v).digest("hex");
/** Decode retained raw bytes without replacing invalid input or hiding a BOM. */
export const fatalUtf8 = (bytes: Uint8Array): string =>
  new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
export const encoded = (v: unknown): string =>
  JSON.stringify(v, (_key, item: unknown) =>
    item !== null && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)))
      : item,
  );
export const save = (file: string, value: unknown): void => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
};
/** A finite JSON parser rejects duplicate keys before they can disappear. */
export function parseJson(text: string): Json {
  let at = 0;
  const space = () => {
    while (/[\t\r\n ]/u.test(text[at] ?? "x")) at++;
  };
  const quoted = (): string => {
    const start = at++;
    assert.equal(text[start], '"');
    while (at < text.length) {
      const c = text[at++];
      if (c === "\\") at++;
      else if (c === '"') return JSON.parse(text.slice(start, at)) as string;
    }
    throw new Error("unterminated JSON string");
  };
  const value = (): Json => {
    space();
    const c = text[at];
    if (c === '"') return quoted();
    if (c === "{") {
      at++;
      const result: { [key: string]: Json } = {};
      const keys = new Set<string>();
      space();
      if (text[at] === "}") {
        at++;
        return result;
      }
      while (true) {
        space();
        assert.equal(text[at], '"');
        const key = quoted();
        assert.ok(!keys.has(key), `duplicate JSON key: ${key}`);
        keys.add(key);
        space();
        assert.equal(text[at++], ":");
        Object.defineProperty(result, key, {
          value: value(),
          enumerable: true,
          configurable: true,
          writable: true,
        });
        space();
        const delimiter = text[at++];
        if (delimiter === "}") return result;
        assert.equal(delimiter, ",");
      }
    }
    if (c === "[") {
      at++;
      const result: Json[] = [];
      space();
      if (text[at] === "]") {
        at++;
        return result;
      }
      while (true) {
        result.push(value());
        space();
        const delimiter = text[at++];
        if (delimiter === "]") return result;
        assert.equal(delimiter, ",");
      }
    }
    for (const [token, item] of [
      ["true", true],
      ["false", false],
      ["null", null],
    ] as const)
      if (text.startsWith(token, at)) {
        at += token.length;
        return item;
      }
    const token = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/u.exec(text.slice(at));
    assert.ok(token);
    at += token[0].length;
    const result = Number(token[0]);
    assert.ok(Number.isFinite(result));
    return result;
  };
  const result = value();
  space();
  assert.equal(at, text.length, "trailing JSON bytes");
  return result;
}
export interface Program {
  root: string;
  tsconfig: string;
  compilerOptions: Record<string, unknown>;
  files: string[];
}
export interface Packet {
  files: { file: string; diagnostics: string[] }[];
  programs: Program[];
  errorCount: number;
  warningCount: number;
  fileCount: number;
}
export function packet(text: string, files: string[], programs?: Program[]): Packet {
  const raw = object(parseJson(text));
  assert.deepEqual(Object.keys(raw).sort(), [
    "errorCount",
    "fileCount",
    "files",
    "programs",
    "warningCount",
  ]);
  const rows = array(raw.files).map((v) => {
    const row = object(v);
    assert.deepEqual(Object.keys(row).sort(), ["diagnostics", "file"]);
    return { file: string(row.file), diagnostics: strings(row.diagnostics) };
  });
  assert.deepEqual(
    rows.map((row) => row.file),
    files,
  );
  assert.equal(number(raw.fileCount), files.length);
  let errors = 0,
    warnings = 0;
  for (const row of rows)
    for (const message of row.diagnostics) {
      if (message.startsWith("error:")) errors++;
      else if (message.startsWith("warning:")) warnings++;
      else throw new Error("unknown severity");
    }
  assert.equal(raw.errorCount, errors);
  assert.equal(raw.warningCount, warnings);
  const actualPrograms = array(raw.programs).map((v) => {
    const p = object(v);
    assert.deepEqual(Object.keys(p).sort(), ["compilerOptions", "files", "root", "tsconfig"]);
    assert.equal(p.root, ".");
    assert.equal(p.tsconfig, "tsconfig.json");
    assert.deepEqual(strings(p.files), files);
    return {
      root: string(p.root),
      tsconfig: string(p.tsconfig),
      compilerOptions: object(p.compilerOptions),
      files: strings(p.files),
    };
  });
  assert.equal(actualPrograms.length, 1);
  if (programs) assert.deepEqual(actualPrograms, programs);
  // All accepted fields above remain present, including program metadata and diagnostic duplicates.
  return raw as unknown as Packet;
}
export interface Workload {
  inputInventory: { path: string; bytes: number; sha256: string }[];
  expectedCheckedFiles: string[];
  expectedPrograms: Program[];
  expectedErrorCounts: Record<Role, number | null>;
  expectedDiagnosticStrings: Record<Role, Record<string, string[]> | null>;
}
