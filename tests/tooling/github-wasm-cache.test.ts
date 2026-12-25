// The WASM build caches restore generated artifacts only. A cache step whose
// `path` covers a tracked file overwrites the checkout with the sources of
// whichever commit populated the cache: the playground's `src/wasm` directory
// holds both the wasm-bindgen outputs and tracked TS sources, and a
// whole-directory cache once restored a pre-#6290 `wasm-transform.ts` onto the
// #6290 merge, dropping the stage feed on main.
import assert from "node:assert/strict";
import { test } from "node:test";
import { parse } from "yaml";
import { gitTrackedFiles } from "../../.x/support/git-tracked-files.ts";
import { rustRoots } from "../../.x/support/repository-layout.ts";
import { checkWorkflowJobSources, readRepoFile, root } from "./support/github-workflows.ts";

type Step = { name?: string; uses?: string; with?: Record<string, string> };
type Workflow = { jobs?: Record<string, { steps?: Step[] }> };

const CACHES = [
  { workflow: "check.yml", job: "playground-test" },
  { workflow: "11-docs-build.yml", job: "build-playground" },
] as const;

/** Every cached path is a directory's wasm-bindgen output glob. */
const OUTPUT_GLOB = /^(?:ffi\/wasm|playground\/src\/wasm)\/vize_vitrine\*$/;

function wasmCacheStep(workflow: string, job: string): Step {
  const parsed = parse(
    workflow === "check.yml"
      ? checkWorkflowJobSources()
      : readRepoFile(".github", "workflows", workflow),
  ) as Workflow;
  const step = parsed.jobs?.[job]?.steps?.find(
    (candidate) => candidate.name === "Cache WASM build",
  );
  assert.ok(
    step && step.uses?.startsWith("actions/cache@"),
    `${workflow} ${job} caches its WASM build`,
  );
  return step;
}

test("WASM caches never cover tracked files", () => {
  const tracked = gitTrackedFiles(root);
  for (const { workflow, job } of CACHES) {
    const paths = (wasmCacheStep(workflow, job).with?.path ?? "")
      .split("\n")
      .map((line) => line.replace(/\s+#.*$/, "").trim())
      .filter(Boolean);
    assert.ok(paths.length > 0, `${workflow} ${job} names its cached paths`);
    for (const cached of paths) {
      assert.match(
        cached,
        OUTPUT_GLOB,
        `${workflow} ${job}: ${cached} is a wasm-bindgen output glob`,
      );
      const prefix = cached.slice(0, -1);
      const covered = tracked.filter((file) => file.startsWith(prefix));
      assert.deepEqual(
        covered,
        [],
        `${workflow} ${job}: cache path ${cached} covers tracked files`,
      );
    }
  }
});

test("WASM cache keys follow every input of the build", () => {
  for (const { workflow, job } of CACHES) {
    const key = wasmCacheStep(workflow, job).with?.key ?? "";
    for (const input of [
      ...rustRoots.flatMap((folder) => [`'${folder}/**/*.rs'`, `'${folder}/**/Cargo.toml'`]),
      "'Cargo.toml'",
      "'Cargo.lock'",
      "'.x/support/github/build-vitrine-wasm.ts'",
      "'.x/support/tasks/build-vitrine-wasm.ts'",
      "'.x/support/command-runtime.ts'",
    ]) {
      assert.ok(key.includes(input), `${workflow} ${job}: cache key hashes ${input}`);
    }
  }
});
