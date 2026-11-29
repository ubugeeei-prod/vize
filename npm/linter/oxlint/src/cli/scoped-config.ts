import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { prepareWorkaroundSource } from "../workaround.ts";
import { isStandaloneHtmlFile, isTsrxFile } from "../file-kinds.ts";
import { registerLocationVariants, registerPathReplacementVariants } from "./workaround-files.ts";
import type { BridgeLocations } from "./locations.js";
import { createOwnedScratch, userTemporaryRoot } from "./owned-scratch.ts";

type Config = Record<string, unknown>;

export interface ScopedConfig {
  file: string;
  bytes: string;
  value: Config;
  module?: boolean;
  discovered?: boolean;
}

const CONFIG_NAMES = [".oxlintrc.json", ".oxlintrc.jsonc", "oxlint.config.ts", "oxlint.config.mts"];

export function readScopedConfig(cwd: string, args: readonly string[]): ScopedConfig | undefined {
  let file: string | undefined;
  for (let index = 0; index < args.length && args[index] !== "--"; index += 1) {
    if (args[index] === "-c" || args[index] === "--config") file = args[++index];
    else if (args[index].startsWith("--config=")) file = args[index].slice(9);
  }
  const discovered = file == null;
  if (discovered) {
    const found = CONFIG_NAMES.filter((name) => fs.existsSync(path.join(cwd, name)));
    // Let Oxlint own conflicting root configurations and JSONC parse errors.
    if (found.length !== 1) return undefined;
    file = found[0];
  }
  if (file == null) return undefined;
  const module = /\.(?:m?ts)$/u.test(file);
  if (!module && !file.endsWith(".json")) return undefined;
  file = path.resolve(cwd, file);
  const bytes = fs.readFileSync(file, "utf8");
  if (!fs.lstatSync(file).isFile() || fs.lstatSync(file).isSymbolicLink())
    throw new Error(`Scoped Vue transport requires a regular config: ${file}`);
  if (module) return { file, bytes, value: {}, module: true, discovered };
  let value: unknown;
  try {
    value = JSON.parse(bytes);
  } catch {
    return undefined; // Let the actual engine retain its original parse error.
  }
  if (!isRecord(value)) return undefined;
  return { file, bytes, value, discovered };
}

/** Match Oxlint's native Node import and JSON serialization of TS config objects. */
export async function loadScopedConfig(config: ScopedConfig): Promise<ScopedConfig> {
  if (!config.module) return config;
  const loaded = (await import(pathToFileURL(config.file).href)) as { default?: unknown };
  if (!isRecord(loaded.default))
    throw new Error("Scoped Vue transport requires a default config object.");
  const value: unknown = JSON.parse(JSON.stringify(loaded.default));
  if (!isRecord(value))
    throw new Error("Scoped Vue transport requires a serializable config object.");
  return { ...config, value };
}

export function validateNestedConfigs(config: ScopedConfig, files: readonly string[]): void {
  if (!config.discovered) return;
  const root = path.dirname(config.file);
  for (const file of files) {
    let directory = path.dirname(file);
    while (contains(root, directory) && directory !== root) {
      if (CONFIG_NAMES.some((name) => fs.existsSync(path.join(directory, name))))
        throw new Error(
          "Scoped Vue transport cannot preserve nested configuration files; use an explicit config.",
        );
      directory = path.dirname(directory);
    }
  }
}

export function validateScopedConfig(
  config: ScopedConfig,
  args: readonly string[],
  platform: NodeJS.Platform = process.platform,
): void {
  const value = config.value;
  const hasPortableWindowsRoot = platform === "win32" && path.win32.isAbsolute(config.file);
  if (path.parse(config.file).root !== "/" && !hasPortableWindowsRoot)
    throw new Error("Scoped Vue transport cannot preserve non-POSIX filesystem roots.");
  if (
    !config.module &&
    value.extends != null &&
    (!Array.isArray(value.extends) || value.extends.length !== 0)
  )
    throw new Error(
      "Scoped Vue transport cannot preserve inherited configs; use a complete JSON config.",
    );
  if (config.module && value.extends != null) {
    if (!Array.isArray(value.extends) || value.extends.some((parent) => !isRecord(parent)))
      throw new Error("Scoped Vue transport requires config objects in TypeScript extends.");
    for (const parent of value.extends)
      validateScopedConfig({ ...config, value: parent as Config }, args, platform);
  }
  if (args.includes("--cwd") || args.some((arg) => arg.startsWith("--cwd=")))
    throw new Error("Scoped Vue transport requires the process cwd; remove --cwd.");
  if (
    args.some((arg) => ["--type-aware", "--type-check", "--type-check-only"].includes(arg)) ||
    (isRecord(value.options) && (value.options.typeAware || value.options.typeCheck))
  )
    throw new Error("Scoped Vue transport cannot preserve Oxlint's type-aware project graph.");
  if (
    args.some(
      (arg) =>
        ["--import-plugin", "--tsconfig"].includes(arg) ||
        arg.startsWith("--import-plugin=") ||
        arg.startsWith("--tsconfig="),
    ) ||
    (Array.isArray(value.plugins) && value.plugins.includes("import")) ||
    (Array.isArray(value.overrides) &&
      value.overrides.some(
        (row) => isRecord(row) && Array.isArray(row.plugins) && row.plugins.includes("import"),
      ))
  )
    throw new Error("Scoped Vue transport cannot preserve Oxlint's import/project resolution.");
}

