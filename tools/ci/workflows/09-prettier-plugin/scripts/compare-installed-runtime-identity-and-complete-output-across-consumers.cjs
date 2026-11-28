const assert = require("node:assert/strict");
const { appendFileSync, existsSync, readFileSync } = require("node:fs");
const report = (name) =>
  JSON.parse(
    readFileSync(`${process.env.RUNNER_TEMP}/prettier-${name}-consumer/report.json`, "utf8"),
  );
const current = report("source");
const minimum = report("node22");
assert.equal(current.node, "v24.14.0");
assert.equal(minimum.node, "v22.0.0");
const identity = (value) => ({
  tarball: value.adapterTarballSha256,
  source: {
    head: value.sourcePreparation.head,
    tree: value.sourcePreparation.tree,
    workingDiff: value.sourcePreparation.workingDiff,
    binding: value.sourcePreparation.binding,
    sha256: value.sourcePreparation.sha256,
  },
  nativePackage: value.nativePackage,
  pluginVersion: value.pluginVersion,
  prettier: value.prettier,
  golden: value.golden,
  art: value.art,
  ignored: value.ignored,
  realProjects: value.realProjects,
  realProjectHelperSha256: value.realProjectHelperSha256,
});
// This script comes from the workflow revision, while the consumer harness comes
// from the checked-out source revision, which may predate the real-application
// qualification. Require it whenever the source carries the harness or reports it.
const sourceCarriesRealProjects =
  existsSync("npm/formatter/prettier/test/real-projects.ts") ||
  Object.hasOwn(current, "realProjects");
if (sourceCarriesRealProjects) {
  assert.ok(
    current.realProjects,
    "real application qualification must execute on the source binding",
  );
} else {
  const message = `Source ${process.env.SOURCE_SHA} predates npm/formatter/prettier/test/real-projects.ts, so real application sources were not qualified. Merge main to qualify them.`;
  console.log(`::warning title=Real application qualification not run::${message}`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `### Real application qualification not run\n\n${message}\n`,
    );
  }
}
assert.deepEqual(identity(minimum), identity(current));
