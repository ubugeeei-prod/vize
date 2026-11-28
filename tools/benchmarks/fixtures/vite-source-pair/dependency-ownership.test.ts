import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

function hasOwnedTypeScript(value: unknown): boolean {
  if (typeof value !== "object" || value === null || !("devDependencies" in value)) return false;
  const dependencies = value.devDependencies;
  return (
    typeof dependencies === "object" &&
    dependencies !== null &&
    "typescript" in dependencies &&
    dependencies.typescript === "catalog:typescript"
  );
}

test("the workspace owning the AST tooling declares its pinned TypeScript dependency", () => {
  const manifest: unknown = JSON.parse(
    readFileSync(new URL("../../../../package.json", import.meta.url), "utf8"),
  );
  assert.equal(
    hasOwnedTypeScript(manifest),
    true,
    "a transitive or locally hoisted TypeScript is not a declared tooling dependency",
  );
  assert.equal(
    hasOwnedTypeScript({ devDependencies: { "@types/node": "catalog:typescript" } }),
    false,
  );
  assert.equal(hasOwnedTypeScript({ devDependencies: { typescript: "latest" } }), false);
  assert.equal(hasOwnedTypeScript({ devDependencies: { typescript: "catalog:typescript" } }), true);
});
