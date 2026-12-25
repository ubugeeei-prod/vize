// Scanner for docs/next/plan/consumer-migration-surfaces.md.
//
// It deliberately counts lexical crate/surface mentions, not semantic Rust
// resolution. Rust comments and string literals are stripped before matching;
// Cargo comments are stripped while dependency keys remain visible.

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

import type * as Scan from "./consumer-migration-types.ts";
import { repoRoot } from "./paths.ts";
import { stripRust } from "./rust-source.ts";
import { rustPackageDirectory } from "../../../repository-layout.ts";

function stageSurface(
  id: string,
  label: string,
  preferredName: string,
  compatNames: string[] = [],
): Scan.Surface {
  return {
    id,
    label,
    group: "stage",
    names: [preferredName, ...compatNames],
    preferredNames: [preferredName],
    compatNames,
  };
}

export const SURFACES: Scan.Surface[] = [
  stageSurface("l0", "L0", "vize_shared_lib"),
  {
    id: "carton",
    label: "Carton host/compatibility",
    group: "old",
    names: ["vize_carton"],
  },
  stageSurface("l1", "L1", "vize_ir_l1", ["vize_sinopia"]),
  stageSurface("l2", "L2", "vize_ir_l2", ["vize_disegno"]),
  stageSurface("l1_to_l2", "L1->L2", "vize_ir_l1_to_l2", ["vize_ricalco"]),
  stageSurface("l2_to_l3", "L2->L3", "vize_ir_l2_to_l3"),
  stageSurface("l3", "L3", "vize_ir_l3", ["vize_impeto"]),
  stageSurface("l4", "L4", "vize_compiler_emitter", ["vize_stesura"]),
  {
    id: "old_ast",
    label: "old AST/parser",
    group: "old",
    names: ["vize_ast", "vize_parser"],
  },
  {
    id: "croquis",
    label: "Croquis analysis",
    group: "old",
    names: ["vize_semantic", "vize_semantic_project"],
  },
  {
    id: "raw_oxc",
    label: "raw OXC",
    group: "raw",
    names: [
      "oxc_allocator",
      "oxc_ast",
      "oxc_ast_visit",
      "oxc_codegen",
      "oxc_formatter",
      "oxc_formatter_core",
      "oxc_parser",
      "oxc_semantic",
      "oxc_syntax",
    ],
  },
];

export const CONSUMERS: Scan.Consumer[] = [
  {
    id: "compiler",
    label: "Compiler",
    scope: "build command plus atelier compiler crates",
    entries: [
      { path: "cli/vize/src/commands/build.rs" },
      { path: "cli/vize/src/commands/build" },
      { crate: "vize_atelier_core" },
      { crate: "vize_compiler_vdom" },
      { crate: "vize_compiler_sfc" },
      { crate: "vize_compiler_ssr" },
      { crate: "vize_compiler_vapor" },
      { crate: "vize_compiler_jsx" },
    ],
  },
  {
    id: "linter",
    label: "Linter",
    scope: "lint command plus Patina rule engine",
    entries: [
      { path: "cli/vize/src/commands/lint.rs" },
      { path: "cli/vize/src/commands/lint" },
      { crate: "vize_linter" },
    ],
  },
  {
    id: "typechecker",
    label: "Typechecker",
    scope: "check command plus Canon, excluding dedicated content-mapper files",
    entries: [
      { path: "cli/vize/src/commands/check.rs" },
      { path: "cli/vize/src/commands/check" },
      { crate: "vize_typechecker", exclude: (relPath) => isContentMapperPath(relPath) },
    ],
  },
  {
    id: "typechecker-content-mapper",
    label: "Typechecker content-mapper",
    scope: "content-mapper command plus Canon content-mapper protocol files",
    entries: [
      { path: "cli/vize/src/commands/content_mapper.rs" },
      { path: "cli/vize/src/commands/content_mapper" },
      {
        path: "typechecker/typechecker/src/batch/virtual_project",
        include: (relPath) => isContentMapperPath(relPath),
      },
    ],
  },
  {
    id: "formatter",
    label: "Formatter",
    scope: "fmt command, Glyph formatter crate, and LSP format handler",
    entries: [
      { path: "cli/vize/src/commands/fmt.rs" },
      { path: "cli/vize/src/commands/fmt" },
      { crate: "vize_formatter" },
      { path: "language_tools/server/src/server/format.rs" },
    ],
  },
  {
    id: "lsp",
    label: "LSP",
    scope: "lsp/ide commands plus Maestro editor/server crate",
    entries: [
      { path: "cli/vize/src/commands/lsp.rs" },
      { path: "cli/vize/src/commands/ide.rs" },
      { path: "cli/vize/src/commands/ide" },
      { crate: "vize_language_server" },
    ],
  },
];

