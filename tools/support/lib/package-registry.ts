import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { sourceImports } from "./source-imports.ts";

interface SourcePackage {
  name: string;
  version: string;
  description: string;
  exports: Record<string, string>;
  peerDependencies?: Record<string, string>;
  dependencies?: Record<string, string>;
  vize: { lib: { kind: "ui" | "composable"; defaultTargetDirectory: string } };
}

/** A source archive's manifest and exact file contents. No application runtime is included. */
export interface PackageRegistry {
  readonly manifest: {
    readonly schemaVersion: 1;
    readonly registryKind: "vize-lib";
    readonly package: { readonly name: string; readonly version: string };
    readonly kind: "ui" | "composable";
    readonly filesDirectory: "files";
    readonly defaultTargetDirectory: string;
    readonly items: readonly RegistryItem[];
  };
  readonly files: ReadonlyMap<string, Buffer>;
}

interface RegistryItem {
  name: string;
  kind: "ui" | "composable";
  title: string;
  description: string;
  aliases: string[];
  packageSubpath: string;
  entry: string;
  files: { path: string; role: "entry" | "module" | "component"; sha256: string; size: number }[];
  registryDependencies: string[];
  dependencies: { name: string; range: string; kind: "peer" | "runtime" }[];
  contentHash: string;
  examples: { path: string; title: string; description: string; sha256: string; size: number }[];
}

const hash = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
const packageName = (specifier: string) =>
  specifier
    .split("/")
    .slice(0, specifier.startsWith("@") ? 2 : 1)
    .join("/");

function packageManifest(root: string): SourcePackage {
  const value: unknown = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
  if (!value || typeof value !== "object") throw new Error("package.json must be an object");
  const manifest = value as SourcePackage;
  if (
    !/^@vizejs\/lib-[a-z0-9][a-z0-9-]*$/.test(manifest.name) ||
    typeof manifest.version !== "string" ||
    !manifest.version ||
    typeof manifest.description !== "string" ||
    !manifest.description ||
    !manifest.exports ||
    typeof manifest.exports !== "object" ||
    !["ui", "composable"].includes(manifest.vize?.lib?.kind)
  ) {
    throw new Error(`${root}: invalid source package identity, exports, or vize.lib settings`);
  }
  relativePath(manifest.vize.lib.defaultTargetDirectory);
  for (const dependencies of [manifest.dependencies, manifest.peerDependencies]) {
    if (
      dependencies &&
      (typeof dependencies !== "object" ||
        Object.values(dependencies).some((range) => typeof range !== "string" || !range))
    ) {
      throw new Error(`${root}: dependency ranges must be nonempty strings`);
    }
  }
  return manifest;
}

function relativePath(file: string): string {
  if (
    typeof file !== "string" ||
    !file ||
    file.includes("\\") ||
    file.includes("\0") ||
    file.split("/").some((part) => !part || part === "." || part === "..") ||
    path.posix.isAbsolute(file) ||
    /^[a-z]:/i.test(file)
  ) {
    throw new Error(`Expected a relative source path, received ${JSON.stringify(file)}`);
  }
  return file;
}

function sourceFile(root: string, file: string): Buffer {
  relativePath(file);
  let current = root;
  for (const part of file.split("/")) {
    current = path.join(current, part);
    if (lstatSync(current).isSymbolicLink())
      throw new Error(`${file}: source symlinks are unsupported`);
  }
  if (!lstatSync(current).isFile()) throw new Error(`${file}: expected a source file`);
  return readFileSync(current);
}

function description(file: string, bytes: Buffer): string {
  const source = bytes.toString("utf8");
  const comment = file.endsWith(".vue")
    ? /^\s*<!--([\s\S]*?)-->/.exec(source)?.[1]
    : /^\s*\/\*\*([\s\S]*?)\*\//.exec(source)?.[1];
  const summary = comment
    ?.replace(/^\s*\* ?/gm, "")
    .trim()
    .split(/\n\s*\n/)[0]
    ?.replace(/\s+/g, " ");
  if (!summary) throw new Error(`${file}: add a leading source summary for the registry`);
  return summary;
}

