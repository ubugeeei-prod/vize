import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

export const object = (value: unknown): Record<string, unknown> => {
  assert(value !== null && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
};
export function text(file: string): string {
  assert(fs.statSync(file).size <= 64 * 1024 * 1024, "metadata exceeds fixed bound");
  return new TextDecoder("utf-8", { fatal: true }).decode(fs.readFileSync(file));
}
export function json(file: string): unknown {
  return JSON.parse(text(file));
}
export function plan(value: unknown) {
  const p = object(value),
    source = object(p.source);
  assert.deepEqual(Object.keys(p).sort(), ["fix_history_diagnostics", "lib", "source"]);
  assert.deepEqual(Object.keys(source).sort(), ["sha", "tree"]);
  for (const field of [source.sha, source.tree])
    assert(typeof field === "string" && /^[a-f0-9]{40}$/.test(field));
  const names = (value: unknown, count: number) => {
    assert(Array.isArray(value) && value.length === count);
    assert(
      value.every((name): name is string => typeof name === "string" && /^[a-z0-9_:]+$/.test(name)),
    );
    assert.equal(new Set(value).size, count);
    return value;
  };
  return {
    source: { sha: source.sha as string, tree: source.tree as string },
    lib: names(p.lib, 14),
    fix_history_diagnostics: names(p.fix_history_diagnostics, 2),
  };
}
export type Plan = ReturnType<typeof plan>;
export function selected(value: unknown, p: Plan, root: string) {
  const list = object(value),
    suites = object(list["rust-suites"]);
  assert(Number.isSafeInteger(list["test-count"]) && Number(list["test-count"]) >= 16);
  assert.deepEqual(Object.keys(suites).sort(), [
    "vize_canon",
    "vize_canon::fix_history_diagnostics",
  ]);
  const rows: { target: string; binary: string; name: string }[] = [];
  let total = 0;
  for (const [id, target, kind, expected] of [
    ["vize_canon", "vize_canon", "lib", p.lib],
    [
      "vize_canon::fix_history_diagnostics",
      "fix_history_diagnostics",
      "test",
      p.fix_history_diagnostics,
    ],
  ] as const) {
    const suite = object(suites[id]);
    assert.equal(suite["binary-id"], id);
    assert.equal(suite["package-name"], "vize_canon");
    assert.equal(suite["binary-name"], target);
    assert.equal(suite.kind, kind);
    assert.equal(suite.status, "listed");
    assert.equal(suite.cwd, path.join(root, "crates/vize_canon"));
    const filename = suite["binary-path"];
    assert(typeof filename === "string" && path.isAbsolute(filename));
    const binary = fs.realpathSync(filename);
    assert.equal(binary, filename);
    assert(fs.statSync(binary).isFile() && (fs.statSync(binary).mode & 0o111) !== 0);
    const relative = path.relative(fs.realpathSync(path.join(root, "target/ci")), binary);
    assert(relative && !relative.startsWith("..") && !path.isAbsolute(relative), "foreign binary");
    assert.match(path.basename(binary), new RegExp(`^${target}-[a-f0-9]+$`));
    const matches: string[] = [];
    for (const [name, raw] of Object.entries(object(suite.testcases))) {
      total++;
      const entry = object(raw),
        match = object(entry["filter-match"]);
      assert(typeof entry.ignored === "boolean");
      assert(match.status === "matches" || match.status === "mismatch");
      if (match.status === "matches") {
        assert.equal(entry.ignored, false, "ignored consumers cannot qualify");
        matches.push(name);
      }
    }
    assert.deepEqual(matches.sort(), [...expected].sort(), "exact fixed compiled names required");
    for (const name of expected) rows.push({ target, binary, name });
  }
  assert.equal(list["test-count"], total, "total includes every matching and mismatching case");
  return rows;
}
