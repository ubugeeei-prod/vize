import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";

import { sourceImports } from "./source-imports.ts";

type SourceKind = "ui" | "composable" | "module";

interface SourcePackage {
  name: string;
  version: string;
  description: string;
  exports: Record<string, string>;
  peerDependencies?: Record<string, string>;
  dependencies?: Record<string, string>;
  vize: { lib: { kind: SourceKind; defaultTargetDirectory: string; defaultItem?: string } };
}

/** A source archive's manifest and exact file contents. No application runtime is included. */
export interface PackageRegistry {
  readonly manifest: {
    readonly schemaVersion: 1 | 2;
    readonly registryKind: "vize-lib";
    readonly package: { readonly name: string; readonly version: string };
    readonly kind: SourceKind;
    readonly filesDirectory: "files";
    readonly defaultTargetDirectory: string;
    readonly defaultItem?: string;
    readonly items: readonly RegistryItem[];
  };
  readonly files: ReadonlyMap<string, Buffer>;
}

interface RegistryItem {
  name: string;
  kind: SourceKind;
  title: string;
  description: string;
  aliases: string[];
  packageSubpath: string;
  entry: string;
  files: { path: string; role: "entry" | "module" | "component"; sha256: string; size: number }[];
  registryDependencies: string[];
  exampleDependencies?: string[];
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
    ["@vizejs/lib-ui", "@vizejs/lib-composable"].includes(manifest.name) ||
    typeof manifest.version !== "string" ||
    !manifest.version ||
    typeof manifest.description !== "string" ||
    !manifest.description ||
    !manifest.exports ||
    typeof manifest.exports !== "object" ||
    !["ui", "composable", "module"].includes(manifest.vize?.lib?.kind)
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

interface SourceEntry {
  readonly name: string;
  readonly subpath: string;
  readonly file: string;
}

interface PackageSources {
  readonly sourceRoot: string;
  readonly manifest: SourcePackage;
  readonly entryForFile: ReadonlyMap<string, string>;
  readonly owners: Map<string, string>;
  readonly files: Map<string, Buffer>;
}

function packageEntries(manifest: SourcePackage): SourceEntry[] {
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
      if (/\.c[jt]s$/.test(target))
        throw new Error(`${target}: CommonJS source distribution is not supported`);
      return { name: subpath.slice(2), subpath, file: relativePath(target.slice(6)) };
    })
    .sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
  if (!entries.length) throw new Error(`${manifest.name}: no source entries`);
  if (new Set(entries.map((entry) => entry.file)).size !== entries.length) {
    throw new Error("Source export aliases must not duplicate entries");
  }
  return entries;
}

