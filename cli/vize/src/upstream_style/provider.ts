// Embedded opt-in Node 24.2+ entry. The existing build bridge remains separate.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, isAbsolute, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Request = { file: string; lang: string; source: string };
class ProviderFailure extends Error {
  original: unknown;
  constructor(original: unknown) {
    super("The upstream provider rejected its original input");
    this.original = original;
  }
}
function invoke(method: unknown, receiver: unknown, args: unknown[]): unknown {
  if (typeof method !== "function") throw new Error("Provider method is not callable");
  try {
    const result: unknown = Reflect.apply(method, receiver, args);
    return result;
  } catch (error: unknown) {
    throw new ProviderFailure(error);
  }
}
function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function object(value: unknown): Record<string, unknown> {
  if (!isObject(value)) throw new Error("Expected an object");
  return value;
}
function string(value: unknown): string {
  if (typeof value !== "string") throw new Error("Expected a string");
  return value;
}
function json(value: unknown): Json {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (Array.isArray(value)) return value.map((entry: unknown) => json(entry));
  return Object.fromEntries(
    Object.entries(object(value)).map(([key, entry]) => [key, json(entry)]),
  );
}
function property(value: unknown, name: string): unknown {
  if (value === null || (typeof value !== "object" && typeof value !== "function"))
    return undefined;
  const result: unknown = Reflect.get(value, name);
  return result;
}
function call(value: unknown, name: string, args: unknown[]): unknown {
  const method = property(value, name);
  if (typeof method !== "function") throw new Error(`Provider does not expose ${name}`);
  return invoke(method, value, args);
}
function optionalString(value: unknown): string | null {
  return value === undefined || value === null ? null : string(value);
}
export function diagnosticValue(value: unknown): Json {
  if (value === undefined) return { $native: "undefined" };
  if (typeof value === "number" && !Number.isFinite(value))
    return { $native: "non-finite", value: String(value) };
  if (Array.isArray(value)) return Array.from(value, (entry: unknown) => diagnosticValue(entry));
  if (isObject(value))
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, diagnosticValue(entry)]),
    );
  return json(value);
}
function strings(value: unknown): string[] {
  if (!Array.isArray(value)) throw new Error("Expected a string array");
  return value.map((entry: unknown) => string(entry));
}
function input(value: unknown): Request {
  const row = object(value);
  if (Object.keys(row).sort().join(",") !== "file,lang,source")
    throw new Error("Unexpected request fields");
  const request = { file: string(row.file), lang: string(row.lang), source: string(row.source) };
  if (!isAbsolute(request.file) || !["scss", "sass", "less", "stylus"].includes(request.lang))
    throw new Error("Expected an absolute original file and canonical preprocessor language");
  return request;
}
function point(value: unknown): Json {
  if (value === undefined || value === null) return null;
  const output: Record<string, Json> = {};
  for (const name of ["offset", "line", "column"]) {
    const field = property(value, name);
    if (typeof field !== "number" || !Number.isSafeInteger(field) || field < 0)
      throw new Error("Invalid provider diagnostic position");
    output[name] = field;
  }
  return output;
}
export function diagnostic(
  error: unknown,
  emit: (text: string) => void = (text) => {
    process.stderr.write(text);
  },
): Json {
  const text = String(error);
  emit(text + "\n");
  const stack = optionalString(property(error, "stack"));
  // Preserve native diagnostics before any structured-field refusal. These
  // private per-request streams are retained by the version-owned outcome.
  if (stack !== null && stack !== text) emit(stack + "\n");
  const fields: Record<string, Json> = {};
  for (const name of [
    "type",
    "filename",
    "line",
    "column",
    "index",
    "callLine",
    "callExtract",
    "extract",
    "sassMessage",
    "sassStack",
    "lineno",
    "input",
  ]) {
    const field = property(error, name);
    const ownOrInherited =
      error !== null &&
      (typeof error === "object" || typeof error === "function") &&
      Reflect.has(error, name);
    if (field !== undefined || ownOrInherited) fields[name] = diagnosticValue(field);
  }
  const span = property(error, "span");
  if (span !== undefined && span !== null) {
    const url = property(span, "url");
    fields.span = {
      text: optionalString(property(span, "text")),
      url: url instanceof URL ? url.href : optionalString(url),
      start: point(property(span, "start")),
      end: point(property(span, "end")),
    };
  }
  return {
    text,
    message: optionalString(property(error, "message")),
    name: optionalString(property(error, "name")),
    stack,
    fields,
  };
}
function mapAssociation(raw: string | null, request: Request, dependencies: string[]): Json {
  if (raw === null) return { kind: "absent" };
  let row: Record<string, unknown>;
  let sources: string[];
  let contents: unknown[] | null;
  try {
    const parsed: unknown = JSON.parse(raw);
    row = object(parsed);
    sources = strings(row.sources);
    strings(row.names);
    string(row.mappings);
    if (row.version !== 3) throw new Error("Map version");
    if (row.sourceRoot !== undefined && row.sourceRoot !== null) string(row.sourceRoot);
    if (row.sourcesContent !== undefined) {
      if (!Array.isArray(row.sourcesContent) || row.sourcesContent.length !== sources.length)
        throw new Error("Map contents shape");
      contents = row.sourcesContent;
      for (const content of contents) if (content !== null) string(content);
    } else contents = null;
  } catch {
    return { kind: "refused", issue: "Shape" };
  }
  // Less rewrites literal POSIX backslashes. Accept such a map only when each
  // resolved source still names an actual known entry/dependency unchanged.
  const lossyLessNames =
    request.lang === "less" && [request.file, ...dependencies].some((file) => file.includes("\\"));
  const knownUrls = lossyLessNames
    ? new Set([request.file, ...dependencies].map((file) => pathToFileURL(file).href))
    : null;
  const base = pathToFileURL(resolve(dirname(request.file)) + "/");
  const entrypoint = pathToFileURL(request.file).href;
  const resolved: Json[] = [];
  for (const [index, source] of sources.entries()) {
    let url: URL;
    try {
      const root = optionalString(row.sourceRoot);
      // The owned calls set no sourceRoot. Preserve unexpected maps and refuse
      // association instead of inventing a new root or original-file span.
      if (root !== null && root !== "") throw new Error("Unexpected provider map root");
      if (request.lang === "scss" || request.lang === "sass" || /^(?:https?|file):/.test(source))
        url = new URL(source, base);
      // Less/Stylus report filesystem names. Treat literal %, # and ? in those
      // names as path bytes rather than URL escapes, fragments or queries.
      else url = pathToFileURL(resolve(dirname(request.file), source));
    } catch {
      return { kind: "refused", issue: "SourceResolution" };
    }
    // Multiple known files can collapse to one Less-normalized name, even
    // when that name also matches an existing dependency. Refuse association.
    if (knownUrls !== null && (knownUrls.size !== 1 || !knownUrls.has(url.href)))
      return { kind: "refused", issue: "SourceResolution" };
    const original = url.href === entrypoint;
    const content = contents?.[index];
    if (original && content !== undefined && content !== null && content !== request.source)
      return { kind: "refused", issue: "EntrypointContentMismatch" };
    resolved.push({ raw: source, resolved: url.href, entrypoint: original });
  }
  return { kind: "body", sources: resolved };
}
function sourceMap(value: unknown, request: Request, dependencies: string[] = []): Json {
  const raw =
    value === undefined || value === null
      ? null
      : typeof value === "string"
        ? value
        : JSON.stringify(value);
  if (raw === undefined) throw new Error("Provider map is not serializable");
  return { raw, association: mapAssociation(raw, request, dependencies) };
}
function reportedVersion(tool: unknown): Json {
  const value = property(tool, "info") ?? property(tool, "version");
  return value === undefined ? null : json(value);
}
function load(request: Request): { tool: unknown; identity: Json } | { packages: string[] } {
  const packages =
    request.lang === "scss" || request.lang === "sass" ? ["sass", "sass-embedded"] : [request.lang];
  const require = createRequire(request.file);
  for (const name of packages) {
    try {
      const loaded: unknown = require(name);
      const tool = property(loaded, "default") ?? loaded;
      return {
        tool,
        identity: {
          package: name,
          resolvedEntry: require.resolve(name),
          reportedVersion: reportedVersion(tool),
        },
      };
    } catch (error: unknown) {
      // Preserve the current project's fallback convention, including its
      // existing transitive MODULE_NOT_FOUND compatibility behavior.
      if (property(error, "code") !== "MODULE_NOT_FOUND") throw error;
    }
  }
  return { packages };
}
async function compile(tool: unknown, request: Request): Promise<Json> {
  const dir = dirname(request.file);
  if (request.lang === "scss" || request.lang === "sass") {
    const result = object(
      call(tool, "compileString", [
        request.source,
        {
          syntax: request.lang === "sass" ? "indented" : "scss",
          url: pathToFileURL(request.file),
          loadPaths: [dir],
          sourceMap: true,
          sourceMapIncludeSources: true,
        },
      ]),
    );
    if (!Array.isArray(result.loadedUrls)) throw new Error("Missing Sass loaded URLs");
    const dependencies = result.loadedUrls.map((value: unknown) => {
      if (!(value instanceof URL)) throw new Error("Invalid Sass loaded URL");
      return value.href;
    });
    return {
      css: string(result.css),
      sourceMap: sourceMap(result.sourceMap, request),
      reportedDependencies: dependencies,
    };
  }
  if (request.lang === "less") {
    const pending = call(tool, "render", [
      request.source,
      {
        filename: request.file,
        paths: [dir],
        sourceMap: {
          outputSourceFiles: true,
          sourceMapBasepath: dir.endsWith(sep) ? dir : dir + sep,
        },
      },
    ]);
    const result = object(
      await Promise.resolve(pending).catch((error: unknown) => {
        throw new ProviderFailure(error);
      }),
    );
    const dependencies = strings(result.imports);
    return {
      css: string(result.css),
      sourceMap: sourceMap(result.map, request, dependencies),
      reportedDependencies: dependencies,
    };
  }
  if (typeof tool !== "function") throw new Error("Stylus module is not callable");
  let renderer = invoke(tool, undefined, [request.source]);
  renderer = call(renderer, "set", ["filename", request.file]);
  renderer = call(renderer, "include", [dir]);
  // Stylus inline mode reads the filename from disk for sourcesContent. That
  // would be the whole SFC, whereas the actual compile input is its body.
  renderer = call(renderer, "set", ["sourcemap", { inline: false, comment: false, basePath: dir }]);
  const css = string(call(renderer, "render", []));
  return {
    css,
    sourceMap: sourceMap(property(renderer, "sourcemap"), request),
    reportedDependencies: null,
  };
}

