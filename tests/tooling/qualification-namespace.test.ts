import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { parse } from "yaml";
import { readRepoFile } from "./support/github-workflows.ts";
import { staticMatrix } from "../../tools/support/compat/github/qualified-job-plans.ts";
import { restoreRetirementFullJob } from "./support/full-qualification-history.ts";
import {
  fullNamespace,
  qualificationSuffix,
  restoreFullSsrControls,
  restoreNuxtNamespace,
  restoreSsrNamespace,
  ssrNamespace,
  type NamespacedAction,
  type NamespacedWorkflow,
} from "./support/qualification-namespace-history.ts";

const children = [
  "08-nuxt2-module",
  "08-nuxt2-bridge",
  "08-nuxt3-module",
  "08-nuxt-styles",
  "08-vite-plus-types",
];
const workflow = (owner: string) =>
  parse(readRepoFile(`.github/workflows/${owner}.yml`)) as NamespacedWorkflow;
const action = (owner: string) =>
  parse(readRepoFile(`.github/actions/${owner}/action.yml`)) as NamespacedAction;
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const baseline: Record<string, string> = {
  ".github/workflows/08-nuxt-vite-products.yml":
    "996605b77041e8a9db7534815c68c497b15ee50b72fd874421b0a6ca49e1e941",
  ".github/workflows/08-nuxt2-module.yml":
    "b3be10550c86ebcf0fe9d95ee2ba724a82205a6bab4672ef3f4354b922b71170",
  ".github/workflows/08-nuxt2-bridge.yml":
    "40c97b21a838bb3948cb4d8aae3268ad4da82996bf4c9c6766e6ea3d3dea45a8",
  ".github/workflows/08-nuxt3-module.yml":
    "44e11fbf7b0b72f89b2d8417f533d6888f9c7e714f3d57686de638f2db73e389",
  ".github/workflows/08-nuxt-styles.yml":
    "2353e5ec67d49daac85578a5536c0769f8a4d87e862f6bfc3dee45cccd4a8237",
  ".github/workflows/08-vite-plus-types.yml":
    "a444fe8b12140042b31f8b6b3ab964759afaf7a383e5fab3c1dd7aa1af31604e",
  ".github/actions/test-native-ssr/action.yml":
    "4b3d8c287591161848582d7e51dba3889750ca6de34c36c9c6a86832c81b1b69",
  ".github/actions/test-rust-workspace-differential/action.yml":
    "9fcc13b2b811db45d52bb3464e7e739998de8039f9affd3c8ae02ae8dd8b5d18",
};

function evaluate(
  value: string,
  namespace: string,
  matrix: Record<string, unknown> = {},
  retirementFull = false,
) {
  return value.replace(/\$\{\{ (.*?) \}\}/g, (_, body: string) =>
    String(
      runInNewContext(
        body.replace(/\.([\w]+-[\w-]+)/g, (_match, key: string) => `[${JSON.stringify(key)}]`),
        {
          github: {
            ref: "refs/heads/gh-readonly-queue/main/test",
            event: { pull_request: { number: undefined, head: { sha: undefined } } },
            sha: "a".repeat(40),
            run_id: 17,
            run_attempt: 1,
          },
          inputs: { "qualification-namespace": namespace, "retirement-full": retirementFull },
          matrix,
        },
      ),
    ),
  );
}

test("forced-full acceptance reads its original full tooling observations without mixing PR packs", () => {
  const full = parse(readRepoFile(".github/workflows/full-qualification.yml"));
  const job = full.jobs["differential-acceptance"];
  const download = job.steps.find(
    (step: { name?: string }) => step.name === "Download product runner evidence",
  );
  assert.equal(evaluate(download.with.pattern, ""), "formatter-api-corpus-17-1-*");
  const selected = evaluate(download.with.pattern, "", {}, true);
  assert.equal(selected, "formatter-api-corpus-17-1-test-scripts-*");
  const upload = action("upload-formatter-api-corpus-evidence").runs.steps[0].with!.name;
  for (const shard of ["1", "2", "30"]) {
    const render = (id: string) =>
      evaluate(
        String(upload).replace("${{ github.job }}", id).replace("${{ inputs.shard }}", shard),
        "",
      );
    assert.ok(render("test-scripts").startsWith(selected.slice(0, -1)));
    assert.equal(render("affected-tooling").startsWith(selected.slice(0, -1)), false);
  }
  const changed = structuredClone(job);
  changed.steps.find(
    (step: { name?: string }) => step.name === "Download product runner evidence",
  ).with.pattern = "formatter-api-corpus-${{ github.run_id }}-${{ github.run_attempt }}-*";
  assert.throws(
    () => restoreRetirementFullJob("differential-acceptance", changed),
    assert.AssertionError,
  );
});