const SURFACE_BY_ID = new Map(SURFACES.map((surface) => [surface.id, surface]));

function isContentMapperPath(relPath: string): boolean {
  return relPath.includes("typechecker/typechecker/src/batch/virtual_project/content_mapper");
}

function surfaceRegex(surface: Scan.Surface): RegExp {
  const alternatives = surface.names
    .slice()
    .sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`\\b(?:${alternatives.join("|")})\\b`, "g");
}

const SURFACE_REGEXES = SURFACES.map((surface) => [surface, surfaceRegex(surface)] as const);

export function surfaceNameKind(surface: Scan.Surface, name: string): Scan.NameKind {
  if (surface.preferredNames?.includes(name)) return "preferred";
  if (surface.compatNames?.includes(name)) return "compat";
  if (surface.group === "raw") return "raw";
  return "legacy";
}

function stripTomlComments(text: string): string {
  return text
    .split("\n")
    .map((line) => {
      let quoted = false;
      for (let i = 0; i < line.length; i++) {
        if (line[i] === '"' && line[i - 1] !== "\\") quoted = !quoted;
        if (line[i] === "#" && !quoted) return line.slice(0, i);
      }
      return line;
    })
    .join("\n");
}

function lineOfIndex(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i++) if (text[i] === "\n") line++;
  return line;
}

function walkFiles(root: string): string[] {
  const files: string[] = [];
  if (!existsSync(root)) return files;
  const stat = statSync(root);
  if (stat.isFile()) return [root];
  const visit = (dir: string): void => {
    for (const dirent of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
    )) {
      const full = path.join(dir, dirent.name);
      if (dirent.isDirectory()) visit(full);
      else if (dirent.isFile()) files.push(full);
    }
  };
  visit(root);
  return files;
}

export function packageDirectory(name: string): string {
  const directory = rustPackageDirectory(repoRoot, name);
  if (directory === undefined) throw new Error(`no Rust package is named ${name}`);
  return directory;
}

function crateFiles(name: string): string[] {
  const root = path.join(repoRoot, packageDirectory(name));
  return [
    path.join(root, "Cargo.toml"),
    ...walkFiles(path.join(root, "src")),
    ...walkFiles(path.join(root, "tests")),
    ...walkFiles(path.join(root, "benches")),
  ];
}

function isScannable(file: string): boolean {
  return file.endsWith(".rs") || file.endsWith("Cargo.toml");
}

function fileMode(relPath: string): Scan.SiteMode {
  if (relPath.endsWith("/Cargo.toml")) return "manifest";
  const base = path.basename(relPath);
  if (relPath.includes("/tests/") || relPath.includes("/benches/")) return "test";
  if (base === "tests.rs" || base.endsWith("_tests.rs")) return "test";
  return "source";
}

function siteMode(relPath: string, stripped: string, index: number): Scan.SiteMode {
  const mode = fileMode(relPath);
  if (mode !== "source") return mode;
  const cfgTest = stripped.indexOf("#[cfg(test)]");
  return cfgTest !== -1 && index >= cfgTest ? "test" : "source";
}

function filesForEntry(entry: Scan.ConsumerEntry): string[] {
  const files = entry.crate ? crateFiles(entry.crate) : walkFiles(path.join(repoRoot, entry.path!));
  return files
    .filter(isScannable)
    .map((file) => path.relative(repoRoot, file).split(path.sep).join("/"))
    .filter((relPath) => (entry.include ? entry.include(relPath) : true))
    .filter((relPath) => (entry.exclude ? !entry.exclude(relPath) : true));
}