export function validateSelectionPaths(
  cwd: string,
  candidates: Iterable<string>,
  platform: NodeJS.Platform = process.platform,
): void {
  // Stock --debug files emits unescaped lines and converts every backslash to
  // '/'. On Windows, backslashes are separators rather than legal filename
  // bytes, so only CR/LF remain ambiguous after the engine normalizes them.
  // Refuse ambiguous names across all candidates, including non-Vue files.
  const ambiguous = platform === "win32" ? /[\r\n]/u : /[\r\n\\]/u;
  if (ambiguous.test(cwd) || [...candidates].some((file) => ambiguous.test(file)))
    throw new Error(
      "Scoped Vue transport cannot preserve filenames containing CR, LF or backslash.",
    );
  if (fs.existsSync(path.join(cwd, "oxlint-suppressions.json")))
    throw new Error("Scoped Vue transport cannot preserve path-sensitive suppression state.");
}

export function createScopedMirror(cwd: string, config: ScopedConfig, files: readonly string[]) {
  const root = createOwnedScratch(userTemporaryRoot("vize-oxlint"), "oxlint-vize-");
  const configDir = path.dirname(config.file);
  const sibling = path.join(configDir, `${path.basename(root)}.${config.module ? "mts" : "json"}`);
  let ownsSibling = false;
  const cleanup = () => {
    try {
      if (ownsSibling) fs.unlinkSync(sibling);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  };
  try {
    if (contains(configDir, root) || contains(cwd, root))
      throw new Error(
        "Scoped Vue transport requires a temporary directory outside the lint/config roots.",
      );
    const originalsToCopies = new Map<string, string>();
    const pathReplacements = new Map<string, string>();
    const locations = new Map<string, BridgeLocations>();
    for (const file of files) {
      if (isStandaloneHtmlFile(file))
        throw new Error(
          "Scoped Vue transport requires .vue targets; HTML filtering is not equivalent.",
        );
      const relative = path.relative(configDir, file);
      const projected = contains(configDir, file)
        ? path.join(root, "inside", relative)
        : path.join(root, "outside", file.slice(path.parse(file).root.length));
      // A regular original file cannot also contain an original descendant.
      const copy = isTsrxFile(file) ? path.join(projected, "carrier.vue") : projected;
      if (path.parse(file).root !== path.parse(configDir).root)
        throw new Error("Scoped Vue transport cannot preserve files on another filesystem root.");
      const source = fs.readFileSync(file, "utf8");
      fs.mkdirSync(path.dirname(copy), { recursive: true });
      const bridge = prepareWorkaroundSource(source, file);
      fs.writeFileSync(copy, bridge.source, { flag: "wx" });
      originalsToCopies.set(file, copy);
      registerPathReplacementVariants(pathReplacements, cwd, copy, file);
      registerLocationVariants(locations, cwd, copy, bridge.locations);
    }
    const copyPatterns = [...originalsToCopies.values()].map(literalGlob);
    const outside = [...originalsToCopies].filter(([file]) => !contains(configDir, file));
    const insidePrefix = toCliPath(path.join(root, "inside"));
    const outsidePrefix = toCliPath(path.join(root, "outside"));
    const configRoot = path.parse(configDir).root;
    const mapPatterns = (value: unknown): string[] => {
      if (!Array.isArray(value) || value.some((item) => typeof item !== "string"))
        throw new Error("Scoped Vue transport requires string-array override patterns.");
      return value.flatMap((pattern: string) => {
        if (pattern.startsWith("!"))
          throw new Error("Scoped Vue transport cannot preserve negated override patterns.");
        const absolute = projectAbsoluteOverridePattern(outsidePrefix, pattern, configRoot);
        if (absolute != null) return absolute;
        const mapped = [`${literalGlob(insidePrefix)}/${pattern}`];
        if (outside.length === 0) return mapped;
        if (pattern === "**/*.vue")
          return [...mapped, ...outside.map(([, copy]) => literalGlob(copy))];
        // A literal initial component cannot match the leading slash of the
        // original absolute outside path. Wildcard-led paths need a provider
        // capable of retaining that exact absolute comparison domain.
        const first = pattern.split("/")[0];
        if (first && !/[*?[\]{}\\]/u.test(first)) return mapped;
        throw new Error(
          `Scoped Vue transport cannot preserve outside-root override pattern: ${pattern}`,
        );
      });
    };
    const project = (value: Config): Config => {
      const overrides = value.overrides;
      if (overrides != null && !Array.isArray(overrides))
        throw new Error("Scoped Vue transport requires an override array.");
      const borrowed: Config = {
        ...value,
        ...(config.module && Array.isArray(value.extends)
          ? { extends: value.extends.map((parent) => project(parent as Config)) }
          : {}),
        overrides: (overrides ?? []).flatMap((row: unknown) => {
          if (!isRecord(row)) throw new Error("Scoped Vue transport requires object overrides.");
          const files = mapPatterns(row.files);
          const excludes = row.excludeFiles == null ? [] : mapPatterns(row.excludeFiles);
          return [
            { ...row, excludeFiles: [...strings(row.excludeFiles), ...copyPatterns] },
            {
              ...row,
              files,
              ...(excludes.length ? { excludeFiles: excludes } : { excludeFiles: [] }),
            },
          ];
        }),
      };
      return borrowed;
    };
    const borrowed = project(config.value);
    // TSRX selection uses the original-path native matcher, whose finite
    // envelope refuses overrides. Its host carrier must always keep syntax
    // failures on an error rule, independently of selected warning rules.
    if (files.some(isTsrxFile)) {
      borrowed.rules = {
        ...(isRecord(borrowed.rules) ? borrowed.rules : {}),
        "vize/parser/tsrx": "error",
      };
    }
    // The borrowed config is a sibling: plugin/extends resolution keeps its
    // original directory. Global ignores remain unchanged and apply to original
    // paths; copies live outside this root and were selected by the real engine.
    const descriptor = fs.openSync(sibling, "wx");
    ownsSibling = true;
    try {
      fs.writeFileSync(
        descriptor,
        `${config.module ? "export default " : ""}${JSON.stringify(borrowed, null, 2)}${config.module ? ";" : ""}\n`,
      );
    } finally {
      fs.closeSync(descriptor);
    }
    if (fs.readFileSync(config.file, "utf8") !== config.bytes)
      throw new Error("Oxlint config changed while preparing its scoped Vue transport.");
    return { root, sibling, originalsToCopies, pathReplacements, locations, cleanup };
  } catch (error) {
    cleanup();
    throw error;
  }
}

function isRecord(value: unknown): value is Config {
  return typeof value === "object" && value != null && !Array.isArray(value);
}

function strings(value: unknown): string[] {
  if (value == null) return [];
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string"))
    throw new Error("Scoped Vue transport requires string-array override patterns.");
  return value;
}

function contains(directory: string, file: string): boolean {
  const relative = path.relative(directory, file);
  return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

export function toCliPath(file: string): string {
  return file.split(path.sep).join("/");
}

export function literalGlob(file: string): string {
  return toCliPath(file).replaceAll(/[\\*?[\]{}]/gu, String.raw`\$&`);
}

export function projectAbsoluteOverridePattern(
  outsidePrefix: string,
  pattern: string,
  configRoot: string,
  platform: NodeJS.Platform = process.platform,
): string[] | undefined {
  const pathApi = platform === "win32" ? path.win32 : path.posix;
  if (!pathApi.isAbsolute(pattern)) return undefined;
  const toPlatformCliPath = (value: string) =>
    platform === "win32" ? value.replaceAll("\\", "/") : value;
  const patternRoot = pathApi.parse(pattern).root;
  if (toPlatformCliPath(patternRoot) !== toPlatformCliPath(configRoot)) return [];
  const relative = toPlatformCliPath(pattern.slice(patternRoot.length)).replace(/^\/+/, "");
  return [`${literalGlob(toPlatformCliPath(outsidePrefix))}/${relative}`];
}
