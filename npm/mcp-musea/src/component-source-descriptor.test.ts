import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { getComponentSourceDescriptor } from "./component-source-descriptor.ts";
import type { ServerContext } from "./types.ts";

/** A workspace whose app shows components of its sibling package `@design/ui`. */
async function withWorkspace(
  run: (
    describe: (projectRoot: string, component: string) => ReturnType<typeof describeIn>,
  ) => Promise<void>,
): Promise<void> {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "musea-mcp-workspace-")));
  const write = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  };
  try {
    write(
      "packages/ui/package.json",
      JSON.stringify({ name: "@design/ui", exports: { "./*": "./src/*" } }),
    );
    write("packages/ui/src/Button.vue", "<template><button /></template>\n");
    write("packages/ui/src/tokens.json", "{}\n");
    write("packages/app/src/Local.vue", "<template><i /></template>\n");
    fs.mkdirSync(path.join(root, "packages/app/node_modules/@design"), { recursive: true });
    fs.symlinkSync(
      path.join(root, "packages/ui"),
      path.join(root, "packages/app/node_modules/@design/ui"),
      process.platform === "win32" ? "junction" : "dir",
    );
    const art = path.join(root, "packages/app/src/Button.art.vue");
    await run((projectRoot, component) => describeIn(path.join(root, projectRoot), art, component));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

async function describeIn(projectRoot: string, art: string, component: string) {
  const ctx = { projectRoot } as ServerContext;
  const found = await getComponentSourceDescriptor(ctx, {
    info: { component },
    absolutePath: art,
  });
  return { exists: found.exists, path: found.path?.replaceAll("\\", "/"), error: found.error };
}

void test("a component of a workspace package is read from that package", async () => {
  await withWorkspace(async (describe) => {
    assert.deepEqual(await describe(".", "@design/ui/Button.vue"), {
      exists: true,
      path: "packages/ui/src/Button.vue",
      error: undefined,
    });
  });
});

void test("a component file beside the art needs no leading dot", async () => {
  await withWorkspace(async (describe) => {
    const local = { exists: true, path: "packages/app/src/Local.vue", error: undefined };
    assert.deepEqual(await describe(".", "Local.vue"), local);
    assert.deepEqual(await describe(".", "./Local.vue"), local);
    assert.equal((await describe(".", "@design/ui/Missing.vue")).exists, false);
  });
});

void test("a package gives no way out of the project or to another kind of file", async () => {
  await withWorkspace(async (describe) => {
    assert.deepEqual(await describe("packages/app", "@design/ui/Button.vue"), {
      exists: false,
      path: undefined,
      error: "Component source is outside the project root.",
    });
    assert.deepEqual(await describe(".", "@design/ui/tokens.json"), {
      exists: false,
      path: undefined,
      error: "Component source must be a .vue file.",
    });
  });
});
