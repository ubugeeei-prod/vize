// Actual installed host/CLI observations; no expected-module or mock-provider fallback.
import assert from "node:assert/strict";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  asArray,
  asRecord,
  at,
  readJson,
  type JsonRecord,
} from "../../../../../tools/support/json-value.ts";

interface Context {
  packageDir: string;
  repository: string;
  engine: string;
  custody: { source: unknown; binary: { sha256: string }; calls: string };
  environment: NodeJS.ProcessEnv;
  save: (receipt: JsonRecord) => void;
}

export function qualifyNonparticipatingOverrides(context: Context): void {
  const { packageDir, repository, engine, custody, environment, save } = context;
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-source-overrides-")));
  const observations: JsonRecord[] = [];
  const receipt: JsonRecord = {
    scope:
      "Installed host and source-authenticated CLI with nonparticipating ordinary-source overrides; applicable or ambiguous HTML/TSRX overrides remain refused.",
    source: asRecord(custody.source),
    binarySha256: custody.binary.sha256,
    complete: false,
    observations,
  };
  const persist = () => save(receipt);
  const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
  const events = (): JsonRecord[] =>
    fs.existsSync(custody.calls)
      ? fs
          .readFileSync(custody.calls, "utf8")
          .trim()
          .split("\n")
          .filter(Boolean)
          .map((line) => asRecord(JSON.parse(line) as unknown))
      : [];
  const inputs: Record<string, string> = {
    "src/one.vue": "<template><div /></template>\n",
    "src/main.ts": "export const ready = true;\n",
    "src/index.html":
      '<!doctype html><html><head><title>example</title></head><body><div id="app"></div></body></html>\n',
    "tests/check.ts": "export function unwrap(value: string | undefined) { return value!; }\n",
    "scripts/build.ts": "export const ready = true;\n",
  };
  const reported = fs.readFileSync(
    path.join(
      repository,
      "tests/_fixtures/differential/lint/oxlint-nonparticipating-overrides/reported-config.json",
    ),
  );
  const config = asRecord(JSON.parse(reported.toString("utf8")) as unknown);
  const configPath = path.join(root, ".oxlintrc.json");
  const snapshot = () =>
    Object.fromEntries(
      Object.keys(inputs).map((file) => [
        file,
        fs.readFileSync(path.join(root, file)).toString("base64"),
      ]),
    );
  persist();
  try {
    const setup = spawnSync("git", ["init", "-q"], { cwd: root, encoding: "utf8" });
    observations.push({
      kind: "setup",
      status: setup.status,
      signal: setup.signal,
      stdout: setup.stdout,
      stderr: setup.stderr,
    });
    persist();
    assert.equal(setup.status, 0);
    fs.writeFileSync(path.join(root, ".git/info/exclude"), "");
    fs.writeFileSync(path.join(root, ".gitignore"), "node_modules/\n");
    fs.mkdirSync(path.join(root, "node_modules/oxlint/bin"), { recursive: true });
    fs.symlinkSync(engine, path.join(root, "node_modules/oxlint/bin/oxlint"));
    fs.symlinkSync(packageDir, path.join(root, "node_modules/oxlint-plugin-vize"));
    for (const [name, source] of Object.entries(inputs)) {
      fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
      fs.writeFileSync(path.join(root, name), source);
    }
    receipt.reportedConfig = reported.toString("utf8");
    receipt.reportedConfigSha256 = digest(reported);
    receipt.provider = {
      path: engine,
      sha256: digest(fs.readFileSync(engine)),
      package: readJson(path.join(path.dirname(engine), "../package.json")),
    };
    persist();
    const run = (entrypoint: string, args: string[], name: string) => {
      const before = snapshot(),
        configBytes = fs.readFileSync(configPath);
      const start = events().length;
      const child: SpawnSyncReturns<Buffer> = spawnSync(process.execPath, [entrypoint, ...args], {
        cwd: root,
        env: environment,
        timeout: 60_000,
        maxBuffer: 64 * 1024 * 1024,
      });
      const calls = events().slice(start);
      observations.push({
        kind: "process",
        name,
        entrypoint,
        args,
        cwd: root,
        config: configBytes.toString("utf8"),
        status: child.status,
        signal: child.signal,
        error: child.error?.message ?? null,
        stdoutBytes: [...(child.stdout ?? [])],
        stderrBytes: [...(child.stderr ?? [])],
        events: calls,
        before,
        after: snapshot(),
      });
      persist();
      assert.ifError(child.error);
      assert.equal(child.signal, null);
      assert.deepEqual(snapshot(), before);
      assert.deepEqual(fs.readFileSync(configPath), configBytes);
      return {
        status: child.status,
        stdout: child.stdout.toString("utf8"),
        stderr: child.stderr.toString("utf8"),
        calls,
      };
    };
    for (const test of [
      { name: "reported-directory", targets: ["src"], config, status: 0, html: true },
      { name: "reported-vue-file", targets: ["src/one.vue"], config, status: 0, html: false },
      {
        name: "reported-tests-and-scripts",
        targets: ["tests", "scripts"],
        config,
        status: 1,
        html: false,
        tsError: true,
      },
      {
        name: "mixed-html-and-override-error",
        targets: ["src", "tests"],
        config,
        status: 1,
        html: true,
        tsError: true,
      },
      {
        name: "qualified-prefixed-source-globs",
        targets: ["src"],
        config: {
          ...config,
          overrides: [
            {
              files: ["**/tests/**/*.ts", "./tests/**/*.ts", "**/testing/**/*.ts"],
              rules: { "typescript/no-non-null-assertion": "error" },
            },
          ],
        },
        status: 0,
        html: true,
      },
      {
        name: "retained-html-warning",
        targets: ["src"],
        config: { ...config, rules: { "vize/vue/no-v-html": "warn" } },
        status: 1,
        html: true,
        warning: true,
      },
      {
        name: "applicable-html-override",
        targets: ["src"],
        config: { ...config, overrides: [{ files: ["**/*.html"], rules: {} }] },
        status: 1,
        refusal: "ConfigOverrides",
      },
      {
        name: "ambiguous-negated-override",
        targets: ["src"],
        config: { ...config, overrides: [{ files: ["!**/*.ts"], rules: {} }] },
        status: 1,
        refusal: "ConfigOverrides",
      },
      {
        name: "retained-inheritance-refusal",
        targets: ["src"],
        config: { ...config, extends: [] },
        status: 1,
        refusal: "ConfigInheritance",
      },
    ]) {
      fs.writeFileSync(
        path.join(root, "src/index.html"),
        test.warning
          ? fs.readFileSync(
              path.join(
                repository,
                "tests/_fixtures/differential/lint/oxlint-original-html-operation-7903/Warning.html",
              ),
            )
          : inputs["src/index.html"]!,
      );
      fs.writeFileSync(
        configPath,
        test.config === config ? reported : JSON.stringify(test.config) + "\n",
      );
      const args = [
        "--threads",
        "1",
        "-f",
        "json",
        "-c",
        ".oxlintrc.json",
        "--deny-warnings",
        ...test.targets,
      ];
      const stock = run(engine, args, test.name + ":stock");
      const wrapped = run(path.join(packageDir, "dist/cli.mjs"), args, test.name + ":wrapper");
      assert.equal(wrapped.status, test.status, wrapped.stderr + wrapped.stdout);
      const normal = asArray(at(JSON.parse(stock.stdout) as unknown, "diagnostics"));
      const joined = asArray(at(JSON.parse(wrapped.stdout) as unknown, "diagnostics"));
      if (test.refusal) {
        assert.match(wrapped.stderr, new RegExp(test.refusal, "u"));
        assert.deepEqual(joined, normal);
        continue;
      }
      assert.equal(wrapped.stderr, "");
      const native = wrapped.calls.filter((call) => call.kind === "html-call");
      assert.equal(native.length, test.html ? 1 : 0);
      for (const call of native) {
        assert.equal(call.outcome, "return");
        const complete = asRecord(at(call, "result", "completed"));
        assert.equal(complete.executedFileCount, 1);
        assert.equal(complete.warnings, test.warning ? 1 : 0);
        assert.equal(complete.errors, 0);
        assert.deepEqual(at(call, "source"), custody.source);
      }
      if (test.tsError) {
        assert.equal(normal.length, 1);
        assert.equal(at(normal[0], "code"), "typescript(no-non-null-assertion)");
        assert.equal(at(normal[0], "severity"), "error");
      }
      if (test.warning) {
        assert.equal(normal.length, 0);
        assert.equal(joined.length, 1);
        assert.equal(at(joined[0], "code"), "vize(vue/no-v-html)");
        assert.equal(at(joined[0], "severity"), "warning");
      } else assert.deepEqual(joined, normal);
    }
    assert.equal(observations.filter((row) => row.kind === "process").length, 18);
    receipt.complete = true;
    persist();
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}
