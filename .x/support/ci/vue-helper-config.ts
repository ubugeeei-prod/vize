import assert from "node:assert/strict";
import { dirname, resolve } from "node:path";

/** Generated projects may list exact roots as files or retain include semantics. */
export function assertScopedVueHelperConfig(
  config: unknown,
  configFile: string,
  scopedHelper: string,
  unscopedHelper: string,
): void {
  assert.ok(config && typeof config === "object" && !Array.isArray(config));
  const fields = config as Record<string, unknown>;
  const roots: string[] = [];
  for (const field of ["files", "include"]) {
    const entries = fields[field];
    if (entries === undefined) continue;
    assert.ok(Array.isArray(entries), `generated ${field} must be an array`);
    for (const entry of entries) {
      assert.equal(typeof entry, "string", `generated ${field} root must be a string`);
      roots.push(resolve(dirname(configFile), entry));
    }
  }
  assert.ok(roots.includes(resolve(scopedHelper)), "config-scoped Vue helper root is absent");
  assert.ok(
    !roots.includes(resolve(unscopedHelper)),
    "unscoped Vue helper leaked into this project",
  );
}
