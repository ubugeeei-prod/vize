/** Current source SDK only. Historical/public declaration inventories remain separate. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { asArray, asRecord, asString, parseJson } from "../../json-value.ts";
import {
  captureDeclarationGraph,
  inside,
  type DeclarationGraph,
} from "../../release/computed_event_custody.ts";

const privateLeaves = [
  "virtual-ts-emits.d.ts",
  "virtual-ts-component-props.d.ts",
  "virtual-ts-component-props.d.cts",
];
const virtualEntries = ["virtual-ts.d.ts", "virtual-ts.d.mts", "virtual-ts.d.cts"];

function exportTargets(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (value === null) return [];
  if (Array.isArray(value)) return value.flatMap((item: unknown) => exportTargets(item));
  return Object.values(asRecord(value)).flatMap((item) => exportTargets(item));
}

function exposesPrivateLeaf(target: string) {
  const normalized = target.replace(/^\.\//u, "");
  const pattern = normalized
    .split("*")
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"))
    .join(".*");
  const matcher = new RegExp(`^${pattern}$`, "u");
  return privateLeaves
    .flatMap((file) => [
      file,
      file.replace(/\.d\.(?:c)?ts$/u, file.endsWith(".d.cts") ? ".cjs" : ".js"),
      file.replace(/\.d\.(?:c)?ts$/u, ""),
    ])
    .some((file) => matcher.test(file));
}

/** Authenticate advertised files, every local edge, and the private leaves' real consumers. */
export function captureCurrentSdkDeclarations(directory: string) {
  const root = fs.realpathSync(directory);
  const manifest = asRecord(parseJson(fs.readFileSync(path.join(root, "package.json"), "utf8")));
  const files = asArray(manifest.files)
    .map((file) => asString(file))
    .filter((file) => /\.d\.(?:ts|mts|cts)$/u.test(file));
  assert.equal(new Set(files).size, files.length, "unique current SDK declaration inventory");
  for (const file of files) {
    assert.ok(!path.isAbsolute(file) && !path.win32.isAbsolute(file));
    assert.ok(!file.includes("\\") && !file.split("/").includes(".."));
    assert.ok(inside(root, path.resolve(root, file)));
  }
  for (const leaf of privateLeaves)
    assert.ok(files.includes(leaf), `the private dependency must be shipped: ${leaf}`);
  assert.ok(
    !exportTargets(manifest.exports).some((target) => exposesPrivateLeaf(target)),
    "private helper leaves cannot become package subpath exports",
  );
  const exports = asRecord(manifest.exports);
  for (const subpath of ["./virtual-ts", "./virtual-ts-checker", "./content-mapper-helpers"])
    for (const target of exportTargets(exports[subpath]))
      assert.ok(
        files.includes(target.replace(/^\.\//u, "")),
        `${subpath} selects a shipped declaration`,
      );
  const graph = captureDeclarationGraph(root, files);
  assert.deepEqual(
    graph.files.map((file) => path.relative(root, file.path).replaceAll("\\", "/")).sort(),
    [...files].sort(),
    "every transitive declaration must be physically shipped by this SDK",
  );
  for (const privateLeaf of privateLeaves) {
    const leaf = fs.realpathSync(path.join(root, privateLeaf));
    const usageAlias = privateLeaf.startsWith("virtual-ts-component-props.");
    const cjs = privateLeaf.endsWith(".d.cts");
    const specifier = `./${privateLeaf.replace(/\.d\.(?:c)?ts$/u, cjs ? ".cjs" : ".js")}`;
    const entries = usageAlias
      ? virtualEntries.filter((file) => file.endsWith(".d.cts") === cjs)
      : virtualEntries;
    for (const file of virtualEntries) {
      const edges = graph.edges.filter(
        (edge) => edge.from === path.join(root, file) && edge.target === leaf,
      );
      if (!entries.includes(file)) {
        assert.equal(edges.length, 0, `${file} uses only its matching module-mode leaf`);
        continue;
      }
      assert.equal(edges.length, 1, `${file} keeps its private dependency: ${privateLeaf}`);
      assert.equal(edges[0]!.kind, usageAlias ? "import" : "type-import");
      assert.equal(edges[0]!.specifier, specifier);
      assert.deepEqual(edges[0]!.attributes, usageAlias ? {} : { "resolution-mode": "import" });
    }
    const base = graph.edges.filter((edge) => edge.from === leaf);
    assert.equal(base.length, 1, `${privateLeaf} keeps its base-helper dependency`);
    assert.equal(base[0]!.target, path.join(root, "virtual-ts.d.ts"));
    assert.equal(base[0]!.kind, "type-import");
    assert.deepEqual(base[0]!.attributes, { "resolution-mode": "import" });
  }
  const mapperGraph = captureDeclarationGraph(root);
  for (const image of mapperGraph.files)
    assert.ok(files.includes(path.relative(root, image.path).replaceAll("\\", "/")));
  return { root, files, graph, mapperGraph };
}

export function relativeDeclarationGraph(graph: DeclarationGraph, root: string) {
  return {
    files: graph.files.map((file) => ({ ...file, path: path.relative(root, file.path) })),
    edges: graph.edges.map((edge) => ({
      ...edge,
      from: path.relative(root, edge.from),
      target: path.relative(root, edge.target),
    })),
  };
}
