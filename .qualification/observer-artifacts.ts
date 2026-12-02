import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
const hash = (body: string | Buffer): string => createHash("sha256").update(body).digest("hex");
function record(value: unknown): Record<string, unknown> {
  assert.ok(value !== null && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
}
const [mode, baseSha, headSha] = process.argv.slice(2);
assert.ok(baseSha && headSha && /^[a-f0-9]{40}$/.test(baseSha) && /^[a-f0-9]{40}$/.test(headSha));
const sources = new Map([
  ["base", baseSha],
  ["head", headSha],
]);
mkdirSync("evidence", { recursive: true });
if (mode === "prepare") {
  const observer = readFileSync(".qualification/profile.rs");
  const marker = Buffer.from(
    '\n#[cfg(all(test, feature = "native"))]\nmod script_suppression_profile;\n',
  );
  const rows: object[] = [];
  for (const [side, expected] of sources) {
    const sha = execFileSync("git", ["-C", side, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    assert.equal(sha, expected);
    const owner = join(side, "crates/vize_maestro/src/ide/code_action.rs");
    const added = join(dirname(owner), "code_action/script_suppression_profile.rs");
    assert.ok(!existsSync(added));
    const before = readFileSync(owner);
    writeFileSync(added, observer);
    writeFileSync(owner, Buffer.concat([before, marker]));
    assert.ok(readFileSync(owner).subarray(0, before.length).equals(before));
    rows.push({
      side,
      source: sha,
      ownerBeforeSha256: hash(before),
      ownerAfterSha256: hash(readFileSync(owner)),
      observerSha256: hash(observer),
      onlyOwnerAppend: marker.toString(),
    });
    writeFileSync(
      `evidence/${side}-test-only.patch`,
      execFileSync("git", ["-C", side, "diff", "--", "crates/vize_maestro/src/ide/code_action.rs"]),
    );
  }
  writeFileSync("evidence/sources.json", JSON.stringify(rows, null, 2) + "\n");
} else if (mode === "binaries") {
  for (const [side] of sources) {
    const rows = readFileSync(`evidence/${side}-build.jsonl`, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => record(JSON.parse(line) as unknown));
    const artifacts = rows.filter(
      (row) =>
        row.reason === "compiler-artifact" &&
        record(row.target).name === "vize_maestro" &&
        typeof row.executable === "string",
    );
    assert.equal(artifacts.length, 1);
    const artifact = artifacts[0];
    assert.equal(artifact.fresh, false, "a new isolated source target must compile its observer");
    assert.equal(record(artifact.profile).test, true);
    assert.equal(typeof artifact.executable, "string");
    const binary = resolve(artifact.executable as string);
    writeFileSync(`${side}-executable.txt`, binary);
    writeFileSync(
      `evidence/${side}-binary.json`,
      JSON.stringify(
        {
          binary,
          authority: "test-only-generated-code-diagnostic",
          bytes: statSync(binary).size,
          sha256: hash(readFileSync(binary)),
          profile: artifact.profile,
          features: artifact.features,
        },
        null,
        2,
      ) + "\n",
    );
    writeFileSync(`evidence/${side}-elf-header.txt`, execFileSync("readelf", ["-h", binary]));
    const symbolText = execFileSync("nm", ["--print-size", "--defined-only", binary], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
    const wanted =
      /workspace_edit|checked_workspace_edit_batches|script_suppression_action_batch|collect_script_suppress|collect_lint_fixes|collect_template_suppress|VersionedSource|EditSet|offset_to_line_col/;
    const symbols = symbolText
      .split("\n")
      .filter((line) => wanted.test(line))
      .flatMap((line) => {
        const match = /^([a-f0-9]+)\s+([a-f0-9]+)\s+([tTwW])\s+(.+)$/.exec(line);
        if (!match) return [];
        return [{ address: parseInt(match[1], 16), bytes: parseInt(match[2], 16), name: match[4] }];
      });
    assert.ok(
      symbols.some((symbol) => /workspace_edit|script_suppression_action_batch/.test(symbol.name)),
      "retain raw caller symbols before diagnosing helper inlining",
    );
    assert.ok(symbols.length <= 200, `unexpected symbol scope ${symbols.length}`);
    writeFileSync(`evidence/${side}-symbols.json`, JSON.stringify(symbols, null, 2) + "\n");
    mkdirSync(`evidence/${side}-asm`, { recursive: true });
    for (const [index, symbol] of symbols.entries()) {
      if (symbol.bytes === 0) continue;
      assert.ok(symbol.bytes <= 1_000_000);
      writeFileSync(
        `evidence/${side}-asm/${index.toString().padStart(3, "0")}.asm`,
        execFileSync(
          "objdump",
          [
            "-d",
            "-C",
            `--start-address=0x${symbol.address.toString(16)}`,
            `--stop-address=0x${(symbol.address + symbol.bytes).toString(16)}`,
            binary,
          ],
          { maxBuffer: 8 * 1024 * 1024 },
        ),
      );
    }
  }
} else {
  throw new Error(`unknown mode ${mode}`);
}
