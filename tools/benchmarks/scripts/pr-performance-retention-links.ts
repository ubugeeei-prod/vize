/** Exact producer-owned dependency-link metadata and completion witnesses. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { existsSync, lstatSync, readFileSync, readlinkSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, sep } from "node:path";

type Row = Record<string, unknown>;
const object = (value: unknown): Row => {
  assert(value !== null && typeof value === "object" && !Array.isArray(value));
  return value as Row;
};
const json = (file: string) => object(JSON.parse(readFileSync(file, "utf8")));
const hash = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");

export type RetainedSymlink = {
  original: string;
  retained: string;
  target: string;
  traversed: false;
  sha256: string | null;
  disposition: "diagnostic" | "producer-dependency";
};

/** Exact link locations created by qualifyCheck and its original plant producers. */
export function producerDependencyPackage(original: string, workspace: string) {
  const location = relative(
    join(workspace, "performance-observation/measurements/controls"),
    original,
  )
    .split(sep)
    .join("/");
  return (
    /^(?:check|check-max)\/(?:base|head)\/(?:check-gate-plants\/(?:script|templateProp|templateEvent|componentProp)|full-corpus|full-corpus-gate-plant)\/node_modules\/(vue|@vue)$/u.exec(
      location,
    )?.[1] ?? null
  );
}

export function verifyProducerDependencyLinks(
  links: RetainedSymlink[],
  workspace: string,
  report: Row,
  raw: readonly { original: string }[],
) {
  const projects = completedDependencyProjects(workspace, report, raw);
  if (links.length === 0 && projects.size === 0) return;
  // This is the same independent physical provider resolution used by the
  // original generate-identical-public-inputs-and-pin-the-native-runtime.ts.
  const driver = join(workspace, "driver");
  const require = createRequire(join(driver, "tests/package.json"));
  const packagePath = realpathSync(require.resolve("vue/package.json"));
  const vue = dirname(packagePath);
  const providerRoot = join(driver, "node_modules");
  assert.equal(realpathSync(providerRoot), providerRoot, "driver dependencies must be physical");
  const withinProvider = relative(providerRoot, vue);
  assert(
    withinProvider && withinProvider.split(sep)[0] !== ".." && !isAbsolute(withinProvider),
    "Vue provider must be owned by this driver installation",
  );
  const packageJson = json(packagePath);
  assert.equal(packageJson.name, "vue");
  assert.equal(typeof packageJson.version, "string");
  const observed = object(report.vue);
  assert.equal(observed.path, vue, "reported Vue must match the original provider resolver");
  assert.equal(observed.packageJsonSha256, hash(packagePath), "Vue provider package bytes changed");
  assert.equal(observed.version, packageJson.version, "Vue provider version changed");
  for (const link of links) {
    const name = producerDependencyPackage(link.original, workspace);
    assert(name, "raw symlink is not an original producer dependency location");
    const expected = name === "vue" ? vue : join(dirname(vue), "@vue");
    assert(lstatSync(expected).isDirectory(), "producer dependency target must exist");
    assert.equal(realpathSync(expected), expected, "producer dependency target must be physical");
    assert.equal(link.target, expected, "raw dependency link has a foreign target");
    assert(lstatSync(link.original).isSymbolicLink(), "raw dependency link changed kind");
    assert.equal(
      readlinkSync(link.original),
      link.target,
      "raw dependency target changed after retention",
    );
    assert.equal(hash(link.retained), link.sha256, "retained dependency metadata changed");
    link.disposition = "producer-dependency";
  }
  const names =
    existsSync(join(dirname(vue), "@vue")) ||
    links.some((link) => producerDependencyPackage(link.original, workspace) === "@vue")
      ? ["vue", "@vue"]
      : ["vue"];
  const captured = new Set(links.map((link) => link.original));
  for (const project of projects)
    for (const name of names) {
      const expected = join(project, "node_modules", name);
      assert(captured.has(expected), "missing producer dependency link: " + expected);
    }
}

/** Only source-ordered post-creation witnesses imply links; baseline raw does not. */
function completedDependencyProjects(
  workspace: string,
  report: Row,
  raw: readonly { original: string }[],
) {
  const projects = new Set<string>();
  const retained = new Set(raw.map((file) => file.original));
  const minimal = ["script", "templateProp", "templateEvent", "componentProp"];
  const rows = Array.isArray(report.results) ? report.results.map(object) : [];
  for (const lane of ["check", "check-max"])
    for (const role of ["base", "head"]) {
      const root = join(workspace, "performance-observation/measurements/controls", lane, role);
      const row = rows.find((value) => value.id === lane);
      const correctness = row?.correctness ? object(row.correctness) : {};
      const qualifier = correctness[role] ? object(correctness[role]) : {};
      const witnesses = qualifier.witnesses ? object(qualifier.witnesses) : {};
      // prepareMinimalPlants returns all four projects before the first negative source write.
      const negative = minimal.some((id) =>
        retained.has(join(root, "check-gate-plants", id, "negative-sources.json")),
      );
      // The corpus plant is written after both original links and their verbatim clone.
      const corpus =
        retained.has(join(root, "full-corpus-gate-plant/__CheckGatePlant.vue")) ||
        witnesses.fullCorpus === true ||
        qualifier.qualified === true;
      if (negative || corpus || minimal.some((id) => witnesses[id] === true))
        for (const id of minimal) projects.add(join(root, "check-gate-plants", id));
      if (corpus) {
        projects.add(join(root, "full-corpus"));
        projects.add(join(root, "full-corpus-gate-plant"));
      }
    }
  return projects;
}
