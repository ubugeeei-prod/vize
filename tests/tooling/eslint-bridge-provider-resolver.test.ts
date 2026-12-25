import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

const program = new URL(
  "../../linter/adapters/eslint/test/resolve-bridge-provider.ts",
  import.meta.url,
);
const target = new URL("./fixtures/eslint-resolver-target.ts", import.meta.url);

function provider(parent: string) {
  const root = path.join(parent, "node_modules/oxlint-plugin-vize");
  mkdirSync(root, { recursive: true });
  writeFileSync(
    path.join(root, "package.json"),
    JSON.stringify({
      name: "oxlint-plugin-vize",
      type: "module",
      exports: { "./eslint": { import: "./import.mjs", require: "./require.cjs" } },
    }),
  );
  copyFileSync(target, path.join(root, "import.mjs"));
  copyFileSync(target, path.join(root, "require.cjs"));
  return pathToFileURL(path.join(root, "import.mjs")).href;
}

function fixture(
  run: (value: {
    helper: string;
    anchor: string;
    adapterProvider: string;
    helperProvider: string;
    cwd: string;
    empty: string;
  }) => void,
) {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "vize-eslint-resolver-")));
  try {
    const helperRoot = path.join(root, "helper with spaces 雪");
    const adapterRoot = path.join(root, "project/node_modules/eslint-plugin-vize");
    const cwd = path.join(root, "unrelated-cwd");
    const empty = path.join(root, "no-provider/index.mjs");
    const adapterProvider = provider(adapterRoot);
    const helperProvider = provider(helperRoot);
    writeFileSync(path.join(helperRoot, "package.json"), JSON.stringify({ type: "module" }));
    provider(cwd);
    mkdirSync(path.dirname(empty), { recursive: true });
    copyFileSync(target, empty);
    const helper = path.join(helperRoot, "resolve-bridge-provider.ts");
    const anchor = path.join(adapterRoot, "index.mjs");
    copyFileSync(program, helper);
    copyFileSync(target, anchor);
    run({ helper, anchor, adapterProvider, helperProvider, cwd, empty });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function lookup(helper: string, cwd: string, args: string[]) {
  return spawnSync(
    process.execPath,
    ["--experimental-strip-types", "--experimental-import-meta-resolve", helper, ...args],
    {
      cwd,
      encoding: "utf8",
      timeout: 20_000,
    },
  );
}

function expectedRuntimeStderr(stderr: string) {
  if (stderr === "") return;
  assert.match(
    stderr,
    /^\(node:\d+\) ExperimentalWarning: Type Stripping is an experimental feature and might change at any time\n\(Use `node --trace-warnings \.\.\.` to show where the warning was created\)\n$/u,
  );
}

void test("the named resolver uses the installed adapter's ESM provider, not helper or cwd", () => {
  fixture(({ helper, anchor, adapterProvider, helperProvider, cwd }) => {
    const actual = lookup(helper, cwd, [pathToFileURL(anchor).href]);
    assert.ifError(actual.error);
    assert.equal(actual.status, 0, actual.stderr);
    assert.equal(actual.stdout, adapterProvider);
    expectedRuntimeStderr(actual.stderr);
    const decoy = lookup(helper, cwd, [pathToFileURL(helper).href]);
    assert.ifError(decoy.error);
    assert.equal(decoy.status, 0, decoy.stderr);
    assert.equal(decoy.stdout, helperProvider);
    expectedRuntimeStderr(decoy.stderr);
    assert.notEqual(decoy.stdout, actual.stdout);
  });
});

void test("an absent adapter provider cannot fall back to the helper or cwd provider", () => {
  fixture(({ helper, cwd, empty }) => {
    const actual = lookup(helper, cwd, [pathToFileURL(empty).href]);
    assert.ifError(actual.error);
    assert.equal(actual.status, 1);
    assert.equal(actual.stdout, "");
    assert.match(actual.stderr, /ERR_MODULE_NOT_FOUND/u);
  });
});

void test("missing, extra and non-file anchors cannot silently use the helper's provider", () => {
  fixture(({ helper, anchor, cwd }) => {
    for (const args of [[], [pathToFileURL(anchor).href, "extra"], ["https://example.invalid/"]]) {
      const actual = lookup(helper, cwd, args);
      assert.ifError(actual.error);
      assert.equal(actual.status, 1);
      assert.equal(actual.stdout, "");
      assert.match(
        actual.stderr,
        /(?:installed adapter anchor is required|adapter anchor must be a file URL)/u,
      );
    }
  });
});
