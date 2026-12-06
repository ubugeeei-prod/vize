import assert from "node:assert/strict";

/**
 * @param {Record<string, unknown>} config
 * @param {string} mode
 */
export function assertConfigScopedVueHelper(config, mode) {
  assert(mode === "explicit" || mode === "default" || mode === "sharded");
  const field = mode === "sharded" ? "files" : "include";
  const entries = config[field];
  assert(Array.isArray(entries), `${mode} generated config must contain ${field}`);
  assert(entries.includes("../../apps/web/__vize_helpers.d.ts"));
  assert(!entries.includes("../../__vize_helpers.d.ts"));
}
