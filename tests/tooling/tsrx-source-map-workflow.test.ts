import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { parse } from "yaml";

const root = path.resolve(import.meta.dirname, "../..");
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");
const workflow = parse(read(".github/workflows/08-rspack.yml"));

void test("Rspack CI routes TSRX owning sources to all old and new exact oracles", () => {
  assert.deepEqual(Object.keys(workflow.jobs).sort(), ["browser", "source-ranges", "tsrx-no-map"]);
  for (const trigger of [
    "davinci/vize_l4/**",
    "crates/vize_vitrine/src/napi/tsrx.rs",
    "crates/vize_vitrine/src/napi/tsrx/**",
    "npm/builder/rspack/**",
    "npm/builder/shared/**",
    "tests/_fixtures/tsrx/**",
    "tools/ci/workflows/08-rspack/**",
    "tools/benchmarks/scripts/tsrx-no-map*",
  ]) {
    assert.ok(workflow.on.pull_request.paths.includes(trigger), trigger);
  }
  const rust = read("tools/ci/workflows/08-rspack/scripts/src-ranges-test-tsrx-rust-boundaries.sh");
  for (const target of [
    "--no-default-features",
    "--lib lang::tsrx",
    "--lib write::source_map::partial",
    "--lib write::document::partial",
    "--test tsrx_dom --test tsrx_retained",
    "--lib napi::tsrx",
    "erased_modules_equal_the_script_erasure_of_their_typescript_output",
  ])
    assert.ok(rust.includes(target), target);
  const native = read(
    "tools/ci/workflows/08-rspack/scripts/src-ranges-retain-original-src-boundaries-complete-modules-and-source-maps.sh",
  );
  for (const file of [
    "shared/src-blocks.test.ts",
    "shared/source-map.test.ts",
    "loader/index.test.ts",
    "loader/tsrx-loader.test.ts",
  ])
    assert.ok(native.includes(file), file);
  const dist = read("tools/ci/workflows/08-rspack/scripts/src-ranges-test-tsrx-dist-loader.sh");
  assert.ok(dist.indexOf("@vizejs/rspack-plugin build") < dist.indexOf("src/tsrx.test.ts"));
  assert.ok(
    workflow.jobs["source-ranges"].steps.some(
      (step: { run?: string }) => step.run === "node --test tests/tooling/tsrx-mount.test.ts",
    ),
  );
});

void test("paired NoMap observation pins both sources and preserves raw evidence without shipping-size claims", () => {
  const job = workflow.jobs["tsrx-no-map"];
  assert.equal(job["continue-on-error"], undefined);
  assert.equal(job["timeout-minutes"], 20);
  assert.equal(
    job.env.NOMAP_BASE_SHA,
    "${{ github.event.pull_request.base.sha || inputs.base_sha }}",
  );
  assert.equal(job.env.NOMAP_HEAD_SHA, "${{ github.event.pull_request.head.sha || github.sha }}");
  const uploads = job.steps.filter((step: { uses?: string }) =>
    step.uses?.startsWith("actions/upload-artifact@"),
  );
  assert.equal(uploads.length, 1);
  assert.equal(uploads[0].if, "always()");
  assert.match(uploads[0].with.path, /raw\//);
  assert.ok(uploads[0].with.path.includes("*-latency"));
  assert.ok(uploads[0].with.path.includes("*-allocations"));
  assert.equal(workflow.jobs.browser["timeout-minutes"], 30);
  assert.equal(workflow.jobs["source-ranges"]["timeout-minutes"], 20);
});
