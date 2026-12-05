import assert from "node:assert/strict";
import path from "node:path";
// Cargo's quoted command is parsed as data, never evaluated by a shell.
export function shellWords(source: string): string[] {
  const words: string[] = [];
  let word = "",
    quote = "",
    active = false;
  for (let i = 0; i < source.length; i++) {
    const char = source[i]!;
    if (quote === "'") {
      if (char === "'") quote = "";
      else word += char;
      continue;
    }
    if (char === '"') {
      quote = quote === '"' ? "" : '"';
      active = true;
      continue;
    }
    if (!quote && char === "'") {
      quote = char;
      active = true;
      continue;
    }
    if (char === "\\") {
      const next = source[++i];
      assert(next !== undefined, "unfinished command escape");
      if (quote === '"' && !['"', "\\", "$", "`", "\n"].includes(next)) word += "\\";
      if (next !== "\n") word += next;
      active = true;
      continue;
    }
    if (!quote && /\s/.test(char)) {
      if (active) words.push(word);
      word = "";
      active = false;
      continue;
    }
    assert(quote || !/[;&|<>`$]/.test(char), "unquoted shell operator");
    word += char;
    active = true;
  }
  assert(!quote, "unfinished command quote");
  if (active) words.push(word);
  return words;
}
export function verifyRustc(
  diagnostic: string,
  name: string,
  source: string,
  target: string,
  features: string[],
  reportedExecutable: string,
): { line: string; argv: string[] } {
  const rows = diagnostic.split("\n").flatMap((line) => {
    const match = /^\s*Running `([\s\S]*)`$/.exec(line);
    if (!match) return [];
    const argv = shellWords(match[1]!);
    const at = argv.indexOf("--crate-name");
    return at >= 0 && argv[at + 1] === name && argv.includes("--test") ? [{ line, argv }] : [];
  });
  assert.equal(rows.length, 1, `one actual rustc owner for ${name}`);
  const row = rows[0]!;
  assert(
    row.argv.includes(source) ||
      row.argv.includes(path.relative(path.resolve(source, "../../../.."), source)),
  );
  const option = (key: string) => {
    assert.equal(row.argv.filter((value) => value === key).length, 1, "one actual " + key);
    return row.argv[row.argv.indexOf(key) + 1]!;
  };
  assert.equal(path.resolve(target), target);
  assert.equal(path.resolve(reportedExecutable), reportedExecutable);
  assert(!row.argv.some((value) => value.startsWith("-o") || value.startsWith("--output")));
  const codegen = row.argv.flatMap((value, index) =>
    value === "-C" ? [row.argv[index + 1]!] : value.startsWith("-C") ? [value.slice(2)] : [],
  );
  const suffixes = codegen.filter((value) => value.startsWith("extra-filename="));
  assert(suffixes.length <= 1, "one actual executable suffix");
  const suffix = suffixes[0]?.slice("extra-filename=".length) ?? "";
  assert(suffix === "" || /^-[a-f0-9]{16}$/.test(suffix));
  const out = option("--out-dir");
  const permitted = [path.join(target, "ci/deps")];
  if (suffix)
    permitted.push(path.join(target, "ci/build/vize_atelier_sfc", suffix.slice(1), "out"));
  assert(permitted.includes(out), "exact owned ci output layout");
  assert.equal(
    reportedExecutable,
    path.join(out, name + suffix),
    "actual rustc output binds the retained Cargo artifact",
  );
  assert.deepEqual(
    codegen.filter((value) => value.startsWith("codegen-units=")),
    ["codegen-units=256"],
  );
  assert(!codegen.some((value) => /^opt-level=/.test(value) && value !== "opt-level=0"));
  assert(!codegen.some((value) => /^debuginfo=/.test(value) && value !== "debuginfo=0"));
  for (const key of ["debug-assertions", "overflow-checks"]) {
    const values = codegen.filter((value) => value.startsWith(key + "="));
    assert(values.length <= 1);
    assert(
      values.every((value) => ["yes", "on", "true", "1"].includes(value.slice(key.length + 1))),
      key + " must retain pinned opt0 default true",
    );
  }
  const cfg = row.argv.flatMap((value, index) =>
    value === "--cfg" ? [row.argv[index + 1]!] : value.startsWith("--cfg=") ? [value.slice(6)] : [],
  );
  const actualFeatures = cfg
    .filter((value) => /^feature\s*=/.test(value))
    .map((value) => {
      const match = /^feature="([^"]+)"$/.exec(value);
      assert(match, "invalid quoted feature cfg");
      return match[1]!;
    });
  assert.deepEqual(
    actualFeatures.sort(),
    [...features].sort(),
    "actual rustc role features exact, no duplicates",
  );
  return row;
}
