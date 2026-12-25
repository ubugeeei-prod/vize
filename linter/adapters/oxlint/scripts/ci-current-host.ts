// The newest qualified Oxlint host runs the complete standalone HTML and
// original-path TSRX packet suites against its actual installed package. It is
// installed into its own private npm project inside an existing host worker,
// so it shares that worker's authenticated source addon and receipt.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const currentHost = { version: "1.96.0", parent: "1.78.0" } as const;

export const currentHostCaptures = [
  "current-host-install",
  "current-host-tsrx-tests",
  "current-host-html-tests",
  "current-host-linked-worktree-html-tests",
] as const;

type Capture = (typeof currentHostCaptures)[number];
type Run = (
  command: string,
  args: string[],
  options: { cwd: string; env?: NodeJS.ProcessEnv },
  capture: Capture,
) => void;

interface Custody {
  calls: string;
  source: { head: string };
  [key: string]: unknown;
}

export function createNestedHostDirectory(temporary: string, name: string): string {
  const directory = path.join(temporary, name);
  fs.mkdirSync(directory);
  // npm otherwise selects the existing parent host project as its install prefix.
  fs.writeFileSync(
    path.join(directory, "package.json"),
    JSON.stringify({ name: `vize-oxlint-${name}-qualification`, private: true }) + "\n",
  );
  return directory;
}

export function qualifyCurrentHost({
  run,
  temporary,
  output,
  packageDir,
  custody,
}: {
  run: Run;
  temporary: string;
  output: string;
  packageDir: string;
  custody: Custody;
}) {
  const { version } = currentHost;
  const host = createNestedHostDirectory(temporary, `host-${version}`);
  run(
    "npm",
    [
      "install",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      "--legacy-peer-deps",
      `oxlint@${version}`,
    ],
    { cwd: host },
    "current-host-install",
  );
  const engine = path.join(host, "node_modules/oxlint/bin/oxlint");
  const installed = JSON.parse(
    fs.readFileSync(path.join(host, "node_modules/oxlint/package.json"), "utf8"),
  ) as { version: string };
  assert.equal(installed.version, version);
  const prefix = path.join(output, `host-${version}`);
  fs.mkdirSync(prefix, { recursive: true });
  // Each suite records its own authenticated native call ledger.
  const custodyFile = (name: string) => {
    const file = path.join(prefix, `${name}-custody.json`);
    const calls = path.join(prefix, `${name}-native-calls.jsonl`);
    fs.writeFileSync(file, JSON.stringify({ ...custody, calls }, null, 2) + "\n");
    return file;
  };
  const preload = (name: string) =>
    `${process.env.NODE_OPTIONS ?? ""} --require=${JSON.stringify(
      fileURLToPath(new URL(`./${name}`, import.meta.url)),
    )}`.trim();
  const environment = (custodyName: string, preloadName: string, extra: NodeJS.ProcessEnv) => ({
    ...process.env,
    NODE_OPTIONS: preload(preloadName),
    VIZE_OXLINT_NATIVE_CUSTODY: custodyFile(custodyName),
    VIZE_OXLINT_TEST_ENTRYPOINT: engine,
    ...extra,
  });

  run(
    process.execPath,
    ["--test", "src/tsrx-transport.test.ts"],
    {
      cwd: packageDir,
      env: environment("tsrx", "project-native-custody.cjs", {
        VIZE_OXLINT_TSRX_CAPTURE: path.join(prefix, "tsrx-transport.json"),
      }),
    },
    "current-host-tsrx-tests",
  );

  const htmlCapture = path.join(prefix, "original-html-cli.json");
  run(
    process.execPath,
    ["src/html-cli.test.mjs"],
    {
      cwd: packageDir,
      env: environment("html", "project-html-custody.cjs", {
        VIZE_OXLINT_HTML_CAPTURE: htmlCapture,
      }),
    },
    "current-host-html-tests",
  );
  const html = JSON.parse(fs.readFileSync(htmlCapture, "utf8")) as {
    complete: boolean;
    qualified: unknown;
  };
  assert.equal(html.complete, true);

  const linkedCapture = path.join(prefix, "linked-worktree-html.json");
  run(
    process.execPath,
    ["--test", "src/git-worktree-html.test.ts"],
    {
      cwd: packageDir,
      env: environment("linked-worktree", "project-html-custody.cjs", {
        VIZE_OXLINT_LINKED_WORKTREE_CAPTURE: linkedCapture,
      }),
    },
    "current-host-linked-worktree-html-tests",
  );
  const linked = JSON.parse(fs.readFileSync(linkedCapture, "utf8")) as {
    source: string;
    observations: { label: string; passed: boolean }[];
  };
  assert.equal(linked.source, custody.source.head);
  assert.equal(linked.observations.length, 7);
  assert.ok(linked.observations.every((observation) => observation.passed === true));

  return {
    version,
    tsrx: true,
    originalHtml: html.qualified,
    linkedWorktreeHtml: linked.observations.map(({ label }) => label),
  };
}
