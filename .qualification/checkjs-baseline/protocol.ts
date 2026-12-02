/** Strict-TS draft campaign authorities. JSON objects are preserved in full. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
export const ROOT = path.dirname(fileURLToPath(import.meta.url));
export const BASE = "c773ec34518e1eb325a48efa28cb49c8394ec1e9";
export type Role = "base" | "head";
export const roles: Role[] = ["base", "head"];
export type Profile = "ci-opt" | "release";
export type Lane = "check-1" | "check-max";
export type Mode = "fresh" | "primed";
export type Comparison = "ab" | "aa" | "hh";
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
export const env = (name: string): string => {
  const value = process.env[name];
  assert.ok(value, `missing ${name}`);
  return value;
};
export const sourceSha = (v: string): string => {
  assert.match(v, /^[0-9a-f]{40}$/u);
  return v;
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
export const readJson = (file: string): Json => parseJson(fs.readFileSync(file, "utf8"));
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
export interface Plan {
  id: string;
  profiles: Profile[];
  lanes: Lane[];
  modes: Mode[];
  comparisons: Record<Comparison, [Role, Role]>;
  workloads: Record<string, Workload>;
  runtime: {
    vueVersion: string;
    vuePackageJsonSha256: string;
    corsaVersion: string;
    corsaSha256: string;
  };
  provider: Record<string, unknown>;
  typescriptOracle: { version: string; packageJsonSha256: string };
  sdkReferenceSha256: string;
  protocolSourcePins: { path: string; sha256: string }[];
  timeoutSeconds: number;
}
export function parsePlan(text: string): Plan {
  const raw = object(parseJson(text));
  assert.deepEqual(raw.futureBinarySources, { base: null, head: null });
  assert.deepEqual(object(raw.sdkConsumer).futureSources, { base: null, head: null });
  assert.equal(raw.schema, 1);
  assert.equal(raw.baseSource, BASE);
  assert.equal(raw.pairs, 16);
  assert.equal(raw.primeRunsPerSide, 2);
  assert.equal(raw.rssRunsPerSide, 3);
  assert.deepEqual(raw.profiles, ["ci-opt", "release"]);
  assert.deepEqual(raw.lanes, ["check-1", "check-max"]);
  assert.deepEqual(raw.modes, ["fresh", "primed"]);
  assert.deepEqual(raw.comparisons, {
    ab: ["base", "head"],
    aa: ["base", "base"],
    hh: ["head", "head"],
  });
  const workloads: Record<string, Workload> = {};
  for (const [id, value] of Object.entries(object(raw.workloads))) {
    const row = object(value),
      expectedCheckedFiles = strings(row.expectedCheckedFiles);
    assert.equal(row.expectedFileCount, expectedCheckedFiles.length);
    const programs = array(row.expectedPrograms).map((value) => {
      const p = object(value);
      assert.equal(p.root, ".");
      assert.equal(p.tsconfig, "tsconfig.json");
      assert.deepEqual(p.files, expectedCheckedFiles);
      return {
        root: string(p.root),
        tsconfig: string(p.tsconfig),
        compilerOptions: object(p.compilerOptions),
        files: strings(p.files),
      };
    });
    const expectedErrorCounts = { base: null, head: null } as Record<Role, number | null>;
    const expectedDiagnosticStrings = { base: null, head: null } as Record<
      Role,
      Record<string, string[]> | null
    >;
    for (const role of roles) {
      const count = object(row.expectedErrorCounts)[role];
      expectedErrorCounts[role] = count === null ? null : number(count);
      const messages = object(row.expectedDiagnosticStrings)[role];
      expectedDiagnosticStrings[role] =
        messages === null
          ? null
          : Object.fromEntries(
              Object.entries(object(messages)).map(([file, values]) => [file, strings(values)]),
            );
    }
    workloads[id] = {
      inputInventory: array(row.inputInventory).map((value) => {
        const entry = object(value);
        const file = string(entry.path);
        assert.ok(!path.isAbsolute(file) && !file.split("/").includes(".."));
        return { path: file, bytes: number(entry.bytes), sha256: string(entry.sha256) };
      }),
      expectedCheckedFiles,
      expectedPrograms: programs,
      expectedErrorCounts,
      expectedDiagnosticStrings,
    };
  }
  const runtime = object(raw.runtime);
  return {
    id: string(raw.id),
    profiles: ["ci-opt", "release"],
    lanes: ["check-1", "check-max"],
    modes: ["fresh", "primed"],
    comparisons: { ab: ["base", "head"], aa: ["base", "base"], hh: ["head", "head"] },
    workloads,
    runtime: {
      vueVersion: string(runtime.vueVersion),
      vuePackageJsonSha256: string(runtime.vuePackageJsonSha256),
      corsaVersion: string(runtime.corsaVersion),
      corsaSha256: string(runtime.corsaSha256),
    },
    sdkReferenceSha256: string(
      object(object(raw.sdkConsumer).independentReference).completedReceiptSha256,
    ),
    provider: object(raw.provider),
    typescriptOracle: {
      version: string(object(raw.typescriptOracle).version),
      packageJsonSha256: string(object(raw.typescriptOracle).packageJsonSha256),
    },
    protocolSourcePins: array(raw.protocolSourcePins).map((value) => {
      const pin = object(value);
      return { path: string(pin.path), sha256: string(pin.sha256) };
    }),
    timeoutSeconds: number(raw.timeoutSeconds),
  };
}
export type Witness = {
  receipts: { path: string; bytes: number; sha256: string; key: string }[];
  buildInfo: { path: string; bytes: number; sha256: string }[];
};
export function cacheWitness(root: string): Witness {
  const result: Witness = { receipts: [], buildInfo: [] };
  const walk = (directory: string) => {
    for (const entry of fs
      .readdirSync(directory, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name))) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (entry.isFile() && entry.name.endsWith(".tsbuildinfo")) {
        const data = fs.readFileSync(file);
        const row = { path: path.relative(root, file), bytes: data.length, sha256: sha(data) };
        if (entry.name.endsWith(".receipt.tsbuildinfo")) {
          const key = string(object(parseJson(fatalUtf8(data))).key);
          assert.ok(key);
          result.receipts.push({ ...row, key });
        } else result.buildInfo.push(row);
      }
    }
  };
  if (fs.existsSync(root)) walk(root);
  return result;
}
export function stable(before: Witness, after: Witness): void {
  assert.ok(before.receipts.length && before.buildInfo.length);
  assert.deepEqual(after, before, "warm receipt/build info changed");
}
export function verifyInputs(plan: Plan, id: string, directory: string): void {
  const workload = plan.workloads[id]!;
  for (const entry of workload.inputInventory) {
    const bytes = fs.readFileSync(path.join(directory, entry.path));
    assert.equal(bytes.length, entry.bytes);
    assert.equal(sha(bytes), entry.sha256);
  }
  const actual: string[] = [];
  const walk = (cwd: string) => {
    for (const entry of fs.readdirSync(cwd, { withFileTypes: true })) {
      if (["node_modules", ".vize", ".vize-cache"].includes(entry.name)) continue;
      const file = path.join(cwd, entry.name);
      if (entry.isDirectory()) walk(file);
      else {
        assert.ok(entry.isFile());
        actual.push(path.relative(directory, file));
      }
    }
  };
  walk(directory);
  assert.deepEqual(
    actual.sort(),
    workload.inputInventory.map((row) => row.path),
  );
}
export const binaryIdentity = (file: string) => {
  const absolute = fs.realpathSync(file);
  const bytes = fs.readFileSync(absolute);
  return { path: absolute, bytes: bytes.length, sha256: sha(bytes) };
};