async function main(): Promise<void> {
  const rawRequest = readFileSync(0);
  const decoded = new TextDecoder("utf-8", { fatal: true }).decode(rawRequest);
  const parsed: unknown = JSON.parse(decoded);
  const request = input(parsed);
  const response = process.env.VIZE_UPSTREAM_RESPONSE_PATH;
  if (response === undefined || !isAbsolute(response))
    throw new Error("Missing private response path");
  const selected = load(request);
  let outcome: Json;
  if ("packages" in selected) outcome = { kind: "unavailable", packages: selected.packages };
  else {
    try {
      outcome = {
        kind: "compiled",
        provider: selected.identity,
        output: await compile(selected.tool, request),
      };
    } catch (error: unknown) {
      if (!(error instanceof ProviderFailure)) throw error;
      outcome = { kind: "failed", provider: selected.identity, error: diagnostic(error.original) };
    }
  }
  // Upstream plugins/debug functions own stdout too. Never mix their logs with
  // the wire response; Rust retains all three bounded byte streams separately.
  writeFileSync(
    response,
    JSON.stringify({ schema: "vize-original-upstream-style-v1", request, outcome }),
  );
}
// Node 24.14 identifies both file/eval entries and excludes imports from either.
// The Rust --eval entry stays active; importing these helpers never reads stdin.
if (import.meta.main) await main();
