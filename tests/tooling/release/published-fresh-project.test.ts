import { readAutomationPrograms } from "../support/automation-source.ts";
import { nodeNpmProvider } from "../support/node-npm-provider.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { parse } from "yaml";

import {
  expectedNativePackage,
  isKnownWindowsConfigRegression,
} from "../../../tools/support/release/verify_published/fresh_project.ts";
import {
  MANAGER_PACKAGES,
  packageManagers,
  renderedRoot,
} from "../../../tools/support/release/verify_published/package_managers.ts";
import { projectKinds } from "../../../tools/support/release/verify_published/package_manager_projects.ts";
import { readRepoFile } from "../support/github-workflows.ts";

type Step = {
  env?: Record<string, string>;
  if?: string;
  name?: string;
  run?: string;
  uses?: string;
  with?: Record<string, unknown>;
};
type Job = {
  needs?: string | string[];
  "runs-on"?: string;
  steps?: Step[];
  strategy?: { matrix?: { include?: Array<Record<string, string>> } };
  uses?: string;
  with?: Record<string, string>;
};

const published = parse(
  readAutomationPrograms(".github", "workflows", "published-fresh-project.yml"),
) as {
  on: {
    pull_request: { paths: string[] };
    workflow_call: { inputs: Record<string, { required?: boolean }> };
    workflow_dispatch: { inputs: Record<string, unknown> };
  };
  jobs: Record<string, Job>;
};
const releaseVerify = parse(
  readAutomationPrograms(".github", "workflows", "release-verify.yml"),
) as {
  jobs: Record<string, Job>;
};
const verifier = readRepoFile(
  "tools",
  "support",
  "release",
  "verify_published",
  "fresh_project.ts",
);

test("public native selection names every supported package family", () => {
  assert.equal(expectedNativePackage("darwin", "x64"), "@vizejs/native-darwin-x64");
  assert.equal(expectedNativePackage("darwin", "arm64"), "@vizejs/native-darwin-arm64");
  assert.equal(expectedNativePackage("win32", "x64"), "@vizejs/native-win32-x64-msvc");
  assert.equal(expectedNativePackage("win32", "arm64"), "@vizejs/native-win32-arm64-msvc");
  assert.equal(expectedNativePackage("linux", "x64", "gnu"), "@vizejs/native-linux-x64-gnu");
  assert.equal(expectedNativePackage("linux", "arm64", "musl"), "@vizejs/native-linux-arm64-musl");
});

test("the public verifier starts npm without Windows command-shell ambiguity", () => {
  assert.match(verifier, /node_modules", "npm", "bin", "npm-cli\.js/u);
  assert.match(verifier, /command\(label, process\.execPath, \[cli, \.\.\.args\], cwd\)/u);
  assert.doesNotMatch(verifier, /npm\.cmd/u);
  assert.match(verifier, /failure: error instanceof Error/u);
  assert.match(verifier, /isReleaseVersion\(version\)/u);
});

test("only the exact historical Windows JavaScript-config regression is admitted", () => {
  const failure =
    "generated clean check exited 2\nstderr:\nError: failed to parse C:\\project\\vite.config.ts: unterminated import in the product runtime";
  for (const version of ["0.773.0", "0.777.0", "0.781.0"])
    assert.equal(isKnownWindowsConfigRegression(version, failure, "win32"), true);
  for (const version of ["0.772.0", "0.782.0", "1.773.0"])
    assert.equal(isKnownWindowsConfigRegression(version, failure, "win32"), false);
  assert.equal(isKnownWindowsConfigRegression("0.781.0", failure, "linux"), false);
  assert.equal(
    isKnownWindowsConfigRegression(
      "0.781.0",
      failure.replace("unterminated import", "unreadable import"),
      "win32",
    ),
    false,
  );
  assert.equal(
    isKnownWindowsConfigRegression("0.781.0", failure.replace("exited 2", "exited 1"), "win32"),
    false,
  );
});

test("published fresh projects run from exact public versions on every release host", () => {
  assert.ok(published.on.pull_request.paths.includes(".github/workflows/release-verify.yml"));
  assert.ok(
    published.on.pull_request.paths.includes(
      "tools/support/release/verify_published/fresh_project_fixture.ts",
    ),
  );
  assert.equal(published.on.workflow_call.inputs.version?.required, true);
  assert.equal(published.on.workflow_call.inputs.source_ref?.required, true);
  assert.ok("version" in published.on.workflow_dispatch.inputs);

  const standard = published.jobs["public-hosts"]!;
  assert.equal(standard.needs, "resolve");
  assert.deepEqual(
    standard.strategy?.matrix?.include?.map(({ platform }) => platform),
    [
      "linux-x64-gnu",
      "linux-arm64-gnu",
      "darwin-x64",
      "darwin-arm64",
      "win32-x64-msvc",
      "win32-arm64-msvc",
    ],
  );
  const serialized = JSON.stringify(standard.steps);
  assert.match(serialized, /verify_published\/fresh_project\.ts/);
  assert.match(serialized, /needs\.resolve\.outputs\.version/);
  assert.match(serialized, /published-fresh-project-\$\{\{ matrix\.platform \}\}/);

  const musl = published.jobs["public-musl"]!;
  assert.deepEqual(
    musl.strategy?.matrix?.include?.map(({ platform }) => platform),
    ["linux-x64-musl", "linux-arm64-musl"],
  );
  const alpine = musl.steps?.find((step) => step.name?.includes("Alpine"))?.run ?? "";
  assert.match(alpine, /node:24-alpine@sha256:[0-9a-f]{64}/u);
  assert.match(alpine, /\$GITHUB_WORKSPACE:\/work:ro/u);
  assert.match(alpine, /VIZE_PUBLISHED_FRESH_EVIDENCE=\/evidence\/receipt\.json/u);
});

