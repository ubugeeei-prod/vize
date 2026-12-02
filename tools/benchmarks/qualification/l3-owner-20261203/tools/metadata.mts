/** Full Cargo graph projection: only enumerated physical path sites relocate. */
import { fileURLToPath } from "node:url";
import { array, equal, fields, json, record, requireThat, string, strings } from "./guards.mts";
import type { Json } from "./guards.mts";

export interface MetadataRoots { source: string; package: string; cargo_home: string; metadata_target: string }
export function metadataRoots(value: unknown): MetadataRoots {
  const row = record(value, "metadata physical roots"); fields(row, ["source", "package", "cargo_home", "metadata_target"], "metadata physical roots");
  const path = (value: unknown): string => {
    const result = string(value); requireThat(result.startsWith("/") && !result.endsWith("/") && !result.split("/").includes(".."), "explicit absolute metadata root required"); return result;
  };
  return { source: path(row.source), package: path(row.package), cargo_home: path(row.cargo_home), metadata_target: path(row.metadata_target) };
}
function relocation(value: unknown, roots: MetadataRoots, where: string, absolute = true): string {
  const raw = string(value, where);
  if (!raw.startsWith("/")) { requireThat(!absolute, `${where}: absolute owning path required`); return raw; }
  const candidates = [
    { raw: roots.source, label: "$SOURCE" }, { raw: roots.package, label: "$PACKAGE" },
    { raw: "/tmp/l3-owner-build/source", label: "$SOURCE" }, { raw: "/tmp/l3-owner-build/package", label: "$PACKAGE" },
    { raw: roots.cargo_home, label: "$CARGO_HOME" }, { raw: roots.metadata_target, label: "$METADATA_TARGET" },
  ].sort((a, b) => b.raw.length - a.raw.length);
  for (const root of candidates) if (raw === root.raw || raw.startsWith(`${root.raw}/`)) return `${root.label}${raw.slice(root.raw.length)}`;
  throw new Error(`${where}: absolute path lies outside all explicitly recorded metadata roots: ${raw}`);
}
function identifier(value: unknown, roots: MetadataRoots): string {
  const raw = string(value, "package identity"); if (!raw.startsWith("path+file://")) return raw;
  const url = new URL(raw.slice("path+".length));
  requireThat(url.protocol === "file:" && url.hostname === "", "local package file identity required");
  return `path+file://${relocation(fileURLToPath(url), roots, "package identity path")}${url.hash}`;
}
export function projectMetadata(value: unknown, rootsValue: MetadataRoots): Json {
  const roots = metadataRoots(rootsValue), row = record(json(value), "full metadata graph");
  requireThat(row.workspace_root === roots.package || row.workspace_root === "/tmp/l3-owner-build/package", "actual metadata workspace owner"); equal(row.target_directory, roots.metadata_target, "actual metadata target root");
  row.workspace_root = relocation(row.workspace_root, roots, "workspace_root"); row.target_directory = relocation(row.target_directory, roots, "target_directory");
  if (Object.hasOwn(row, "build_directory")) row.build_directory = relocation(row.build_directory, roots, "build_directory");
  for (const key of ["workspace_members", "workspace_default_members"]) row[key] = array(row[key], key).map((value) => identifier(value, roots));
  row.packages = array(row.packages, "all packages").map((value) => {
    const pkg = record(value); pkg.id = identifier(pkg.id, roots); pkg.manifest_path = relocation(pkg.manifest_path, roots, "package manifest");
    for (const key of ["license_file", "readme"]) if (pkg[key] !== null) pkg[key] = relocation(pkg[key], roots, key, false);
    pkg.targets = array(pkg.targets).map((value) => { const target = record(value); target.src_path = relocation(target.src_path, roots, "target source"); return target; });
    pkg.dependencies = array(pkg.dependencies).map((value) => {
      const dep = record(value); if (Object.hasOwn(dep, "path")) dep.path = relocation(dep.path, roots, "dependency source path"); return dep;
    });
    return pkg;
  });
  const resolve = record(row.resolve, "full dependency resolution");
  if (resolve.root !== null) resolve.root = identifier(resolve.root, roots);
  resolve.nodes = array(resolve.nodes).map((value) => {
    const node = record(value); node.id = identifier(node.id, roots); strings(node.features, "resolved features");
    node.dependencies = array(node.dependencies).map((value) => identifier(value, roots));
    node.deps = array(node.deps).map((value) => { const dep = record(value); dep.pkg = identifier(dep.pkg, roots); return dep; }); return node;
  });
  return json({ schema: "vize.cargo-metadata-projection.v1", graph: row });
}
export function validateMetadataProjection(value: unknown): void {
  const row = record(value, "full metadata projection"); fields(row, ["schema", "graph"], "metadata projection"); equal(row.schema, "vize.cargo-metadata-projection.v1", "projection version");
  const graph = record(row.graph); requireThat(array(graph.packages).length > 0 && array(record(graph.resolve).nodes).length > 0, "complete projected packages/resolve required");
  equal(graph.workspace_root, "$PACKAGE", "projected owning workspace"); equal(graph.target_directory, "$METADATA_TARGET", "projected metadata target"); json(graph);
}
