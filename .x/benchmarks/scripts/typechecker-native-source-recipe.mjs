/** Authenticate immutable version cuts before selecting their whole original native step. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  metadataCandidate,
  rewriteVersionMetadata,
} from "./typechecker-native-release-metadata.mjs";
import { generatedBody, withoutGeneratedHeader } from "../../support/ci/generated-header.ts";

export const WORKFLOW = ".github/workflows/04-typechecker-native-phases.yml";
export const STEP =
  "Qualify declared template emits and config-scoped Vue helpers in the source CLI and editor";
export const sourceFiles = {
  driver:
    ".x/ci/workflows/04-typechecker-native-phases/scripts/qualify-declared-template-emits-and-config-scoped-vue-helpers-in-the-sou.sh",
  recipe: ".x/ci/workflows/04-typechecker-native-phases/scripts/run-native-qualification.sh",
  resolver: ".x/ci/workflows/04-typechecker-native-phases/scripts/resolve-native-binary.ts",
};
const fileStep =
  '. "${{ env.VIZE_CI_FILES }}/qualify-declared-template-emits-and-config-scoped-vue-helpers-in-the-sou.sh"';
// Retain the exact historical dispatcher and the import-complete successor.
const driverDigests = new Set([
  "3dc91f244812e1333c5f44686f9794f203c515520001b2cb49c1f53b7a8a2af7",
  "173217cf137de3a8131ce2710708643323c4535843112a536e0fcd10e665c708",
  // The same dispatcher after the tools moved into `.x`.
  "0f1e64bba9ce42faf6c6064c69bfa847030203b14f5337ead07a2f74c402b4e4",
]);
const REPO = "ubugeeei-prod/vize";
const INLINE_BEGIN = "  # VIZE_NATIVE_SOURCE_INLINE_BEGIN\n";
const INLINE_END = "  # VIZE_NATIVE_SOURCE_INLINE_END\n";
// Authenticate the dispatcher surrounding the recipe in archived workflows.
const historicalWrapperDigest = "8494f1946478063c635005005b0b0c7df589dd80b6521f42b534107620002ed3";

/** Execute source-owned commands once; never recurse through a future source wrapper. */
export function declaredSourceRecipe(run, readGitSource) {
  // Pins cover the generated program, not the do-not-edit notice in front of it.
  const readSource =
    typeof readGitSource === "function"
      ? (file) => {
          const source = readGitSource(file);
          return typeof source === "string"
            ? withoutGeneratedHeader(source, "hash")
            : generatedBody(source);
        }
      : readGitSource;
  if (run === fileStep) {
    assert.equal(
      typeof readSource,
      "function",
      "the workflow file requires authenticated Git input",
    );
    assert.ok(
      driverDigests.has(hash(readSource(sourceFiles.driver))),
      "unrecognized recipe dispatcher",
    );
    const recipe = readSource(sourceFiles.recipe);
    assert.ok(
      recipe.startsWith(
        '#!/usr/bin/env bash\nset -euo pipefail\nunset VIZE_TEST_DISABLE_TSGO\ncd "$NATIVE_PHASE_SOURCE_ROOT"\n',
      ),
    );
    assert.ok(recipe.endsWith("-- --nocapture\n"));
    const resolver = readSource(sourceFiles.resolver);
    return { kind: "source-file", recipe, resolver };
  }
  assert.equal(typeof run, "string");
  if (!run.includes("VIZE_NATIVE_SOURCE_INLINE_")) {
    assert.ok(
      run.startsWith(
        'set -euo pipefail\nunset VIZE_TEST_DISABLE_TSGO\ncd "$NATIVE_PHASE_SOURCE_ROOT"\n',
      ),
    );
    return { kind: "whole-source-step", recipe: run };
  }
  assert.equal(run.split(INLINE_BEGIN).length, 2, "Missing/duplicate inline begin marker");
  assert.equal(run.split(INLINE_END).length, 2, "Missing/duplicate inline end marker");
  const [prefix, rest] = run.split(INLINE_BEGIN),
    [inline, suffix] = rest.split(INLINE_END);
  assert.equal(
    hash(prefix),
    historicalWrapperDigest,
    "Unrecognized commands outside source inline recipe",
  );
  assert.equal(suffix, "fi\n", "Unrecognized source wrapper suffix");
  assert.ok(
    inline.startsWith('  unset VIZE_TEST_DISABLE_TSGO\n  cd "$NATIVE_PHASE_SOURCE_ROOT"\n'),
  );
  assert.ok(inline.endsWith("-- --nocapture\n"));
  assert.ok(!inline.includes("VIZE_NATIVE_SOURCE_INLINE_"));
  return { kind: "source-inline", recipe: "set -euo pipefail\n" + inline };
}

