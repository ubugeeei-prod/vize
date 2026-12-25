import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

import { generationAndCliTasks } from "../../.x/config/vite-plus/tasks/generation-cli.ts";
import { repoRoot, runToolCommand } from "./_helpers/tool-commands.ts";

const root = repoRoot;

type TaskShape = {
  command: string;
};

function runWorkspaceBinary(name: string, args: string[], cwd = root): SpawnSyncReturns<string> {
  return spawnSync(process.platform === "win32" ? "pnpm.cmd" : "pnpm", ["exec", name, ...args], {
    cwd,
    encoding: "utf8",
  });
}

/**
 * `pkl` is declared by `cli/npm/vize`, so pnpm links its bin only into that package.
 * `pnpm exec pkl` from the repository root cannot resolve it, hence the direct path.
 */
function runPkl(args: string[]): SpawnSyncReturns<string> {
  const pkl = path.join(
    root,
    "cli",
    "npm",
    "vize",
    "node_modules",
    ".bin",
    process.platform === "win32" ? "pkl.cmd" : "pkl",
  );
  const cache = process.env.VIZE_PKL_SCHEMA_CACHE;
  const preparedArgs = cache ? [args[0], "--cache-dir", cache, ...args.slice(1)] : args;
  return spawnSync(pkl, preparedArgs, { cwd: root, encoding: "utf8" });
}

function assertCommandSucceeded<
  Result extends Pick<SpawnSyncReturns<string>, "status" | "error" | "stderr" | "stdout">,
>(result: Result, description: string): asserts result is Result & { status: 0 } {
  assert.equal(
    result.status,
    0,
    `${description}\n${result.error?.message ?? ""}\n${result.stderr ?? ""}\n${result.stdout ?? ""}`.trim(),
  );
}

test("root config generation resolves and reproduces checked-in artifacts", () => {
  const schemaTask = generationAndCliTasks["gen:schema"] as TaskShape;
  assert.equal(
    schemaTask.command,
    "pnpm --dir cli/npm/vize exec pkl eval --project-dir pkl -f json pkl/jsonschema/generate.pkl -o schemas/vize.config.schema.json",
  );

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vize-config-generation-"));
  const schemaPath = path.join(tempDir, "cli", "npm", "vize", "schemas", "vize.config.schema.json");
  const typesPath = path.join(tempDir, "cli", "npm", "vize", "src", "types", "generated.ts");
  const evidence = process.env.RUNNER_TEMP
    ? path.join(process.env.RUNNER_TEMP, "vize-config-generation")
    : undefined;
  function retain(
    stage: string,
    command: string[],
    result: {
      status: number | null;
      stdout: string;
      stderr: string;
      signal?: unknown;
      error?: Error;
    },
  ) {
    if (!evidence) return;
    fs.mkdirSync(evidence, { recursive: true });
    const files = [];
    for (const [name, filename] of [
      ["schema.json", schemaPath],
      ["types.ts", typesPath],
    ]) {
      if (!fs.existsSync(filename)) continue;
      const body = fs.readFileSync(filename);
      const captured = `${stage}-${name}`;
      fs.writeFileSync(path.join(evidence, captured), body, { flag: "wx" });
      files.push({
        name: captured,
        bytes: body.length,
        sha256: createHash("sha256").update(body).digest("hex"),
      });
    }
    fs.writeFileSync(
      path.join(evidence, `${stage}-process.json`),
      JSON.stringify(
        {
          schema: "vize.config-generation.process.v1",
          stage,
          command,
          cwd: root,
          source: process.env.GITHUB_SHA ?? null,
          run: process.env.GITHUB_RUN_ID ?? null,
          attempt: process.env.GITHUB_RUN_ATTEMPT ?? null,
          producerSha256: createHash("sha256")
            .update(fs.readFileSync(new URL(import.meta.url)))
            .digest("hex"),
          environment: {
            VIZE_REPO_ROOT: stage === "postprocess" ? tempDir : null,
            VIZE_PKL_SCHEMA_CACHE: process.env.VIZE_PKL_SCHEMA_CACHE ?? null,
          },
          status: result.status,
          signal: "signal" in result ? result.signal : "not-exposed-by-existing-helper",
          error: result.error?.message ?? null,
          stdout: result.stdout,
          stderr: result.stderr,
          files,
        },
        null,
        2,
      ) + "\n",
      { flag: "wx" },
    );
  }

  try {
    fs.mkdirSync(path.dirname(schemaPath), { recursive: true });
    fs.mkdirSync(path.dirname(typesPath), { recursive: true });

    const pklArgs = [
      "eval",
      "--project-dir",
      "cli/npm/vize/pkl",
      "-f",
      "json",
      "cli/npm/vize/pkl/jsonschema/generate.pkl",
      "-o",
      schemaPath,
    ];
    const pklResult = runPkl(pklArgs);
    const cache = process.env.VIZE_PKL_SCHEMA_CACHE;
    retain(
      "pkl",
      [
        path.join(
          root,
          "cli/npm/vize/node_modules/.bin",
          process.platform === "win32" ? "pkl.cmd" : "pkl",
        ),
        ...(cache ? [pklArgs[0], "--cache-dir", cache, ...pklArgs.slice(1)] : pklArgs),
      ],
      pklResult,
    );
    assertCommandSucceeded(pklResult, "Pkl schema generation failed");

    const json2tsResult = runWorkspaceBinary(
      "json2ts",
      ["-i", schemaPath, "-o", typesPath],
      path.join(root, "cli/npm/vize"),
    );
    retain(
      "json2ts",
      [
        process.platform === "win32" ? "pnpm.cmd" : "pnpm",
        "--dir",
        "cli/npm/vize",
        "exec",
        "json2ts",
        "-i",
        schemaPath,
        "-o",
        typesPath,
      ],
      json2tsResult,
    );
    assertCommandSucceeded(json2tsResult, "TypeScript declaration generation failed");

    const postprocessResult = runToolCommand(".x/support/tasks/postprocess-types.ts", [], {
      env: { VIZE_REPO_ROOT: tempDir },
    });
    retain(
      "postprocess",
      [process.execPath, path.join(root, ".x/support/tasks/postprocess-types.ts")],
      postprocessResult,
    );
    assertCommandSucceeded(postprocessResult, "Generated declaration post-processing failed");

    const formatResult = runWorkspaceBinary(
      "oxfmt",
      ["--write", schemaPath, typesPath],
      path.join(root, "cli/npm/vize"),
    );
    retain(
      "format",
      [
        process.platform === "win32" ? "pnpm.cmd" : "pnpm",
        "--dir",
        "cli/npm/vize",
        "exec",
        "oxfmt",
        "--write",
        schemaPath,
        typesPath,
      ],
      formatResult,
    );
    assertCommandSucceeded(formatResult, "Generated artifact formatting failed");

    assert.equal(
      fs.readFileSync(schemaPath, "utf8"),
      fs.readFileSync(path.join(root, "cli/npm/vize/schemas/vize.config.schema.json"), "utf8"),
      "generated schema is stale",
    );
    assert.equal(
      fs.readFileSync(typesPath, "utf8"),
      fs.readFileSync(path.join(root, "cli/npm/vize/src/types/generated.ts"), "utf8"),
      "generated TypeScript declarations are stale",
    );
  } finally {
    fs.rmSync(tempDir, { force: true, recursive: true });
  }
});

