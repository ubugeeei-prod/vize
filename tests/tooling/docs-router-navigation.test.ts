import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const routeSource = new URL("../../npm/compose/router/src/index.ts", import.meta.url);
const readme = readFileSync(new URL("../../npm/compose/router/README.md", import.meta.url), "utf8");

void test("the published router navigation example runs as shown without browser globals", (t) => {
  const section = readme.split(/^## Navigation lifecycle$/mu)[1]?.split(/^## /mu)[0];
  const example = section?.match(/^```ts\r?\n([\s\S]+?)\r?\n```$/mu)?.[1];
  assert.ok(example, "navigation example");
  assert.match(example, /from "@vizejs\/router"/u);

  // Resolve the documented public import to the current workspace entry, not an installed build.
  const loader = `import { registerHooks } from "node:module";
    registerHooks({
      resolve(specifier, context, nextResolve) {
        return nextResolve(
          specifier === "@vizejs/router" ? ${JSON.stringify(routeSource.href)} : specifier,
          context,
        );
      },
    });`;
  const cwd = mkdtempSync(join(tmpdir(), "vize-router-docs-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(join(cwd, "navigation.mts"), example);
  const result = spawnSync(
    process.execPath,
    ["--import", `data:text/javascript,${encodeURIComponent(loader)}`, "navigation.mts"],
    { cwd, encoding: "utf8", timeout: 15_000 },
  );
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.stdout.trimEnd().split(/\r?\n/u), [
    "cancelled",
    "User profile",
    "success",
  ]);
});
