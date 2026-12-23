import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isEntrypoint } from "../../support/command-runtime.ts";
import { fileSha256 } from "../../support/compat/v1/compiler-five-case-validation.ts";
import { digestV1FiveCaseValue } from "../../support/compat/v1/five-case-receipts.ts";
import { LSP_VUE_LINES } from "../../support/compat/v1/lsp-five-case.ts";
import { LSP_SERVER, lspBundles } from "../../support/compat/v1/lsp-five-case-receipts.ts";
import type { LspCapture } from "../../support/compat/v1/lsp-five-case-worker.ts";
import { SHIPPED_EDITORS, VSCODE_JSX } from "../../support/compat/v1/editor-five-case/product.ts";

const FIXTURE = "tests/fixtures/qualification/v1-check-five-case";

/** Each producer builds the server, and hands its worker the packages it also needs. */
const PRODUCERS = {
  "lsp-server": {
    product: LSP_SERVER,
    worker: "lsp-five-case-worker.ts",
    selection: [] as string[],
    binaries: ["vize-lsp"],
    packages: [] as string[],
    timeout: 900_000,
  },
  "vscode-jsx": {
    product: VSCODE_JSX,
    worker: "editor-five-case/worker.ts",
    selection: ["vscode-jsx"],
    binaries: ["vize", "vize-lsp"],
    packages: ["editors/vscode/dist/vize.vsix"],
    timeout: 1_800_000,
  },
  "shipped-editors": {
    product: SHIPPED_EDITORS,
    worker: "editor-five-case/worker.ts",
    selection: ["shipped-editors"],
    binaries: ["vize", "vize-lsp"],
    packages: ["editors/vscode/dist/vize.vsix"],
    timeout: 2_700_000,
  },
};

function positiveEnvironment(name: string): number {
  const value = process.env[name] ?? "";
  assert.match(value, /^[1-9][0-9]*$/u, name);
  return Number(value);
}

/** Cargo names the executable it built, or verified as fresh, for this checkout. */
export function builtServer(messages: string): string {
  const executables = messages
    .split("\n")
    .filter((line) => line.startsWith("{"))
    .map(
      (line) =>
        JSON.parse(line) as {
          reason: string;
          target?: { name: string; kind: string[] };
          executable?: string | null;
        },
    )
    .filter(
      ({ reason, target }) =>
        reason === "compiler-artifact" &&
        target?.name === "vize-lsp" &&
        target.kind.includes("bin"),
    )
    .map(({ executable }) => executable);
  assert.equal(executables.length, 1, "one language server build");
  assert.ok(executables[0]);
  return executables[0];
}

function main(name = "lsp-server") {
  assert.ok(Object.hasOwn(PRODUCERS, name), `one of ${Object.keys(PRODUCERS).join(", ")}`);
  const producer = PRODUCERS[name as keyof typeof PRODUCERS];
  assert.equal(process.env.GITHUB_ACTIONS, "true", "receipts require the actual Actions build");
  const root = path.resolve(import.meta.dirname, "../../..");
  const text = (command: string, args: string[]) =>
    execFileSync(command, args, { cwd: root, encoding: "utf8" }).trim();
  const clean = () => assert.equal(text("git", ["status", "--porcelain", "-uno"]), "");
  const candidate = text("git", ["rev-parse", "HEAD"]);
  assert.equal(candidate, process.env.SOURCE_SHA, "exact candidate checkout");
  clean();
  const output = path.join(root, `.qualification/v1-${name}-five-case`);
  assert.equal(existsSync(output), false, "refuse stale qualification output");
  const raw = path.join(output, "raw");
  mkdirSync(raw, { recursive: true });

  const binaries = producer.binaries.flatMap((binary) => ["--bin", binary]);
  const build = ["build", "--locked", "--profile", "ci", "-p", "vize", ...binaries];
  const messages = execFileSync(
    "cargo",
    [...build, "--message-format", "json-render-diagnostics"],
    { cwd: root, encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "inherit"] },
  );
  const binary = realpathSync(builtServer(messages));
  const binarySha256 = fileSha256(binary);
  const manifest = JSON.parse(readFileSync(path.join(root, "npm/cli/package.json"), "utf8")) as {
    version: string;
  };

  const lockfiles = Object.values(LSP_VUE_LINES).map(
    ({ runtime }) => `${FIXTURE}/${runtime}/package-lock.json`,
  );
  const vue = Object.fromEntries(
    Object.keys(LSP_VUE_LINES).map((line, index) => {
      const lock = JSON.parse(readFileSync(path.join(root, lockfiles[index]!), "utf8")) as {
        packages: Record<string, { version: string }>;
      };
      return [line, lock.packages["node_modules/vue"]!.version];
    }),
  );
  const context = {
    candidate,
    run: positiveEnvironment("GITHUB_RUN_ID"),
    runAttempt: positiveEnvironment("GITHUB_RUN_ATTEMPT"),
    job: process.env.GITHUB_JOB ?? "",
    node: process.version,
    binary,
    binarySha256,
    dependencySha256: digestV1FiveCaseValue(
      Object.fromEntries(
        ["Cargo.lock", "pnpm-lock.yaml", ...lockfiles, ...producer.packages].map((file) => [
          file,
          fileSha256(path.join(root, file)),
        ]),
      ),
    ),
    version: manifest.version,
    vue,
  };
  writeFileSync(path.join(raw, "context.json"), JSON.stringify(context, null, 2));

  const worker = path.join(root, "tools/support/compat/v1", producer.worker);
  const runs = ["source", "candidate"].map((lane) => {
    const cwd = path.join(raw, lane);
    mkdirSync(cwd);
    const { status, signal, error, stdout, stderr } = spawnSync(
      process.execPath,
      [
        worker,
        ...producer.selection,
        binary,
        path.join(root, FIXTURE),
        ...producer.packages.map((file) => path.join(root, file)),
      ],
      { cwd, encoding: "utf8", timeout: producer.timeout },
    );
    const result = { status, signal, error: error?.message ?? null, stdout, stderr };
    writeFileSync(path.join(cwd, "process.json"), JSON.stringify(result, null, 2));
    return { cwd, result };
  });
  // Both observations are on disk before either decides the verdict.
  const attempts = runs.map(({ cwd, result }) => {
    assert.deepEqual(result, { status: 0, signal: null, error: null, stdout: "", stderr: "" });
    return JSON.parse(readFileSync(path.join(cwd, "lsp.json"), "utf8")) as LspCapture;
  });
  assert.equal(fileSha256(binary), binarySha256, "source image unchanged during capture");
  clean();
  const bundles = lspBundles(context, attempts, producer.product);
  mkdirSync(path.join(output, "bundles"));
  for (const bundle of bundles)
    writeFileSync(
      path.join(output, "bundles", `${name}-${bundle.shardIndex}.json`),
      JSON.stringify(bundle, null, 2),
      { flag: "wx" },
    );
  const total = bundles.reduce((sum, bundle) => sum + bundle.receipts.length, 0);
  console.log(`Verified ${total} ${name} selectors in two independent replays`);
}

if (isEntrypoint(import.meta.url)) main(process.argv[2]);
