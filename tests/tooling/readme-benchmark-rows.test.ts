/** Keep the short README facts tied to the complete recorded measurement. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { surfaceLabel } from "../../tools/benchmarks/scripts/published-snapshot-locales.mjs";

type Surface = { id: string; label: string; files: number; primarySpeedup: number | null };
const snapshot = JSON.parse(
  readFileSync(
    new URL("../../tools/benchmarks/results/tool-benchmark-latest.json", import.meta.url),
    "utf8",
  ),
) as { surfaces: Surface[]; commit: { sha: string }; generatedAt: string };
const readme = readFileSync(new URL("../../README.md", import.meta.url), "utf8");
const block =
  readme.split("<!-- benchmark:readme:start -->")[1]?.split("<!-- benchmark:readme:end -->")[0] ??
  "";

test("the intro's three benchmark facts retain their corpus sizes and measured direction", () => {
  for (const id of ["compile", "lint", "vite"]) {
    const surface = snapshot.surfaces.find((row) => row.id === id);
    assert.ok(surface && surface.primarySpeedup != null && surface.primarySpeedup > 0);
    const prefix = `${surfaceLabel(surface, "en")} (${surface.files.toLocaleString("en-US")} files): **`;
    assert.ok(block.includes(prefix), `${id}: exact per-workload corpus size`);
    const text = block.split(prefix)[1]?.split("**")[0];
    if (surface.primarySpeedup === 1) assert.equal(text, "about even");
    else {
      const match = /^([\d.]+)× (faster|slower)$/.exec(text ?? "");
      assert.ok(match, `${id}: a measured factor and direction`);
      assert.equal(match[2], surface.primarySpeedup > 1 ? "faster" : "slower");
      const factor =
        surface.primarySpeedup > 1 ? surface.primarySpeedup : 1 / surface.primarySpeedup;
      assert.ok(
        Math.abs(Number(match[1]) - factor) <= 0.051,
        `${id}: rounded factor matches raw JSON`,
      );
    }
  }
});

test("the short summary stays in the intro and discloses every slower source workload", () => {
  assert.ok(block.split(/\s+/u).filter(Boolean).length < 250, "short front-page summary");
  assert.ok(readme.indexOf("## Benchmarks") < readme.indexOf("## Usage"));
  assert.ok(block.includes("[Full benchmarks](https://vizejs.dev/benchmarks)"));
  assert.ok(block.includes(snapshot.commit.sha.slice(0, 12)));
  assert.ok(block.includes(snapshot.generatedAt.slice(0, 10)));
  assert.ok(!block.includes("| Surface"), "full tables live on the benchmark page");
  for (const surface of snapshot.surfaces.filter(
    (row) => row.primarySpeedup != null && row.primarySpeedup < 1,
  ))
    assert.ok(block.includes(surfaceLabel(surface, "en")), surface.id);
});