const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const sha = (value) => {
  assert.match(value ?? "", /^[0-9a-f]{40}$/u);
  return value;
};
function git(root, ...args) {
  const result = spawnSync("git", args, {
    cwd: root,
    encoding: "utf8",
    timeout: 30_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}
const object = (root, revision, path) => git(root, "show", `${revision}:${path}`);
const tree = (root, revision) => git(root, "rev-parse", `${revision}^{tree}`).trim();
function marker(body, key, optional = false) {
  const prefix = `<!-- ${key}: `;
  const values = body
    .split("\n")
    .filter((line) => line.startsWith(prefix) && line.endsWith(" -->"));
  if (optional && values.length === 0) return null;
  assert.equal(values.length, 1, `Missing/ambiguous ${key}`);
  return values[0].slice(prefix.length, -4);
}
function version(content) {
  const section = content.split("[workspace.package]")[1]?.split("\n[")[0];
  const values = [
    ...(section ?? "").matchAll(/^version = "([0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?)"$/gmu),
  ];
  assert.equal(values.length, 1, "Exact workspace version is required");
  return values[0][1];
}

export function verifyVersionCut(root, cut, source, old, next) {
  assert.equal(version(object(root, cut, "Cargo.toml")), old);
  assert.equal(version(object(root, source, "Cargo.toml")), next);
  assert.notEqual(old, next);
  const entries = git(root, "diff", "--raw", "--no-renames", "--no-abbrev", cut, source)
    .trim()
    .split("\n");
  for (const row of entries) {
    const [metadata, path] = row.split("\t");
    assert.match(
      metadata,
      /^:100644 100644 [0-9a-f]{40} [0-9a-f]{40} M$/u,
      "Only existing metadata file bytes may change",
    );
    const before = object(root, cut, path);
    const expected = rewriteVersionMetadata(path, before, old, next);
    assert.notEqual(expected, before, `Non-version edit: ${path}`);
    assert.equal(object(root, source, path), expected, `Altered generated metadata: ${path}`);
  }
  for (const path of git(root, "ls-tree", "-r", "--name-only", "-z", cut)
    .split("\0")
    .filter(metadataCandidate)) {
    const before = object(root, cut, path),
      expected = rewriteVersionMetadata(path, before, old, next);
    if (before !== expected)
      assert.equal(object(root, source, path), expected, `Omitted generated metadata: ${path}`);
  }
  return entries;
}

function sourceContext(root, env, event) {
  const source = sha(env.SOURCE_SHA),
    workflow = sha(env.GITHUB_WORKFLOW_SHA);
  assert.equal(git(root, "rev-parse", "HEAD").trim(), source);
  assert.equal(env.DRIVER_SHA, source);
  if (env.GITHUB_EVENT_NAME === "schedule") {
    assert.equal(env.GITHUB_REPOSITORY, REPO);
    assert.equal(env.GITHUB_REF, "refs/heads/main");
    assert.equal(env.GITHUB_WORKFLOW_REF, `${REPO}/${WORKFLOW}@refs/heads/main`);
    assert.equal(workflow, source);
    assert.equal(env.GITHUB_SHA, source);
    git(root, "merge-base", "--is-ancestor", source, "refs/remotes/origin/main");
    return { source, workflow, pr: null };
  }
  assert.equal(env.GITHUB_EVENT_NAME, "pull_request");
  assert.match(
    env.GITHUB_WORKFLOW_REF ?? "",
    new RegExp(`^${REPO}/${WORKFLOW}@refs/pull/[0-9]+/merge$`, "u"),
  );
  const pr = event.pull_request;
  assert.equal(pr?.head?.sha, source);
  return { source, workflow, pr };
}

function releaseIdentity(root, env, pr, permission, pending = false) {
  const source = sha(env.SOURCE_SHA);
  assert.equal(env.GITHUB_REPOSITORY, REPO);
  for (const side of [pr.head, pr.base]) assert.equal(side.repo.full_name, REPO);
  assert.equal(pr.base.ref, "main");
  assert.equal(pr.head.sha, source);
  assert.equal(pr.state, "open");
  assert.equal(pr.draft, true);
  assert.equal(pr.merged, false);
  assert.ok(Number.isSafeInteger(pr.number) && pr.number > 0);
  assert.match(pr.user?.login ?? "", /^[A-Za-z0-9-]+$/u);
  assert.ok(
    ["maintain", "admin"].includes(permission?.role_name),
    "Release author requires maintain/admin permission",
  );
  assert.equal(marker(pr.body, "vize-release-pin"), "immutable-v1");
  assert.equal(marker(pr.body, "vize-release-pin-head"), source);
  const cut = sha(marker(pr.body, "vize-release-pin-cut"));
  const old = marker(pr.body, "vize-release-base-version");
  const next = version(object(root, source, "Cargo.toml"));
  assert.equal(pr.head.ref, `release/v${next}`);
  const value = marker(pr.body, "vize-release-integration", pending);
  const integration = value === null ? null : Number(value);
  if (integration !== null)
    assert.ok(Number.isSafeInteger(integration) && integration > 0 && integration !== pr.number);
  assert.equal(git(root, "rev-list", "--parents", "-n", "1", source).trim(), `${source} ${cut}`);
  assert.equal(env.MAIN_SOURCE_SHA, cut);
  git(root, "merge-base", "--is-ancestor", cut, sha(env.MAIN_HEAD_SHA));
  return { source, cut, old, next, integration, number: pr.number, author: pr.user.login };
}

/** Load the finite handshake from the authentic workflow object, never checkout bytes. */
export async function sourcePreparationModule(root, workflow) {
  const bytes = object(
    root,
    sha(workflow),
    ".x/benchmarks/scripts/typechecker-native-source-preparation.mjs",
  );
  return import(`data:text/javascript;base64,${Buffer.from(bytes).toString("base64")}`);
}

export async function awaitReleasePreparation(options, preparationModule) {
  const module = preparationModule ?? (await import("./typechecker-native-source-preparation.mjs"));
  return module.awaitReleasePreparation({
    ...options,
    sourceContext,
    releaseIdentity,
    sha,
    selectSourceRecipe,
  });
}

export function selectSourceRecipe({ root, env, event, permission, pin, parse }) {
  const { source, workflow, pr } = sourceContext(root, env, event);
  const ordinary = {
    schema: 1,
    mode: "current-inline",
    source,
    sourceTree: tree(root, source),
    workflow,
    recipe: null,
  };
  if (!pr || (!pr.head.ref.startsWith("release/v") && !pr.body?.includes("<!-- vize-release-pin:")))
    return ordinary;
  const { cut, old, next, integration } = releaseIdentity(root, env, pr, permission);
  assert.equal(git(root, "rev-list", "--parents", "-n", "1", sha(pin)).trim(), `${pin} ${source}`);
  assert.equal(tree(root, pin), tree(root, source));
  const expectedPin = `Vize immutable release cut\n\nSource-PR: #${pr.number}\nSource-head: ${source}\nSource-cut: ${cut}\nTag: v${next}\nBase-version: ${old}\nIntegration-PR: #${integration}`;
  assert.equal(
    git(root, "cat-file", "-p", pin).split("\n\n").slice(1).join("\n\n").trimEnd(),
    expectedPin,
  );
  const changes = verifyVersionCut(root, cut, source, old, next);
  const bytes = object(root, source, WORKFLOW);
  assert.equal(
    bytes,
    object(root, cut, WORKFLOW),
    "Source native workflow must equal its genuine cut",
  );
  const steps = parse(bytes).jobs["native-phases"].steps.filter((step) => step.name === STEP);
  assert.equal(steps.length, 1);
  const step = steps[0];
  assert.ok(
    [
      "github.event_name == 'pull_request'",
      "github.event_name == 'schedule'",
      "github.event_name == 'schedule' || (github.event_name == 'workflow_dispatch' && inputs.historical_projection_receipt)",
    ].includes(step.if),
    "unrecognized native source campaign condition",
  );
  assert.equal(step.env.VIZE_TEST_REQUIRE_TSGO, "1");
  const declared = declaredSourceRecipe(step.run, (file) => {
    assert.ok(Object.values(sourceFiles).includes(file));
    const entry = git(root, "ls-tree", source, "--", file).trimEnd();
    assert.ok(/^100644 blob [a-f0-9]{40}\t/u.test(entry), "expected a regular source-owned file");
    const bytes = object(root, source, file);
    assert.equal(bytes, object(root, cut, file), file);
    return bytes;
  });
  const executionEnvironment = { ...step.env };
  if (["source-inline", "source-file"].includes(declared.kind)) {
    assert.equal(executionEnvironment.GH_TOKEN, "${{ github.token }}");
    delete executionEnvironment.GH_TOKEN;
  }
  return {
    ...ordinary,
    mode: "immutable-source-step",
    cut,
    cutTree: tree(root, cut),
    pin,
    pinTree: tree(root, pin),
    changes,
    sourceWorkflowSha256: hash(bytes),
    sourceStepSha256: hash(step.run),
    recipeKind: declared.kind,
    ...(declared.kind === "source-file"
      ? { resolver: declared.resolver, resolverSha256: hash(declared.resolver) }
      : {}),
    recipeSha256: hash(declared.recipe),
    recipe: declared.recipe,
    originalEnvironment: step.env,
    executionEnvironment,
    authentication: { pullRequest: pr, permission, pinCommit: git(root, "cat-file", "-p", pin) },
    unavailableCurrentCapture: step.env.VIZE_TSCONFIG_TYPES_CAPTURE
      ? null
      : "tsconfig-types-extends",
  };
}

async function main() {
  const env = process.env,
    root = realpathSync(env.NATIVE_PHASE_SOURCE_ROOT);
  const require = createRequire(join(root, ".x/package.json"));
  const parse = require("yaml").parse;
  const helperPath = ".x/benchmarks/scripts/typechecker-native-source-recipe.mjs";
  const metadataPath = ".x/benchmarks/scripts/typechecker-native-release-metadata.mjs";
  const workflow = sha(env.GITHUB_WORKFLOW_SHA);
  assert.equal(
    readFileSync(fileURLToPath(import.meta.url), "utf8"),
    object(root, workflow, helperPath),
  );
  assert.equal(
    readFileSync(new URL("./typechecker-native-release-metadata.mjs", import.meta.url), "utf8"),
    object(root, workflow, metadataPath),
  );
  assert.equal(
    readFileSync(new URL("../../support/ci/generated-header.ts", import.meta.url), "utf8"),
    object(root, workflow, ".x/support/ci/generated-header.ts"),
  );
  const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8"));
  let selected;
  if (
    event.pull_request?.head.ref.startsWith("release/v") ||
    event.pull_request?.body?.includes("<!-- vize-release-pin:")
  ) {
    const author = event.pull_request.user.login;
    assert.match(author, /^[A-Za-z0-9-]+$/u);
    const api = async (path) => {
      const response = await fetch(`https://api.github.com/repos/${REPO}/${path}`, {
        headers: { Authorization: `Bearer ${env.GH_TOKEN}`, Accept: "application/vnd.github+json" },
        signal: AbortSignal.timeout(30_000),
      });
      assert.equal(response.status, 200, `Release authority could not be authenticated: ${path}`);
      return response.json();
    };
    const permission = await api(`collaborators/${author}/permission`);
    const pinRef = `refs/heads/release-pin/v${version(object(root, env.SOURCE_SHA, "Cargo.toml"))}`;
    const sourceRef = `refs/heads/${event.pull_request.head.ref}`;
    const remote = (ref) => {
      const rows = git(root, "ls-remote", "--refs", "origin", ref)
        .trim()
        .split("\n")
        .filter(Boolean);
      if (rows.length === 0) return null;
      assert.equal(rows.length, 1, "Ambiguous immutable release ref");
      const [oid, name] = rows[0].split("\t");
      assert.equal(name, ref);
      return sha(oid);
    };
    selected = await awaitReleasePreparation(
      {
        root,
        env,
        event,
        permission,
        parse,
        observe: async () => ({
          pullRequest: await api(`pulls/${event.pull_request.number}`),
          source: remote(sourceRef),
          pin: remote(pinRef),
        }),
        loadPin: async (pin) => {
          git(root, "fetch", "--no-tags", "--no-write-fetch-head", "origin", pin);
          assert.equal(remote(pinRef), pin, "Immutable pin changed during fetch");
          assert.equal(
            remote(sourceRef),
            env.SOURCE_SHA,
            "Immutable source branch changed during fetch",
          );
          return pin;
        },
      },
      await sourcePreparationModule(root, workflow),
    );
  } else {
    selected = selectSourceRecipe({ root, env, event, parse });
  }
  if (selected.recipe !== null) {
    for (const [key, value] of Object.entries(selected.executionEnvironment)) {
      assert.equal(typeof value, "string", `Unrecognized original environment ${key}`);
      const expected = value.replaceAll("${{ runner.temp }}", env.RUNNER_TEMP);
      assert.ok(!expected.includes("${{"), `Unresolved original environment ${key}`);
      assert.equal(env[key], expected, `Original native environment changed: ${key}`);
    }
  }
  const recipePath =
    selected.recipe === null ? "" : join(env.RUNNER_TEMP, "native-source-recipe.sh");
  if (selected.recipeKind === "source-file") {
    const directory = join(env.RUNNER_TEMP, "native-source-files");
    mkdirSync(directory);
    writeFileSync(join(directory, "resolve-native-binary.ts"), selected.resolver, { flag: "wx" });
  }
  if (recipePath) writeFileSync(recipePath, selected.recipe, { flag: "wx" });
  writeFileSync(
    join(env.RUNNER_TEMP, "native-source-recipe.json"),
    JSON.stringify(selected, null, 2) + "\n",
  );
  process.stdout.write(recipePath);
}
if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
)
  await main();
