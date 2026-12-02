import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT, record, json, readJson, sha } from "./common.ts";

export const LAYOUTS = [
  "workspace-typescript",
  "nearer-vite-no-package",
  "package-vite-exception",
  "generated-typescript",
  "authored-alias",
  "multi-root-a-b",
  "multi-root-b-a",
] as const;
export type LayoutName = (typeof LAYOUTS)[number];
export const PHASES = [
  "initial",
  "marker-changed",
  "marker-repaired",
  "policy-flipped",
  "policy-repaired",
] as const;
export type PhaseName = (typeof PHASES)[number];
export const SOURCE_SHA = "4e334c5f8bdef19e5e77408a7aff23ef11f57362c5171401f6a5f5932c3fc1fd";
export const FIXTURE = path.join(ROOT, ".qualification/root-correctness/original");
export const SOURCE = fs.readFileSync(path.join(FIXTURE, "CodeActionUtf16.vue.txt"), "utf8");
assert.equal(sha(SOURCE), SOURCE_SHA);
const fixture = readJson(path.join(FIXTURE, "case.json"));
record(fixture);
record(fixture.request);
record(fixture.request.params);
record(fixture.request.params.range);
json(fixture.request.params.range);
export const RANGE = fixture.request.params.range;
const expected = readJson(path.join(FIXTURE, "response.with-published-diagnostic.expected.json"));
json(expected);
export function expectedAction(uri: string): typeof expected {
  const prefix = uri.slice(0, uri.lastIndexOf("/"));
  function materialize(value: typeof expected): typeof expected {
    if (typeof value === "string") return value.replaceAll("${workspace}", prefix);
    if (Array.isArray(value)) return value.map(materialize);
    if (value !== null && typeof value === "object")
      return Object.fromEntries(
        Object.entries(value).map(([key, entry]) => [
          key.replaceAll("${workspace}", prefix),
          materialize(entry),
        ]),
      );
    return value;
  }
  return materialize(expected);
}
export type Document = { path: string; uri: string; actions: boolean };
export type Layout = {
  name: LayoutName;
  physical: string;
  roots: string[];
  documents: Document[];
  target: Document;
  ownerConfig: string;
  mutateMarker(repair: boolean): Array<{ uri: string; type: number }>;
};

export function policy(file: string, actions: boolean): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Canonical Vite configuration; no retired native-config discovery carrier.
  fs.writeFileSync(
    file,
    `export default ${JSON.stringify({
      vue: {
        languageServer: { editor: true, codeActions: actions },
        typeChecker: { jsxTypecheck: false },
      },
    })};\n`,
  );
}
function write(file: string, bytes: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes);
}
function document(file: string, actions: boolean): Document {
  write(file, SOURCE);
  return { path: file, uri: pathToFileURL(file).href, actions };
}
function event(file: string, type: number): { uri: string; type: number } {
  return { uri: pathToFileURL(file).href, type };
}
export function materialize(name: LayoutName, fixtureRoot: string): Layout {
  const physical = path.join(fixtureRoot, name);
  fs.rmSync(physical, { recursive: true, force: true });
  fs.mkdirSync(physical, { recursive: true });
  const actual = path.join(physical, "actual");
  fs.mkdirSync(actual);
  const deps = path.join(actual, "node_modules");
  fs.symlinkSync(path.join(ROOT, "node_modules"), deps, "dir");
  const rootConfig = path.join(actual, "vite.config.mjs");
  policy(rootConfig, true);
  write(path.join(actual, "tsconfig.json"), "{}\n");
  if (name === "multi-root-a-b" || name === "multi-root-b-a") {
    const second = path.join(physical, "second");
    fs.mkdirSync(second);
    fs.symlinkSync(path.join(ROOT, "node_modules"), path.join(second, "node_modules"), "dir");
    write(path.join(second, "tsconfig.json"), "{}\n");
    const ownerConfig = path.join(second, "vite.config.mjs");
    policy(ownerConfig, false);
    const firstDocument = document(path.join(actual, "src/CodeActionUtf16.vue"), true);
    const target = document(path.join(second, "src/CodeActionUtf16.vue"), false);
    const pkg = path.join(second, "src/package.json");
    const vite = path.join(second, "src/vite.config.mjs");
    return {
      name,
      physical,
      roots: name === "multi-root-a-b" ? [actual, second] : [second, actual],
      documents: [firstDocument, target],
      target,
      ownerConfig,
      mutateMarker(repair) {
        if (repair) {
          fs.unlinkSync(pkg);
          fs.unlinkSync(vite);
          return [event(pkg, 3), event(vite, 3)];
        }
        write(pkg, "{}\n");
        policy(vite, true);
        return [event(pkg, 1), event(vite, 1)];
      },
    };
  }
  let authored = actual;
  if (name === "authored-alias") {
    authored = path.join(physical, "editor");
    fs.symlinkSync(actual, authored, "dir");
  }
  const packageDir = path.join(actual, "package");
  const sourceDir = path.join(packageDir, "src");
  fs.mkdirSync(sourceDir, { recursive: true });
  const pkg = path.join(packageDir, "package.json");
  const vite = path.join(packageDir, "vite.config.mjs");
  const generated = path.join(sourceDir, "tsconfig.generated.𐐀.json");
  let actions = true;
  let ownerConfig = rootConfig;
  if (name !== "workspace-typescript") policy(vite, false);
  if (["package-vite-exception", "generated-typescript", "authored-alias"].includes(name)) {
    write(pkg, "{}\n");
    actions = false;
    ownerConfig = vite;
  }
  if (name === "generated-typescript") {
    write(generated, "{}\n");
    ownerConfig = path.join(sourceDir, "vite.config.mjs");
    policy(ownerConfig, true);
    actions = true;
  }
  const target = document(path.join(authored, "package/src/CodeActionUtf16.vue"), actions);
  return {
    name,
    physical,
    roots: [authored],
    documents: [target],
    target,
    ownerConfig,
    mutateMarker(repair) {
      if (name === "generated-typescript") {
        // The original nearer-Vite/package exception would retain this owner
        // after removing only the TypeScript marker. Remove/recreate both
        // declared source-level markers to observe the package transition.
        if (repair) {
          write(generated, "{}\n");
          policy(ownerConfig, true);
          return [event(generated, 1), event(ownerConfig, 1)];
        }
        fs.unlinkSync(generated);
        fs.unlinkSync(ownerConfig);
        return [event(generated, 3), event(ownerConfig, 3)];
      }
      if (name === "package-vite-exception" || name === "authored-alias") {
        if (repair) {
          write(pkg, "{}\n");
          return [event(path.join(authored, "package/package.json"), 1)];
        }
        fs.unlinkSync(pkg);
        return [event(path.join(authored, "package/package.json"), 3)];
      }
      if (repair) {
        fs.unlinkSync(pkg);
        if (name === "workspace-typescript") fs.unlinkSync(vite);
        return [event(pkg, 3), ...(name === "workspace-typescript" ? [event(vite, 3)] : [])];
      }
      write(pkg, "{}\n");
      if (name === "workspace-typescript") policy(vite, false);
      return [event(pkg, 1), ...(name === "workspace-typescript" ? [event(vite, 1)] : [])];
    },
  };
}
