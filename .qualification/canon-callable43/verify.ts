import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  binding,
  driver,
  executionAdmission,
  identity,
  json,
  loadPlan,
  save,
  text,
  type Image,
  type Binary,
} from "./plan.ts";
import { admitProviders, quarantineProviders } from "./providers.ts";

const [mode, evidence] = process.argv.slice(2);
assert(evidence && path.isAbsolute(evidence));
const root = fs.realpathSync(process.cwd()),
  p = loadPlan();
executionAdmission(p);
if (mode === "quarantine") {
  quarantineProviders(root, evidence, "before");
} else {
  const envKeys = [
    "GITHUB_SHA",
    "GITHUB_WORKFLOW_SHA",
    "GITHUB_WORKFLOW_REF",
    "GITHUB_RUN_ID",
    "GITHUB_RUN_ATTEMPT",
    "GITHUB_WORKSPACE",
    "VIZE_TEST_REQUIRE_TSGO",
    "VIZE_TEST_DISABLE_TSGO",
    "INSTA_UPDATE",
    "INSTA_FORCE_PASS",
    "UPDATE_SNAPSHOTS",
    "NEXTEST_PROFILE",
    "CORSA_PATH",
    "CARGO_TARGET_DIR",
    "CARGO_BUILD_JOBS",
    "RUST_TEST_THREADS",
    "RUSTFLAGS",
    "CARGO_ENCODED_RUSTFLAGS",
  ];
  assert.equal(process.env.VIZE_TEST_REQUIRE_TSGO, "1");
  assert(!Object.hasOwn(process.env, "VIZE_TEST_DISABLE_TSGO"));
  assert.equal(process.env.INSTA_UPDATE, "new");
  assert.equal(process.env.INSTA_FORCE_PASS, "0");
  assert(
    !Object.keys(process.env).some((key) => /^CARGO_PROFILE_/.test(key)),
    "normal ci profile required",
  );
  assert.equal(process.env.GITHUB_WORKSPACE, root);
  assert(!Object.hasOwn(process.env, "CARGO_MANIFEST_DIR"), "Cargo owns build manifest context");
  const rawGit: Record<string, ReturnType<typeof identity>> = {};
  for (const [label, argv] of [
    ["head-tree", ["rev-parse", "HEAD", "HEAD^{tree}"]],
    ["status", ["status", "--porcelain", "--untracked-files=no"]],
    ["diff", ["diff", "--no-ext-diff", "--binary", "HEAD", "--"]],
    ["index", ["ls-files", "--stage", "-z"]],
  ] as const) {
    const file = path.join(evidence, `${mode}.git-${label}.raw`);
    const bytes = execFileSync("git", [...argv], { cwd: root, maxBuffer: 64 * 1024 * 1024 });
    fs.writeFileSync(file, bytes, { flag: "wx" });
    rawGit[label] = identity(file);
  }
  assert.equal(
    text(path.join(evidence, `${mode}.git-head-tree.raw`)),
    `${p.productSource.sha}\n${p.productSource.tree}\n`,
  );
  assert.equal(text(path.join(evidence, `${mode}.git-status.raw`)), "");
  assert.equal(text(path.join(evidence, `${mode}.git-diff.raw`)), "");
  const actualLocks = execFileSync(
    "git",
    [
      "ls-files",
      "--",
      "Cargo.lock",
      ":(glob)**/Cargo.lock",
      "pnpm-lock.yaml",
      ":(glob)**/pnpm-lock.yaml",
      "pnpm-workspace.yaml",
      ":(glob)**/pnpm-workspace.yaml",
    ],
    { encoding: "utf8" },
  )
    .trim()
    .split("\n")
    .sort();
  assert.deepEqual(actualLocks, [...p.sourceCustody.allTrackedLockPaths].sort());
  const images = new Map<string, Image>();
  for (const image of [
    ...p.sourceCustody.authorityImages,
    ...p.sourceCustody.runtimeInputPins,
    ...p.sourceCustody.allOwnerSources,
    ...p.sourceCustody.formalOutputs,
    ...p.sourceCustody.formalCompanions,
    ...p.sdkSeparatePlan.owners.map((o) => ({ path: o.source, sha256: o.sourceSha256 })),
  ]) {
    const old = images.get(image.path);
    assert(!old || old.sha256 === image.sha256);
    images.set(image.path, image);
  }
  const retained: Record<string, ReturnType<typeof identity>> = {};
  for (const [file, expected] of images) {
    const actual = identity(path.join(root, file));
    assert.equal(actual.sha256, expected.sha256, file);
    if (expected.bytes !== undefined) assert.equal(actual.bytes, expected.bytes, file);
    const destination = path.join(evidence, "source-images", mode!, file);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(path.join(root, file), destination, fs.constants.COPYFILE_EXCL);
    assert.deepEqual(identity(destination), actual);
    retained[file] = actual;
  }
  const source = {
    root,
    product: p.productSource,
    eventSha: process.env.GITHUB_SHA,
    workflowFileSha: process.env.GITHUB_WORKFLOW_SHA,
    workflowRef: binding.workflowRef,
    stagedDriverSha: text(path.join(driver, "staged-driver.sha")).trim(),
    environment: Object.fromEntries(envKeys.map((k) => [k, process.env[k] ?? null])),
    rawGit,
    images: retained,
  };
  const providers = () => {
    const actual = admitProviders(root, evidence, mode!);
    assert.equal(
      process.env.CORSA_PATH,
      path.join(root, "node_modules/@typescript/typescript-linux-x64/lib/tsc"),
    );
    const tools = Object.fromEntries(
      ["rustc", "cargo", "cargo-nextest"].map((tool) => {
        const physical = fs.realpathSync(
          execFileSync("which", [tool], { encoding: "utf8" }).trim(),
        );
        return [physical, { ...identity(physical), mode: fs.lstatSync(physical).mode }];
      }),
    );
    return { ...actual, files: { ...actual.files, ...tools } };
  };

  if (mode === "admission") save(path.join(evidence, "source-admission.json"), source);
  else if (mode === "before" || mode === "after") {
    const provider = providers();
    for (const [name, expected] of [
      ["rustc", /^rustc 1\.100\.0 /],
      ["cargo", /^cargo 1\.100\.0 /],
      ["nextest", /^cargo-nextest 0\.9\.146(?: |$)/],
      ["corsa", /^Version 7\.0\.2$/],
    ] as const)
      assert.match(text(path.join(evidence, `${name}.stdout`)).trim(), expected);
    const state = { source, provider };
    save(path.join(evidence, `source-${mode}.json`), state);
    assert.deepEqual(source, json(path.join(evidence, "source-admission.json")));
    if (mode === "after") {
      assert.deepEqual(state, json(path.join(evidence, "source-before.json")));
      const selectedFile = path.join(evidence, "selected.json");
      if (fs.existsSync(selectedFile)) {
        const rows = json(selectedFile) as Record<string, Binary>;
        for (const row of Object.values(rows)) assert.deepEqual(identity(row.binary), row.identity);
        const metadata = json(path.join(evidence, "metadata-before.json")) as Record<
          string,
          ReturnType<typeof identity>
        >;
        for (const [file, expected] of Object.entries(metadata))
          assert.deepEqual(identity(file), expected);
        const expected = process.env.VIZE_CALLABLE43_LANE === "sdk7" ? 1 : 5;
        save(path.join(evidence, "binary-custody.json"), {
          observed: true,
          unchanged: true,
          completeInventory: Object.keys(rows).length === expected,
          rows,
          metadata,
        });
      } else
        save(path.join(evidence, "binary-custody.json"), {
          observed: false,
          incomplete: true,
          reason: "build or inventory did not finish",
        });
    }
  } else throw new Error("unknown custody phase");
}
