/** Cargo JSON and source-known very-verbose build-script stdout stay separate.
 * https://doc.rust-lang.org/cargo/reference/external-tools.html#json-messages
 * https://doc.rust-lang.org/cargo/reference/build-scripts.html#outputs-of-the-build-script
 */
import assert from "node:assert/strict";
export function record(value: unknown): Record<string, unknown> {
  assert.ok(value !== null && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
}
function strings(value: unknown): void {
  assert.ok(Array.isArray(value) && value.every((item: unknown) => typeof item === "string"));
}
function target(value: unknown): void {
  const row = record(value);
  strings(row.kind);
  strings(row.crate_types);
  for (const key of ["name", "src_path", "edition"]) assert.equal(typeof row[key], "string");
}
function packageIdentity(value: unknown): string {
  assert.equal(typeof value, "string");
  const explicit = /#([A-Za-z0-9_-]+)@([0-9]+\.[0-9]+\.[0-9]+(?:[-+][A-Za-z0-9.-]+)?)$/u.exec(
    value as string,
  );
  if (explicit) return `${explicit[1]}@${explicit[2]}`;
  const implicit = /^path\+(file:\/\/[^#]+)#([0-9]+\.[0-9]+\.[0-9]+(?:[-+][A-Za-z0-9.-]+)?)$/u.exec(
    value as string,
  );
  assert.ok(implicit, "source-known Cargo package name/version required");
  const name = decodeURIComponent(new URL(implicit[1]).pathname.split("/").at(-1) ?? "");
  assert.match(name, /^[A-Za-z0-9_-]+$/u);
  return `${name}@${implicit[2]}`;
}
function jsonMessage(value: unknown): Record<string, unknown> {
  const row = record(value);
  assert.ok(
    ["compiler-artifact", "compiler-message", "build-script-executed", "build-finished"].includes(
      String(row.reason),
    ),
    "unknown Cargo JSON reason",
  );
  if (row.reason === "build-finished")
    assert.equal(row.success, true, "Cargo build did not finish successfully");
  else packageIdentity(row.package_id);
  if (row.reason === "compiler-artifact" || row.reason === "compiler-message") {
    target(row.target);
    assert.equal(typeof row.manifest_path, "string");
    if (row.reason === "compiler-artifact") {
      const profile = record(row.profile);
      assert.equal(typeof profile.opt_level, "string");
      for (const key of ["test", "debug_assertions", "overflow_checks"])
        assert.equal(typeof profile[key], "boolean");
      assert.equal(typeof row.fresh, "boolean");
      strings(row.features);
      strings(row.filenames);
      assert.ok(row.executable === null || typeof row.executable === "string");
    } else {
      const message = record(row.message);
      assert.equal(typeof message.message, "string");
      assert.equal(typeof message.level, "string");
    }
  }
  if (row.reason === "build-script-executed") {
    for (const key of ["linked_libs", "linked_paths", "cfgs"]) strings(row[key]);
    assert.equal(typeof row.out_dir, "string");
    assert.ok(Array.isArray(row.env));
    for (const pair of row.env as unknown[]) {
      assert.ok(Array.isArray(pair) && pair.length === 2);
      strings(pair);
    }
  }
  return row;
}
const instructions = new Set([
  "rerun-if-changed",
  "rerun-if-env-changed",
  "rustc-check-cfg",
  "rustc-cfg",
  "rustc-link-lib",
  "rustc-link-search",
  "rustc-link-arg",
]);
const ccVariables = new Set([
  "CC_x86_64-unknown-linux-gnu",
  "CC_x86_64_unknown_linux_gnu",
  "HOST_CC",
  "CC",
  "CRATE_CC_NO_DEFAULTS",
  "CFLAGS",
  "HOST_CFLAGS",
  "CFLAGS_x86_64_unknown_linux_gnu",
  "CFLAGS_x86_64-unknown-linux-gnu",
  "CC_FORCE_DISABLE",
  "AR_x86_64-unknown-linux-gnu",
  "AR_x86_64_unknown_linux_gnu",
  "HOST_AR",
  "AR",
  "ARFLAGS",
  "HOST_ARFLAGS",
  "ARFLAGS_x86_64_unknown_linux_gnu",
  "ARFLAGS_x86_64-unknown-linux-gnu",
]);
export interface BuildScriptText {
  line: number;
  package: string;
  classification: "cargo-instruction" | "cc-variable-probe";
  raw: string;
}
export function parseCargoBuildOutput(text: string): {
  rows: Record<string, unknown>[];
  buildScriptText: BuildScriptText[];
} {
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  const rows: Record<string, unknown>[] = [];
  const pending: Array<{ line: number; package: string; body: string; raw: string }> = [];
  for (const [index, line] of lines.entries()) {
    if (line.startsWith("{")) rows.push(jsonMessage(JSON.parse(line) as unknown));
    else {
      const match =
        /^\[([A-Za-z0-9_-]+) ([0-9]+\.[0-9]+\.[0-9]+(?:[-+][A-Za-z0-9.-]+)?)\] (.+)$/u.exec(line);
      assert.ok(match, `unknown/malformed Cargo stdout line ${index + 1}: ${line}`);
      pending.push({
        line: index + 1,
        package: `${match[1]}@${match[2]}`,
        body: match[3],
        raw: line,
      });
    }
  }
  assert.equal(rows.filter((row) => row.reason === "build-finished").length, 1);
  assert.equal(rows.at(-1)?.reason, "build-finished");
  assert.ok(lines.at(-1)?.startsWith("{"), "Cargo build-finished must terminate stdout");
  const executed = new Set(
    rows
      .filter((row) => row.reason === "build-script-executed")
      .map((row) => {
        return packageIdentity(row.package_id);
      }),
  );
  const buildScriptText = pending.map(({ line, package: owner, body, raw }): BuildScriptText => {
    assert.ok(executed.has(owner), `stdout lacks actual executed-script identity: ${owner}`);
    const cargo = /^cargo(?:::|:)([A-Za-z0-9_-]+)=(.+)$/u.exec(body);
    if (cargo) {
      assert.ok(
        instructions.has(cargo[1]) ||
          (owner === "libmimalloc-sys@0.1.49" && cargo[1] === "INCLUDE_DIR"),
        `unknown build-script instruction: ${raw}`,
      );
      return { line, package: owner, classification: "cargo-instruction", raw };
    }
    const probe = /^([A-Za-z0-9_-]+) = None$/u.exec(body);
    assert.ok(
      probe &&
        ccVariables.has(probe[1]) &&
        (owner === "psm@0.1.32" || owner === "libmimalloc-sys@0.1.49"),
      `unknown build-script stdout: ${raw}`,
    );
    return { line, package: owner, classification: "cc-variable-probe", raw };
  });
  return { rows, buildScriptText };
}
