import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { packageManagers } from "../../../tools/support/release/verify_published/package_managers.ts";
import { nodeNpmProvider } from "../support/node-npm-provider.ts";

for (const layout of ["posix", "windows"] as const) {
  test(`package-manager planning uses the explicit ${layout} Node/npm provider`, (t) => {
    const provider = nodeNpmProvider(t, layout);
    const bareNode = join(provider.root, "pnpm-runtime", "bin", "node");
    mkdirSync(dirname(bareNode), { recursive: true });
    writeFileSync(bareNode, "// Node-only runtime fixture\n");
    const previous = process.execPath;
    try {
      process.execPath = bareNode;
      const tools = join(provider.root, "tools");
      const managers = packageManagers(tools, provider.node);
      assert.deepEqual(
        managers.map(({ name, command, lockfile }) => ({
          name,
          command,
          lockfile,
        })),
        [
          { name: "npm", command: [provider.node, provider.npm], lockfile: "package-lock.json" },
          {
            name: "pnpm",
            command: [provider.node, join(tools, "node_modules/pnpm/bin/pnpm.mjs")],
            lockfile: "pnpm-lock.yaml",
          },
          {
            name: "yarn",
            command: [provider.node, join(tools, "node_modules/@yarnpkg/cli-dist/bin/yarn.js")],
            lockfile: "yarn.lock",
          },
          {
            name: "bun",
            command: [join(tools, "node_modules/bun/bin/bun.exe")],
            lockfile: "bun.lock",
          },
        ],
      );
      process.execPath = provider.node;
      assert.deepEqual(packageManagers(tools), managers);
    } finally {
      process.execPath = previous;
    }
  });
}

test("a Node-only provider refuses unrelated npm from PATH or npm_execpath", (t) => {
  const provider = nodeNpmProvider(t);
  const bareNode = join(provider.root, "unowned-runtime", "bin", "node");
  mkdirSync(dirname(bareNode), { recursive: true });
  writeFileSync(bareNode, "// Node-only runtime fixture\n");
  const ambient = join(provider.root, "ambient-bin");
  mkdirSync(ambient);
  writeFileSync(
    join(ambient, process.platform === "win32" ? "npm.cmd" : "npm"),
    "// unrelated npm\n",
  );
  const previousPath = process.env.PATH;
  const previousNpm = process.env.npm_execpath;
  try {
    process.env.PATH = ambient;
    process.env.npm_execpath = provider.npm;
    assert.throws(() => packageManagers(join(provider.root, "tools"), bareNode), {
      name: "AssertionError",
      message: `npm is absent beside ${bareNode}`,
    });
  } finally {
    if (previousPath === undefined) delete process.env.PATH;
    else process.env.PATH = previousPath;
    if (previousNpm === undefined) delete process.env.npm_execpath;
    else process.env.npm_execpath = previousNpm;
  }
});