test("every package manager builds both fresh consumers on every desktop host", (t) => {
  const job = published.jobs["public-package-managers"]!;
  assert.equal(job.needs, "resolve");
  assert.deepEqual(
    job.strategy?.matrix?.include?.map(({ platform }) => platform),
    ["linux-x64-gnu", "darwin-arm64", "win32-x64-msvc"],
  );
  const campaign = job.steps?.find((step) => step.run?.includes("package_managers.ts"));
  // No manager filter: one job covers the whole list on its host.
  assert.equal(
    campaign?.run,
    'node tools/support/release/verify_published/package_managers.ts "${{ needs.resolve.outputs.version }}"',
  );
  for (const input of ["package_managers.ts", "package_manager_projects.ts"])
    assert.ok(
      published.on.pull_request.paths.includes(`tools/support/release/verify_published/${input}`),
    );
  const provider = nodeNpmProvider(t);
  const managers = packageManagers("/tools", provider.node);
  assert.deepEqual(
    managers.map(({ name }) => name),
    ["npm", "pnpm", "yarn", "bun"],
  );
  const matrix = JSON.parse(readRepoFile("docs", "release", "v1-supported-matrix.json")) as {
    environments: { packageManagers: { id: string; qualifiedVersion: string; lockfile: string }[] };
  };
  // `vp` installs through pnpm and npm ships with Node.js.
  const qualified = matrix.environments.packageManagers.filter(({ id }) => id !== "vp");
  assert.deepEqual(
    Object.fromEntries(managers.map(({ name, lockfile }) => [name, lockfile])),
    Object.fromEntries(qualified.map(({ id, lockfile }) => [id, lockfile])),
  );
  assert.deepEqual(
    {
      bun: `bun@${MANAGER_PACKAGES.bun}`,
      npm: "bundled-with-qualified-node",
      pnpm: `pnpm@${MANAGER_PACKAGES.pnpm}`,
      yarn: `yarn@${MANAGER_PACKAGES["@yarnpkg/cli-dist"]}`,
    },
    Object.fromEntries(qualified.map(({ id, qualifiedVersion }) => [id, qualifiedVersion])),
  );
  assert.deepEqual(
    projectKinds.map(({ name }) => name),
    ["vite", "nuxt"],
  );
  for (const kind of projectKinds) {
    const manifest = JSON.parse(kind.files("1.2.3")["package.json"]!) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const dependencies = { ...manifest.dependencies, ...manifest.devDependencies };
    assert.deepEqual(
      kind.packages.map((name) => dependencies[name]),
      kind.packages.map(() => "1.2.3"),
    );
  }
});

test("rendered consumers compare whole output without their path-dependent scope id", () => {
  assert.equal(
    renderedRoot(
      '<body><main data-v-0a1b2c3d><i class="item" data-v-0a1b2c3d="">x</i></main></body>',
    ),
    '<main><i class="item">x</i></main>',
  );
  assert.equal(renderedRoot("<p>no root</p>"), undefined);
});

test("release verification calls the public host matrix after npm propagation", () => {
  const job = releaseVerify.jobs["verify-fresh-projects"]!;
  assert.equal(job.needs, "verify-npm");
  assert.equal(job.uses, "./.github/workflows/published-fresh-project.yml");
  assert.deepEqual(job.with, {
    version: "${{ inputs.version }}",
    // A newly added verifier need not exist in the release tag.
    source_ref: "${{ github.workflow_sha }}",
  });
  const windows = releaseVerify.jobs["verify-windows-js-config"]!;
  assert.equal(windows.needs, "verify-npm");
  assert.equal(windows["runs-on"], "windows-2025");
  const command = windows.steps?.find((step) =>
    step.run?.includes("windows-js-config-public.test.ts"),
  );
  assert.equal(command?.env?.VIZE_PUBLIC_VERSION, "${{ inputs.version }}");
});

test("reported regressions qualify the exact release after publication and retain receipts", () => {
  const steps = published.jobs["public-hosts"]!.steps!;
  const receipt = steps.findIndex(
    (step) => step.name === "Retain the public fresh-project receipt",
  );
  assert.ok(receipt > 0);
  assert.equal(steps[receipt]!.if, "always()");
  assert.equal(steps[receipt]!.with?.path, "${{ runner.temp }}/published-fresh-project");
  for (const [script, guard, evidence, filename] of [
    [
      "component_augmentation",
      `github.event_name != 'pull_request' && contains(fromJSON('["linux-x64-gnu","darwin-arm64","win32-x64-msvc"]'), matrix.platform)`,
      "VIZE_PUBLISHED_AUGMENTATION_EVIDENCE",
      "component-augmentation",
    ],
    [
      "nuxt_declarations",
      "github.event_name != 'pull_request' && matrix.platform == 'linux-x64-gnu'",
      "VIZE_PUBLISHED_NUXT_DECLARATIONS_EVIDENCE",
      "nuxt-declarations",
    ],
  ]) {
    const run = `node tools/support/release/verify_published/${script}.ts "\${{ needs.resolve.outputs.version }}"`;
    const matches = steps.filter((step) => step.run === run);
    assert.equal(matches.length, 1);
    assert.equal(matches[0]!.if, guard);
    assert.deepEqual(matches[0]!.env, {
      [evidence!]: `\${{ runner.temp }}/published-fresh-project/${filename}.json`,
    });
    assert.ok(steps.indexOf(matches[0]!) < receipt);
  }
});