function collectFiles(consumer: Scan.Consumer): string[] {
  const files = new Set<string>();
  for (const entry of consumer.entries) {
    for (const file of filesForEntry(entry)) files.add(file);
  }
  return [...files].sort((a, b) => a.localeCompare(b));
}

function scanFile(relPath: string): Scan.SurfaceSite[] {
  const file = path.join(repoRoot, relPath);
  const text = readFileSync(file, "utf8");
  const stripped = relPath.endsWith("Cargo.toml") ? stripTomlComments(text) : stripRust(text);
  const sites: Scan.SurfaceSite[] = [];
  for (const [surface, regex] of SURFACE_REGEXES) {
    regex.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(stripped)) !== null) {
      const matchedName = match[0];
      sites.push({
        relPath,
        line: lineOfIndex(stripped, match.index),
        mode: siteMode(relPath, stripped, match.index),
        surfaceId: surface.id,
        group: surface.group,
        matchedName,
        nameKind: surfaceNameKind(surface, matchedName),
      });
    }
  }
  return sites;
}

function emptySurfaceCounts(): Record<string, number> {
  return Object.fromEntries(SURFACES.map((surface) => [surface.id, 0]));
}

function emptyNameKindCounts(): Record<Scan.NameKind, number> {
  return { preferred: 0, compat: 0, legacy: 0, raw: 0 };
}

function emptySurfaceNameCounts(): Record<string, Record<string, number>> {
  return Object.fromEntries(SURFACES.map((surface) => [surface.id, {}]));
}

function summarizeConsumer(consumer: Scan.Consumer): Scan.ConsumerSummary {
  const files = collectFiles(consumer);
  const sites = files.flatMap(scanFile);
  const groupCounts = { stage: 0, old: 0, raw: 0 };
  const modeCounts = { source: 0, manifest: 0, test: 0 };
  const surfaceCounts = emptySurfaceCounts();
  const nameKindCounts = emptyNameKindCounts();
  const fileRows = new Map<string, Scan.FileRow>();

  for (const site of sites) {
    groupCounts[site.group] += 1;
    modeCounts[site.mode] += 1;
    surfaceCounts[site.surfaceId] += 1;
    nameKindCounts[site.nameKind] += 1;
    const key = `${site.relPath}\0${site.mode}`;
    const row: Scan.FileRow = fileRows.get(key) ?? {
      relPath: site.relPath,
      mode: site.mode,
      firstLine: site.line,
      total: 0,
      surfaceCounts: emptySurfaceCounts(),
      nameKindCounts: emptyNameKindCounts(),
      surfaceNameCounts: emptySurfaceNameCounts(),
    };
    row.firstLine = Math.min(row.firstLine, site.line);
    row.total += 1;
    row.surfaceCounts[site.surfaceId] += 1;
    row.nameKindCounts[site.nameKind] += 1;
    row.surfaceNameCounts[site.surfaceId][site.matchedName] =
      (row.surfaceNameCounts[site.surfaceId][site.matchedName] ?? 0) + 1;
    fileRows.set(key, row);
  }

  return {
    ...consumer,
    fileCount: files.length,
    surfaceFileCount: new Set(sites.map((site) => site.relPath)).size,
    sites,
    groupCounts,
    modeCounts,
    surfaceCounts,
    nameKindCounts,
    fileRows: [...fileRows.values()].sort((a, b) =>
      a.relPath === b.relPath ? a.mode.localeCompare(b.mode) : a.relPath.localeCompare(b.relPath),
    ),
  };
}

export function surfaceLabel(id: string): string {
  return SURFACE_BY_ID.get(id)?.label ?? id;
}

export function scanConsumerMigrationSurfaces(): Scan.ConsumerScan {
  return {
    surfaces: SURFACES,
    consumers: CONSUMERS.map(summarizeConsumer),
  };
}
