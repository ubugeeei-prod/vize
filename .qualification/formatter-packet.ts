/** Only the normal formatter's known atomic per-file records may reorder. */
import assert from "node:assert/strict";

export function formatterPacket(options: {
  stdout: Uint8Array;
  stderr: Uint8Array;
  status: number | null;
  signal: string | null;
  error: string | null;
  files: readonly string[];
  changed: readonly string[];
  mode: "check" | "write";
  ordered: boolean;
}) {
  const { mode, files, changed, ordered } = options;
  assert.equal(options.status, mode === "check" ? 1 : 0, "normal formatter verdict changed");
  assert.equal(options.signal, null);
  assert.equal(options.error, null);
  assert.equal(options.stdout.length, 0, "normal formatter stdout must remain empty");
  assert(files.length > 0 && changed.length > 0, "no-op/empty corpus cannot qualify");
  const fileSet = new Set(files);
  assert.equal(fileSet.size, files.length);
  const changedSet = new Set(changed);
  assert.equal(changedSet.size, changed.length, "duplicate changed file");
  assert(
    changed.every((file) => fileSet.has(file)),
    "changed file outside frozen corpus",
  );
  for (const file of files)
    assert(
      !file.includes("\r") && !file.includes("\n") && !file.includes("\0"),
      "one-line filename boundary required",
    );
  const stderr = Buffer.from(options.stderr);
  const text = stderr.toString("utf8");
  assert(stderr.equals(Buffer.from(text)), "formatter stderr has invalid UTF-8 bytes");
  const prefix = `Found ${files.length} file(s)\n`;
  const unchanged = files.length - changed.length;
  const suffix =
    `\n${mode === "check" ? "Checked" : "Formatted"} ${files.length} file(s)\n` +
    `  ${changed.length} file(s) ${mode === "check" ? "would be reformatted" : "reformatted"}\n` +
    (unchanged > 0
      ? `  ${unchanged} file(s) ${mode === "check" ? "already formatted" : "unchanged"}\n`
      : "");
  assert(text.startsWith(prefix), "missing/changed complete discovery header");
  assert(text.endsWith(suffix), "missing/changed complete formatter summary");
  const records = text.slice(prefix.length, -suffix.length).split("\n");
  assert.equal(records.pop(), "", "unterminated per-file record");
  const marker = mode === "check" ? "Would reformat: " : "Reformatted: ";
  const paths = records.map((record) => {
    assert(record.startsWith(marker), "unknown/multiline/error record is unavailable");
    const path = record.slice(marker.length);
    assert(changedSet.has(path), "per-file record outside expected changed files");
    return path;
  });
  assert.deepEqual(
    [...paths].sort(),
    [...changed].sort(),
    "missing/duplicate changed-file records",
  );
  if (ordered) assert.deepEqual(paths, [...changed].sort(), "ordered formatter stream changed");
  return {
    interpretation: ordered
      ? "complete stdout/stderr bytes equal the deterministic sorted 1T contract"
      : "complete streams retained; only these known atomic per-file records may reorder",
    prefix,
    records,
    suffix,
    changedFiles: [...changed].sort(),
  };
}
