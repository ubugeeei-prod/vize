// Compare both native providers against one fresh public consumer (#14946).
import assert from "node:assert/strict";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { checkEditor } from "./editor.ts";

const version = process.env.VIZE_CONSUMER_VERSION;
assert.ok(version && /^\d+\.\d+\.\d+$/u.test(version));
const root = path.join(process.env.RUNNER_TEMP!, "checker-consumers");
mkdirSync(root);
const out = path.join(root, "evidence");
mkdirSync(out);
const save = (name: string, value: unknown) =>
  writeFileSync(path.join(out, name + ".json"), JSON.stringify(value, null, 2) + "\n");
const digest = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");
const windows = process.platform === "win32";
const sdk = `@typescript/typescript-${process.platform}-${process.arch}`;
const packages = { baseline: "7.0.2", candidate: "7.1.2" };
const manifest = {
  private: true,
  type: "module",
  dependencies: {
    vize: version,
    vue: "3.5.35",
    "@types/node": "24.10.1",
    baseline: `npm:${sdk}@${packages.baseline}`,
    candidate: `npm:${sdk}@${packages.candidate}`,
  },
};
writeFileSync(path.join(root, "package.json"), JSON.stringify(manifest));
const install = spawnSync("npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund"], {
  cwd: root,
  shell: windows,
  encoding: "utf8",
});
save("install", { status: install.status, stdout: install.stdout, stderr: install.stderr });
assert.ifError(install.error);
assert.equal(install.status, 0, install.stderr);
cpSync(path.join(root, "package-lock.json"), path.join(out, "package-lock.json"));
const cli = path.join(root, "node_modules/vize/bin/vize");
assert.equal(
  execFileSync(process.execPath, [cli, "--version"], { cwd: root, encoding: "utf8" })
    .trim()
    .split(" ")
    .at(-1),
  version,
);
const source = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const project = path.join(root, "project");
mkdirSync(project);
const options = {
  strict: true,
  target: "ESNext",
  module: "ESNext",
  moduleResolution: "Bundler",
  noEmit: true,
  skipLibCheck: true,
  types: [],
};
writeFileSync(
  path.join(project, "tsconfig.json"),
  JSON.stringify({ compilerOptions: options, include: ["*.ts", "*.vue"] }),
);
const file = path.join(project, "Entry.vue");
const script = "export async function save(): Promise<void> {}\nsave();\n";
writeFileSync(path.join(project, "entry.ts"), script);
const valid = '<script setup lang="ts">\n' + script + "</script>\n";
const broken = valid.replace("export async", 'const control: number = "bad";\nexport async');
save("fixture", {
  source,
  version,
  node: process.version,
  sdk,
  options,
  script,
  valid,
  broken,
  cliSha256: digest(cli),
});
const check = ["check", "Entry.vue", "--no-config", "--format", "json"];
function invoke(name: string, args: string[], runtime: string, expected: number) {
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd: project,
    encoding: "utf8",
    env: { ...process.env, CORSA_PATH: runtime },
  });
  save(name, {
    args,
    runtime,
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
  });
  assert.ifError(result.error);
  assert.equal(result.status, expected, result.stderr);
  return result;
}
writeFileSync(file, valid);
assert.match(
  invoke("absent", check, path.join(root, "absent"), 1).stderr,
  /Configured Corsa executable does not exist/u,
);
await checkEditor(cli, file, path.join(root, "absent"), false, (packet) =>
  save("absent-editor", packet),
);
if (process.platform === "linux") {
  for (const name of ["src", "scripts", "tsconfig.json"])
    cpSync(path.join("ui/core", name), path.join(root, name), { recursive: true });
}
for (const [role, expected] of Object.entries(packages)) {
  const pkg = path.join(root, "node_modules", role);
  const metadata = JSON.parse(readFileSync(path.join(pkg, "package.json"), "utf8"));
  assert.equal(metadata.name, sdk);
  assert.equal(metadata.version, expected);
  const runtime = path.join(pkg, "lib", windows ? "tsc.exe" : "tsc");
  assert.equal(
    execFileSync(runtime, ["--version"], { encoding: "utf8" }).trim(),
    "Version " + expected,
  );
  save(role, {
    sdk,
    expected,
    runtime,
    sha256: digest(runtime),
    stdlib: digest(path.join(pkg, "lib", "lib.es5.d.ts")),
  });
  await checkEditor(cli, file, runtime, true, (packet) => save(role + "-editor", packet));
  const lint = invoke(
    role + "-lint",
    [
      "lint",
      "--no-config",
      "--preset",
      "all",
      "--type-aware",
      "--format",
      "json",
      "entry.ts",
      "Entry.vue",
    ],
    runtime,
    1,
  );
  type FileResult = {
    file: string;
    messages: {
      ruleId: string;
      line: number;
      column: number;
      endLine: number;
      endColumn: number;
      severity: number;
    }[];
  };
  const files = JSON.parse(lint.stdout) as FileResult[];
  const actual = files.flatMap((row) =>
    row.messages
      .filter((m) => m.ruleId === "type/no-floating-promises")
      .map((m) => [row.file, m.line, m.column, m.endLine, m.endColumn, m.severity]),
  );
  assert.deepEqual(actual, [
    ["Entry.vue", 3, 1, 3, 7, 1],
    ["entry.ts", 2, 1, 2, 7, 1],
  ]);
  for (const [phase, text] of [
    ["clean", valid],
    ["broken", broken],
    ["repair", valid],
  ] as const) {
    writeFileSync(file, text);
    const failure = phase === "broken";
    const result = invoke(role + "-" + phase, check, runtime, failure ? 1 : 0);
    assert.deepEqual(JSON.parse(result.stdout).files, [
      {
        file: "Entry.vue",
        diagnostics: failure
          ? ["error:2:7 [TS2322] Type 'string' is not assignable to type 'number'."]
          : [],
      },
    ]);
  }
  if (process.platform === "linux") {
    const expectedFiles = readdirSync(path.join(root, "src"), { recursive: true, encoding: "utf8" })
      .filter((name) => name.endsWith(".vue") && !name.split("/").includes("examples"))
      .map((name) => "src/" + name)
      .sort();
    assert.ok(expectedFiles.length > 0);
    const shards = await Promise.all(
      Array.from({ length: 8 }, async (_, index) => {
        const ui = await promisify(execFile)(process.execPath, ["scripts/lint-sfc.ts", "src"], {
          cwd: root,
          encoding: "utf8",
          env: {
            ...process.env,
            VIZE_UI_CORSA_PATH: runtime,
            VIZE_UI_SFC_LINT_SHARD: `${index}/8`,
          },
          maxBuffer: 32 * 1024 * 1024,
        });
        save(role + "-ui-" + index, ui);
        return JSON.parse(ui.stdout) as { filename: string; diagnostics: unknown[] }[];
      }),
    );
    const rows = shards.flat();
    assert.deepEqual(rows.map((row) => row.filename).sort(), expectedFiles);
    for (const row of rows) assert.deepEqual(row.diagnostics, [], row.filename);
    console.log(role, rows.length, "UI files checked");
  }
}