/** Derive source units and dependency closures from a package's explicit export entries. */
export function buildPackageRegistry(packageRoot: string): PackageRegistry {
  const root = realpathSync(packageRoot);
  const manifest = packageManifest(root);
  const sourceRoot = path.join(root, "src");
  if (lstatSync(sourceRoot).isSymbolicLink())
    throw new Error(`${sourceRoot}: source symlinks are unsupported`);
  const entries = Object.entries(manifest.exports)
    .map(([subpath, target]) => {
      if (
        !/^\.\/[a-z0-9][a-z0-9-]*$/.test(subpath) ||
        typeof target !== "string" ||
        !target.startsWith("./src/")
      ) {
        throw new Error(
          `${manifest.name}: exports must map named entries directly to ./src/ files`,
        );
      }
      return { name: subpath.slice(2), subpath, file: relativePath(target.slice(6)) };
    })
    .sort((left, right) => left.name.localeCompare(right.name, "en"));
  if (!entries.length) throw new Error(`${manifest.name}: no source entries`);
  if (new Set(entries.map((entry) => entry.file)).size !== entries.length)
    throw new Error("Source export aliases must not duplicate entries");
  const entryForFile = new Map(entries.map((entry) => [entry.file, entry.name]));
  const owners = new Map<string, string>();
  const files = new Map<string, Buffer>();
  const direct = new Map<string, Set<string>>();
  const items: RegistryItem[] = [];
  for (const entry of entries) {
    const ownFiles = new Set<string>();
    const references = new Set<string>();
    const external = new Set<string>();
    const visit = (file: string): void => {
      const owner = entryForFile.get(file);
      if (owner && owner !== entry.name) {
        references.add(owner);
        return;
      }
      if (ownFiles.has(file)) return;
      const previous = owners.get(file);
      if (previous && previous !== entry.name)
        throw new Error(`${file}: shared source needs its own explicit export entry`);
      owners.set(file, entry.name);
      ownFiles.add(file);
      const bytes = sourceFile(sourceRoot, file);
      files.set(file, bytes);
      if (file.endsWith(".vue")) external.add("vue");
      for (const specifier of sourceImports(file, bytes.toString("utf8"))) {
        if (specifier.startsWith("./") || specifier.startsWith("../")) {
          visit(
            relativePath(
              path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier)),
            ),
          );
        } else {
          const dependency = packageName(specifier);
          if (dependency.startsWith("@vizejs/lib-"))
            throw new Error(
              `${file}: cross-package source references need installer rewriting before distribution`,
            );
          external.add(dependency);
        }
      }
    };
    visit(entry.file);
    const published = [...ownFiles].sort().map((file) => ({
      path: file,
      role:
        file === entry.file
          ? ("entry" as const)
          : file.endsWith(".vue")
            ? ("component" as const)
            : ("module" as const),
      sha256: hash(files.get(file)!),
      size: files.get(file)!.length,
    }));
    direct.set(entry.name, references);
    items.push({
      name: entry.name,
      kind: manifest.vize.lib.kind,
      title: entry.name
        .split("-")
        .map((part) => part[0]!.toUpperCase() + part.slice(1))
        .join(" "),
      description: description(entry.file, files.get(entry.file)!),
      aliases: [],
      packageSubpath: entry.subpath,
      entry: entry.file,
      files: published,
      registryDependencies: [],
      dependencies: [...external].sort().map((name) => {
        const peer = manifest.peerDependencies?.[name];
        const range = peer ?? manifest.dependencies?.[name];
        if (!range) throw new Error(`${entry.file}: undeclared dependency ${name}`);
        return { name, range, kind: peer ? "peer" : "runtime" };
      }),
      contentHash: hash(published.map((file) => `${file.path}\0${file.sha256}\n`).join("")),
      examples: [],
    });
  }
  for (const item of items) {
    const closure = new Set<string>();
    const active = new Set([item.name]);
    const walk = (name: string): void => {
      if (active.has(name))
        throw new Error(`${manifest.name}: cyclic source dependency at ${name}`);
      if (closure.has(name)) return;
      active.add(name);
      for (const dependency of direct.get(name) ?? []) walk(dependency);
      active.delete(name);
      closure.add(name);
    };
    for (const dependency of direct.get(item.name) ?? []) walk(dependency);
    item.registryDependencies = [...closure].sort();
    const example = item.entry.replace(/\.(?:ts|vue)$/, "-example.vue");
    if (existsSync(path.join(sourceRoot, example))) {
      const bytes = sourceFile(sourceRoot, example);
      const included = new Set(
        [item, ...items.filter((candidate) => closure.has(candidate.name))].flatMap((candidate) =>
          candidate.files.map((file) => file.path),
        ),
      );
      for (const specifier of sourceImports(example, bytes.toString("utf8"))) {
        if (specifier.startsWith("./") || specifier.startsWith("../")) {
          const file = path.posix.normalize(
            path.posix.join(path.posix.dirname(example), specifier),
          );
          if (!included.has(file))
            throw new Error(`${example}: example references source outside its unit: ${specifier}`);
        } else if (
          !item.dependencies.some((dependency) => dependency.name === packageName(specifier))
        ) {
          throw new Error(
            `${example}: example dependency is not declared by its unit: ${specifier}`,
          );
        }
      }
      files.set(example, bytes);
      item.examples = [
        {
          path: example,
          title: `${item.title} example`,
          description: description(example, bytes),
          sha256: hash(bytes),
          size: bytes.length,
        },
      ];
    }
  }
  return {
    manifest: {
      schemaVersion: 1,
      registryKind: "vize-lib",
      package: { name: manifest.name, version: manifest.version },
      kind: manifest.vize.lib.kind,
      filesDirectory: "files",
      defaultTargetDirectory: manifest.vize.lib.defaultTargetDirectory,
      items,
    },
    files,
  };
}
