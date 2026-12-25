import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { test } from "vite-plus/test";

import { parseJsonc } from "../src/init/jsonc.ts";
import { turboTaskDefinitions } from "../src/init/turbo-tasks.ts";

import { manifest, read, runInit, temporaryProject, write, writeManifest } from "./init-support.ts";

const ROOT_TURBO = `{
  "$schema": "https://turborepo.dev/schema.json",
  // Builds feed every downstream task.
  "tasks": {
    "build": {
      "dependsOn": ["^build"],
      "outputs": ["dist/**"]
    } // keep this comment
  }
}
`;

const TYPECHECK_ONLY = [
  "--yes",
  "--no-lint",
  "--no-bundler",
  "--no-fmt",
  "--typecheck",
  "--no-editor",
  "--no-install",
] as const;

/** A git repository with a pnpm workspace root and one Vue package; returns both. */
function turboWorkspace(
  name: string,
  rootFiles: Readonly<Record<string, string>> = { "turbo.json": ROOT_TURBO },
): { workspace: string; app: string } {
  const workspace = temporaryProject(name);
  fs.mkdirSync(path.join(workspace, ".git"));
  writeManifest(
    workspace,
    manifest({ name: "workspace-root", devDependencies: { turbo: "^2.11.0" } }),
  );
  write(workspace, "pnpm-workspace.yaml", 'packages:\n  - "packages/*"\n');
  for (const [filename, source] of Object.entries(rootFiles)) {
    write(workspace, filename, source);
  }
  const app = path.join(workspace, "packages", "app");
  writeManifest(app, manifest({ name: "app", devDependencies: { vue: "^3.5.0" } }));
  write(app, "tsconfig.json", "{}\n");
  write(app, "src/App.vue", "<template><div /></template>\n");
  return { workspace, app };
}

function turboTasks(workspace: string): Record<string, unknown> {
  return (parseJsonc(read(workspace, "turbo.json")) as { tasks: Record<string, unknown> }).tasks;
}

test("a package in a Turborepo gets the Vize tasks in the root turbo.json", async () => {
  const { workspace, app } = turboWorkspace("turbo-merge");

  const result = await runInit(app, TYPECHECK_ONLY);

  assert.match(result.output, /\n {2}turborepo: {7}\.\.\/\.\.\/turbo\.json\n/);
  const turbo = result.plan?.features.find((feature) => feature.id === "turbo");
  assert.equal(turbo?.outcome, "configured");
  assert.deepEqual(result.written, ["package.json", "../../turbo.json", ".gitignore"]);
  const source = read(workspace, "turbo.json");
  assert.ok(source.startsWith(ROOT_TURBO.slice(0, ROOT_TURBO.indexOf("} // keep"))));
  assert.match(source, /\/\/ Builds feed every downstream task\.\n/);
  assert.match(source, /} \/\/ keep this comment,?\n|},? \/\/ keep this comment\n/);
  assert.deepEqual(turboTasks(workspace), {
    build: { dependsOn: ["^build"], outputs: ["dist/**"] },
    ...JSON.parse(JSON.stringify(turboTaskDefinitions())),
  });
  assert.equal(read(app, ".gitignore"), ".vize/\n");
});

test("a second run leaves turbo.json and .gitignore unchanged", async () => {
  const { app } = turboWorkspace("turbo-idempotent");
  await runInit(app, TYPECHECK_ONLY);

  const second = await runInit(app, TYPECHECK_ONLY);

  assert.deepEqual(second.written, []);
  assert.equal(
    second.plan?.features.find((feature) => feature.id === "turbo")?.outcome,
    "unchanged",
  );
});