test("full retirement Nuxt calls keep distinct artifacts and cancellation groups", () => {
  const wrapper = workflow("08-nuxt-vite-products");
  const full = parse(readRepoFile(".github/workflows/full-qualification.yml"));
  assert.deepEqual(full.jobs["nuxt-module-qualification"].with, {
    "retirement-full": "${{ inputs.retirement-full }}",
    "qualification-namespace": fullNamespace,
  });
  assert.deepEqual(wrapper.on.workflow_call.inputs?.["qualification-namespace"], {
    type: "string",
    default: "",
  });
  const artifacts: string[] = [],
    groups: string[] = [];
  for (const namespace of ["", "-retirement-full"]) {
    for (const child of children) {
      const current = workflow(child);
      assert.deepEqual(current.on.workflow_call.inputs?.["qualification-namespace"], {
        type: "string",
        default: "",
      });
      assert.ok(current.concurrency);
      assert.ok(current.concurrency.group.endsWith(qualificationSuffix));
      groups.push(evaluate(current.concurrency.group, namespace));
      for (const job of Object.values(current.jobs)) {
        for (const step of job.steps ?? []) {
          if (!step.uses?.startsWith("actions/upload-artifact@")) continue;
          const matrices = staticMatrix(job.strategy?.matrix);
          for (const matrix of matrices)
            artifacts.push(evaluate(String(step.with!.name), namespace, matrix));
        }
      }
    }
  }
  assert.equal(groups.length, 10);
  assert.equal(new Set(groups).size, groups.length);
  assert.equal(artifacts.length, 14);
  assert.equal(new Set(artifacts).size, artifacts.length);
  for (const job of Object.values(wrapper.jobs))
    assert.equal(job.with?.["qualification-namespace"], qualificationSuffix);
});

test("fresh SSR full calls have an isolated upload while ordinary callers keep empty namespace", () => {
  const tail = action("test-rust-workspace-differential");
  const ssr = tail.runs.steps.find((step) => step.uses === "./.github/actions/test-native-ssr");
  assert.equal(ssr?.with?.["qualification-namespace"], ssrNamespace);
  const current = action("test-native-ssr");
  assert.deepEqual(current.inputs?.["qualification-namespace"], {
    description: "Internal suffix for an independent full qualification call path",
    required: false,
    default: "",
  });
  const upload = current.runs.steps.find((step) =>
    step.uses?.startsWith("actions/upload-artifact@"),
  );
  assert.ok(upload);
  assert.notEqual(
    evaluate(String(upload.with!.name), ""),
    evaluate(String(upload.with!.name), "-retirement-full"),
  );
  const source = parse(readRepoFile(".github/workflows/pr-source-checks.yml"));
  const ordinary = source.jobs["pr-native-runtime"].steps.find(
    (step: { uses?: string }) => step.uses === "./.github/actions/test-native-ssr",
  );
  assert.equal(ordinary.with, undefined);
});

test("every original Nuxt and SSR producer field survives exact control reversal", () => {
  for (const owner of ["08-nuxt-vite-products", ...children]) {
    const current = workflow(owner);
    restoreNuxtNamespace(owner, current);
    assert.equal(digest(current), baseline[`.github/workflows/${owner}.yml`], owner);
  }
  const ssr = action("test-native-ssr");
  restoreSsrNamespace(ssr);
  assert.equal(digest(ssr), baseline[".github/actions/test-native-ssr/action.yml"]);
  const tail = action("test-rust-workspace-differential");
  restoreFullSsrControls(tail);
  assert.equal(
    digest(tail),
    baseline[".github/actions/test-rust-workspace-differential/action.yml"],
  );
});

test("namespace custody rejects a missing group suffix or changed caller", () => {
  const current = workflow("08-nuxt3-module");
  current.concurrency!.group = current.concurrency!.group.replace(qualificationSuffix, "");
  assert.throws(() => restoreNuxtNamespace("08-nuxt3-module", current));
  const wrapper = workflow("08-nuxt-vite-products");
  wrapper.jobs["nuxt-modern-vite"].with!["qualification-namespace"] = "";
  assert.throws(() => restoreNuxtNamespace("08-nuxt-vite-products", wrapper));
  const tail = action("test-rust-workspace-differential");
  tail.runs.steps.find((step) => step.uses === "./.github/actions/test-native-ssr")!.with![
    "qualification-namespace"
  ] = "";
  assert.throws(() => restoreFullSsrControls(tail));
});
