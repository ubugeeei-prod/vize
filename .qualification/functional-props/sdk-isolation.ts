/** Keep original workloads outside checkout dependency ancestry and prove no SDK lookup. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
const canonicalFuture = (file: string): string => {
  const missing: string[] = [];
  let current = path.resolve(file);
  while (!fs.existsSync(current)) {
    missing.unshift(path.basename(current));
    const parent = path.dirname(current);
    assert.notEqual(parent, current);
    current = parent;
  }
  return path.join(fs.realpathSync(current), ...missing);
};
const inside = (parent: string, child: string) => {
  const relative = path.relative(parent, child);
  return (
    relative === "" ||
    (!relative.startsWith(".." + path.sep) && relative !== ".." && !path.isAbsolute(relative))
  );
};
export function assertIsolatedEvidenceRoot(
  output: string,
  runnerTemp: string,
  forbidden: string[],
): void {
  const actual = canonicalFuture(output),
    temp = canonicalFuture(runnerTemp);
  assert.ok(
    inside(temp, actual) && actual !== temp,
    "evidence/projects must be isolated under RUNNER_TEMP",
  );
  for (const root of forbidden)
    assert.ok(
      !inside(canonicalFuture(root), actual),
      `evidence must not inherit driver/source checkout dependencies: ${root}`,
    );
}
export function inspectSdkIsolation(
  project: string,
  inputFiles: string[],
  cacheRoot: string,
  expectedSdk?: string,
): unknown {
  const candidates = new Set<string>();
  for (const start of [
    project,
    cacheRoot,
    ...inputFiles.map((file) => path.dirname(path.join(project, file))),
  ]) {
    let directory = path.resolve(start);
    while (true) {
      if (path.basename(directory) !== "node_modules")
        candidates.add(path.join(directory, "node_modules/vize"));
      const parent = path.dirname(directory);
      if (parent === directory) break;
      directory = parent;
    }
  }
  const expected = expectedSdk ? fs.realpathSync(expectedSdk) : null;
  const witnesses = [...candidates].sort().map((candidate) => {
    const stat = fs.lstatSync(candidate, { throwIfNoEntry: false });
    if (!stat) return { candidate, state: "absent" };
    assert.ok(
      expected !== null && candidate === path.join(project, "node_modules/vize"),
      `ambient/nearer SDK can change native admission: ${candidate}`,
    );
    assert.ok(stat.isDirectory() && !stat.isSymbolicLink());
    assert.equal(fs.realpathSync(candidate), expected);
    return { candidate, state: "exact-role-provider", physical: expected };
  });
  if (expected)
    assert.equal(witnesses.filter((row) => row.state === "exact-role-provider").length, 1);
  return {
    mode: expected
      ? "one exact role SDK; no ambient SDK"
      : "no SDK in any input/project/cache ancestor",
    project,
    cacheRoot,
    witnesses,
  };
}