test("a task the user already defined is never rewritten", async () => {
  const custom = `{\n\t"tasks": {\n\t\t"vize:check": { "dependsOn": ["^build"] },\n\t}\n}\n`;
  const { workspace, app } = turboWorkspace("turbo-user-task", { "turbo.json": custom });

  const result = await runInit(app, TYPECHECK_ONLY);

  assert.match(
    result.plan?.features.find((feature) => feature.id === "turbo")?.detail ?? "",
    /^adds transit, vize:lint, vize:fmt, vize:fmt:fix to /,
  );
  const tasks = turboTasks(workspace);
  assert.deepEqual(tasks["vize:check"], { dependsOn: ["^build"] });
  assert.match(
    read(workspace, "turbo.json"),
    /^\t\t"transit": \{\n\t\t\t"dependsOn": \["\^transit"\],\n/mu,
  );
});

test("a Turborepo 1.x pipeline config is blocked with the snippet", async () => {
  const legacy = `{\n  "pipeline": { "build": {} }\n}\n`;
  const { workspace, app } = turboWorkspace("turbo-pipeline", { "turbo.json": legacy });

  const result = await runInit(app, TYPECHECK_ONLY);

  assert.match(result.output, /turbo: NOT configured — .*`pipeline` key/);
  assert.match(result.output, /"vize:check": \{/);
  assert.equal(read(workspace, "turbo.json"), legacy);
});

test("without turbo.json the feature is off by default and --turbo creates one at the root", async () => {
  const { workspace, app } = turboWorkspace("turbo-create", {});

  const detected = await runInit(app, [...TYPECHECK_ONLY, "--dry-run"]);
  assert.equal(
    detected.plan?.features.find((feature) => feature.id === "turbo")?.outcome,
    "skipped",
  );

  const created = await runInit(app, [...TYPECHECK_ONLY, "--turbo"]);
  assert.ok(created.written.includes("../../turbo.json"));
  assert.deepEqual(turboTasks(workspace), JSON.parse(JSON.stringify(turboTaskDefinitions())));
});

test("a workspace that pins Turborepo before 2.5 gets no $TURBO_ROOT$ input", async () => {
  const { workspace, app } = turboWorkspace("turbo-old");
  writeManifest(
    workspace,
    manifest({ name: "workspace-root", devDependencies: { turbo: "2.4.4" } }),
  );

  await runInit(app, TYPECHECK_ONLY);

  assert.doesNotMatch(read(workspace, "turbo.json"), /\$TURBO_ROOT\$/);
});

test("a dry run lists the turbo.json and .gitignore edits without writing", async () => {
  const { workspace, app } = turboWorkspace("turbo-dry-run");

  const result = await runInit(app, [...TYPECHECK_ONLY, "--dry-run"]);

  assert.deepEqual(result.written, []);
  assert.match(result.output, /\[vize init\] would update \.\.\/\.\.\/turbo\.json\n/);
  assert.match(result.output, /\[vize init\] would create \.gitignore\n/u);
  assert.match(result.output, /\n {2}turbo {5}configured adds transit, vize:check/);
  assert.equal(read(workspace, "turbo.json"), ROOT_TURBO);
});

test("a workspace root without a Vue app is not configured as an app", async () => {
  const { workspace } = turboWorkspace("turbo-root");
  const rootManifest = read(workspace, "package.json");

  const result = await runInit(workspace, ["--yes", "--lint", "--typecheck", "--no-install"]);

  assert.match(result.output, /is a workspace root without a Vue app\./);
  assert.match(result.output, /run `vize init` in each Vue package/);
  for (const id of ["lint", "bundler", "fmt", "typecheck"]) {
    const feature = result.plan?.features.find((entry) => entry.id === id);
    assert.equal(feature?.outcome, "skipped", id);
    assert.match(feature?.detail ?? "", /workspace root/, id);
  }
  assert.equal(read(workspace, "package.json"), rootManifest);
  assert.ok(!fs.existsSync(path.join(workspace, "tsconfig.json")));
  assert.deepEqual(result.commands, []);
  assert.deepEqual(result.written.sort(), [".gitignore", ".vscode/extensions.json", "turbo.json"]);
});

test("a workspace root that is also a Vue app keeps the app features", async () => {
  const { workspace } = turboWorkspace("turbo-root-app");
  write(workspace, "src/App.vue", "<template><div /></template>\n");

  const result = await runInit(workspace, [...TYPECHECK_ONLY, "--dry-run"]);

  assert.doesNotMatch(result.output, /workspace root without a Vue app/);
  assert.equal(
    result.plan?.features.find((feature) => feature.id === "typecheck")?.outcome,
    "configured",
  );
});

test("the entry goes into the nearest existing .gitignore", async () => {
  const { workspace, app } = turboWorkspace("gitignore-nearest", { ".gitignore": "node_modules" });

  const result = await runInit(app, [...TYPECHECK_ONLY, "--no-turbo"]);

  assert.ok(result.written.includes("../../.gitignore"));
  assert.equal(read(workspace, ".gitignore"), "node_modules\n.vize/\n");
});

test(".vize/ ignored anywhere up to the repository root counts", async () => {
  const { workspace, app } = turboWorkspace("gitignore-root", {
    ".gitignore": "node_modules\n.vize\n",
  });

  const result = await runInit(app, [...TYPECHECK_ONLY, "--no-turbo"]);

  assert.ok(!result.written.some((filename) => filename.endsWith(".gitignore")));
  assert.equal(read(workspace, ".gitignore"), "node_modules\n.vize\n");
});

test("an anchored /.vize/ rule at the repository root does not cover a package", async () => {
  const { workspace, app } = turboWorkspace("gitignore-anchored", { ".gitignore": "/.vize/" });

  await runInit(app, [...TYPECHECK_ONLY, "--no-turbo"]);

  assert.equal(read(workspace, ".gitignore"), "/.vize/\n.vize/\n");
});