function collectUnit(context: PackageSources, entry: SourceEntry) {
  const ownFiles = new Set<string>();
  const references = new Set<string>();
  const external = new Set<string>();
  const visit = (file: string): void => {
    const owner = context.entryForFile.get(file);
    if (owner && owner !== entry.name) {
      references.add(owner);
      return;
    }
    if (ownFiles.has(file)) return;
    const previous = context.owners.get(file);
    if (previous && previous !== entry.name)
      throw new Error(`${file}: shared source needs its own explicit export entry`);
    if (/\.(?:test|types|play)\.[cm]?[jt]s$|(?:-example|\.art)\.vue$/.test(file))
      throw new Error(`${file}: runtime sources cannot import tests, plays, or examples`);
    context.owners.set(file, entry.name);
    ownFiles.add(file);
    const bytes = sourceFile(context.sourceRoot, file);
    context.files.set(file, bytes);
    if (file.endsWith(".vue")) external.add("vue");
    for (const specifier of sourceImports(file, bytes.toString("utf8"))) {
      if (specifier.startsWith("./") || specifier.startsWith("../")) {
        visit(
          relativePath(path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier))),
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
  return { ownFiles: [...ownFiles].sort(), references, external: [...external].sort() };
}

function unitItem(
  context: PackageSources,
  entry: SourceEntry,
  unit: ReturnType<typeof collectUnit>,
): RegistryItem {
  const files = unit.ownFiles.map((file) => ({
    path: file,
    role:
      file === entry.file
        ? ("entry" as const)
        : file.endsWith(".vue")
          ? ("component" as const)
          : ("module" as const),
    sha256: hash(context.files.get(file)!),
    size: context.files.get(file)!.length,
  }));
  return {
    name: entry.name,
    kind: context.manifest.vize.lib.kind,
    title: entry.name
      .split("-")
      .map((part) => part[0]!.toUpperCase() + part.slice(1))
      .join(" "),
    description: description(entry.file, context.files.get(entry.file)!),
    aliases: [],
    packageSubpath: entry.subpath,
    entry: entry.file,
    files,
    registryDependencies: [],
    dependencies: unit.external.map((name) => {
      const peer = context.manifest.peerDependencies?.[name];
      const range = peer ?? context.manifest.dependencies?.[name];
      if (!range) throw new Error(`${entry.file}: undeclared dependency ${name}`);
      return { name, range, kind: peer ? "peer" : "runtime" };
    }),
    contentHash: hash(files.map((file) => `${file.path}\0${file.sha256}\n`).join("")),
    examples: [],
  };
}

function dependencyClosure(
  name: string,
  direct: ReadonlyMap<string, ReadonlySet<string>>,
): string[] {
  const closure = new Set<string>();
  const active = new Set([name]);
  const visit = (dependency: string): void => {
    if (active.has(dependency)) throw new Error(`Cyclic source dependency at ${dependency}`);
    if (closure.has(dependency)) return;
    active.add(dependency);
    for (const nested of direct.get(dependency) ?? []) visit(nested);
    active.delete(dependency);
    closure.add(dependency);
  };
  for (const dependency of direct.get(name) ?? []) visit(dependency);
  return [...closure].sort();
}

function unitExample(
  context: PackageSources,
  item: RegistryItem,
  items: readonly RegistryItem[],
): RegistryItem["examples"] {
  const stem = item.entry.replace(/\.(?:ts|vue)$/, "");
  const example = `${stem}-example.vue`;
  if (!existsSync(path.join(context.sourceRoot, example))) return [];
  const examples = [example, `${stem}.art.vue`, `${stem}.play.ts`].filter((file) =>
    existsSync(path.join(context.sourceRoot, file)),
  );
  const dependencies = items.filter((candidate) =>
    item.registryDependencies.includes(candidate.name),
  );
  const included = new Set([
    ...examples,
    ...[item, ...dependencies].flatMap((candidate) => candidate.files.map((file) => file.path)),
  ]);
  const external = new Set(
    [item, ...dependencies].flatMap((candidate) =>
      candidate.dependencies.map((dependency) => dependency.name),
    ),
  );
  const optional = new Set<string>();
  const includeExampleDependency = (name: string): void => {
    const candidate = items.find((entry) => entry.name === name)!;
    for (const dependency of [
      candidate,
      ...items.filter((entry) => candidate.registryDependencies.includes(entry.name)),
    ]) {
      if (dependency.name !== item.name && !item.registryDependencies.includes(dependency.name))
        optional.add(dependency.name);
      for (const file of dependency.files) included.add(file.path);
      for (const peer of dependency.dependencies) external.add(peer.name);
    }
  };
  const result = examples.map((file) => {
    const bytes = sourceFile(context.sourceRoot, file);
    for (const specifier of sourceImports(file, bytes.toString("utf8"))) {
      if (specifier.startsWith("./") || specifier.startsWith("../")) {
        const dependency = path.posix.normalize(
          path.posix.join(path.posix.dirname(file), specifier),
        );
        if (!included.has(dependency)) {
          const name = context.entryForFile.get(dependency);
          if (name) includeExampleDependency(name);
        }
        if (!included.has(dependency))
          throw new Error(`${file}: example references source outside its unit: ${specifier}`);
      } else if (!external.has(packageName(specifier))) {
        throw new Error(`${file}: example dependency is not declared by its unit: ${specifier}`);
      }
    }
    context.files.set(file, bytes);
    return {
      path: file,
      title: `${item.title} example`,
      description: description(file, bytes),
      sha256: hash(bytes),
      size: bytes.length,
    };
  });
  if (optional.size) item.exampleDependencies = [...optional].sort();
  return result;
}

/** Derive source units and dependency closures from a package's explicit export entries. */
export function buildPackageRegistry(packageRoot: string): PackageRegistry {
  const root = realpathSync(packageRoot);
  const manifest = packageManifest(root);
  const sourceRoot = path.join(root, "src");
  if (lstatSync(sourceRoot).isSymbolicLink())
    throw new Error(`${sourceRoot}: source symlinks are unsupported`);
  const entries = packageEntries(manifest);
  const defaultItem = manifest.vize.lib.defaultItem;
  if (defaultItem !== undefined && !entries.some((entry) => entry.name === defaultItem)) {
    throw new Error(`${root}: vize.lib.defaultItem must name a published source entry`);
  }
  const context: PackageSources = {
    sourceRoot,
    manifest,
    entryForFile: new Map(entries.map((entry) => [entry.file, entry.name])),
    owners: new Map(),
    files: new Map(),
  };
  const direct = new Map<string, ReadonlySet<string>>();
  const items = entries.map((entry) => {
    const unit = collectUnit(context, entry);
    direct.set(entry.name, unit.references);
    return unitItem(context, entry, unit);
  });
  for (const item of items) item.registryDependencies = dependencyClosure(item.name, direct);
  for (const item of items) item.examples = unitExample(context, item, items);
  return {
    manifest: {
      schemaVersion:
        manifest.vize.lib.kind === "module" ||
        defaultItem !== undefined ||
        items.some((item) => item.exampleDependencies?.length)
          ? 2
          : 1,
      registryKind: "vize-lib",
      package: { name: manifest.name, version: manifest.version },
      kind: manifest.vize.lib.kind,
      filesDirectory: "files",
      defaultTargetDirectory: manifest.vize.lib.defaultTargetDirectory,
      ...(defaultItem === undefined ? {} : { defaultItem }),
      items,
    },
    files: context.files,
  };
}