test("both public Pkl entrypoints validate declared prop casing policies", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vize-pkl-prop-casing-"));
  const policies = [
    { name: "default", source: "", expected: "camelCase", field: "casing" },
    { name: "camel", source: 'casing = "camelCase"', expected: "camelCase", field: "casing" },
    { name: "snake", source: 'casing = "snake_case"', expected: "snake_case", field: "casing" },
    { name: "invalid", source: 'casing = "unsupported"', expected: null, field: "casing" },
    {
      name: "unexposed-ignore",
      source: 'ignoreProps = new Listing { "authoredName" }',
      expected: null,
      field: "ignoreProps",
    },
  ];
  try {
    for (const { entrypoint, types } of [
      { entrypoint: "vize.pkl", types: "vize.pkl" },
      { entrypoint: "VizeConfig.pkl", types: "LinterConfig.pkl" },
    ]) {
      for (const policy of policies) {
        const input = path.join(directory, `${entrypoint}-${policy.name}.pkl`);
        const source = [
          `amends ${JSON.stringify(pathToFileURL(path.join(root, "cli/npm/vize/pkl", entrypoint)).href)}`,
          `import ${JSON.stringify(pathToFileURL(path.join(root, "cli/npm/vize/pkl", types)).href)} as Types`,
          "linter = new Types.LinterConfig {",
          "  ruleOptions = new Types.LintRuleOptions {",
          "    `vue/prop-name-casing` = new Types.PropNameCasingOptions {",
          `      ${policy.source}`,
          "    }",
          "  }",
          "}",
          "output {",
          "  value = linter.ruleOptions.`vue/prop-name-casing`",
          "}",
          "",
        ].join("\n");
        fs.writeFileSync(input, source);
        const result = runPkl(["eval", "--project-dir", "cli/npm/vize/pkl", "-f", "json", input]);
        console.log(
          "vize-prop-casing-pkl-packet",
          JSON.stringify({
            entrypoint,
            policy: policy.name,
            source,
            status: result.status,
            signal: result.signal,
            stdout: result.stdout,
            stderr: result.stderr,
            error: result.error?.message ?? null,
          }),
        );
        assert.equal(result.error, undefined);
        assert.equal(result.signal, null);
        if (policy.expected === null) {
          assert.equal(result.status, 1);
          assert.equal(result.stdout, "");
          assert.ok(result.stderr.includes(policy.field), result.stderr);
        } else {
          assertCommandSucceeded(result, `${entrypoint}: ${policy.name}`);
          assert.equal(result.stderr, "");
          assert.deepEqual(JSON.parse(result.stdout), { casing: policy.expected });
        }
        assert.equal(fs.readFileSync(input, "utf8"), source);
      }
    }
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
