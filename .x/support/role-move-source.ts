/**
 * How a record made before the packages moved into folders named after their
 * roles finds its sources again. The move changed where a source lies, and for
 * some sources also the paths and crate names written inside.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { rustRoots } from "./repository-layout.ts";

const fixtures = new URL("../../tests/_fixtures/", import.meta.url);
// Beside this module, because a sparse checkout of the tools has no fixtures.
const readJson = (name: string) => JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8"));

const layout: {
  version: number;
  folders: Record<string, string>;
  crates: Record<string, string>;
} = readJson("./role-folders.json");
assert.equal(layout.version, 1);
// The innermost folder decides: `editors/vscode-art` left `editors`.
const folders = Object.entries(layout.folders).sort(([a], [b]) => b.length - a.length);

/** A row names a file, a folder, or, ending in `__`, the snapshots of one module. */
const named = (path: string, row: string): boolean =>
  path === row || path.startsWith(row.endsWith("__") ? row : `${row}/`);

/** Where the move put `path`; a path outside the moved folders is unchanged. */
export function roleFolderPath(path: string): string {
  const folder = folders.find(([from]) => named(path, from));
  if (!folder) return path;
  const moved = `${folder[1]}${path.slice(folder[0].length)}`;
  // Insta names a snapshot after the crate that owns the test.
  return moved.replace(/[^/]+(?=__[^/]*\.snap(?:\.txt)?$)/, (name) => {
    const [crate, ...rest] = name.split("__");
    return [layout.crates[crate!] ?? crate, ...rest].join("__");
  });
}

const recorded = Object.entries(layout.folders)
  .map(([from, to]) => [to, from] as const)
  .sort(([a], [b]) => b.length - a.length);

/** Where `path` was before the move; a path outside the moved folders is unchanged. */
export function recordedPath(path: string): string {
  const folder = recorded.find(([to]) => named(path, to));
  return folder ? `${folder[1]}${path.slice(folder[0].length)}` : path;
}

/**
 * A reader for records of either time: a source named by the path it had before
 * the move is read where it is now, with its bytes from before the move, and a
 * present path is read from an older commit at the place it had then.
 */
export function readRecorded<Side>(
  read: (side: Side, path: string) => Buffer | null,
): (side: Side, path: string) => Buffer | null {
  return (side, path) => {
    const bytes = read(side, path);
    if (bytes !== null)
      return ledger.moves[path]?.from === path ? beforeRoleMove(path, bytes) : bytes;
    const now = roleFolderPath(path);
    if (now === path) {
      const before = recordedPath(path);
      return before === path ? null : read(side, before);
    }
    const moved = read(side, now);
    return moved !== null && ledger.moves[now] ? beforeRoleMove(now, moved) : moved;
  };
}

interface Move {
  /** Where the source was. */
  readonly from: string;
  /** SHA-256 of its bytes before and after the move. */
  readonly before: string;
  readonly after: string;
}

/**
 * The sources whose bytes the move changed and whose live file still takes part
 * in a record. The originals lie under `byte-custody-history`, at the paths of
 * their time.
 */
const ledger: { version: number; moves: Record<string, Move> } = readJson("./role-moves.json");
assert.equal(ledger.version, 1);

/** A snapshot drops the module that Insta put before its name: the full path is too long for Windows. */
const originalOf = (from: string): string =>
  `tests/_fixtures/byte-custody-history/${from.replace(/(\/snapshots\/)[^/]*__([^/]+\.snap)$/, "$1$2")}.txt`;

const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

/**
 * `bytes`, read from the live `path`, as they were before the move. A file
 * edited since the move is returned as it is: the record that reads it then
 * sees an unreviewed edit, exactly as it did before the move.
 */
export function beforeRoleMove(path: string, bytes: Buffer): Buffer {
  const move = ledger.moves[path];
  assert.ok(move, `no recorded original for ${path}`);
  if (sha256(bytes) !== move.after) return bytes;
  const original = readFileSync(new URL(`../../${originalOf(move.from)}`, fixtures));
  assert.equal(sha256(original), move.before, `the original of ${path} changed`);
  return original;
}

/** `bytes`, read from the live `path`, as the records know them; most sources moved unchanged. */
export function recordedBytes(path: string, bytes: Buffer): Buffer {
  return ledger.moves[path] ? beforeRoleMove(path, bytes) : bytes;
}

/**
 * Where the original of `path`, named as before the move, is kept while `bytes`,
 * the live source, is still the one the move left; null when there is none.
 */
export function recordedOriginal(path: string, bytes: () => Buffer): string | null {
  const move = ledger.moves[roleFolderPath(path)];
  if (move?.from !== path || sha256(bytes()) !== move.after) return null;
  return originalOf(path);
}

const escaped = (names: readonly string[]) =>
  [...names]
    .sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"))
    .join("|");
const recordedFolders = new Map(Object.entries(layout.folders).map(([from, to]) => [to, from]));
const recordedCrates = new Map(Object.entries(layout.crates).map(([from, to]) => [to, from]));
// A folder name counts at the start of a path only: `ui/core`, `./ui/core`,
// `$ROOT/ui/core`. The tools folder has no other meaning, so it counts anywhere,
// and a single plain word (`builders`) counts only before a slash.
const [toolFolders, longFolders, plainFolders] = [
  (name: string) => name.startsWith(".x"),
  (name: string) => !name.startsWith(".x") && name.includes("/"),
  (name: string) => !name.startsWith(".x") && !name.includes("/"),
].map((kind) => escaped([...recordedFolders.keys()].filter(kind)));
const folderName = new RegExp(
  `(?:(?<![\\w@.-])|(?<=\\\\n))(?:(?:${toolFolders})|(?<![a-z0-9_-]/)(?:${longFolders}|(?:${plainFolders})(?=/)))` +
    `(?=[/"'\`\\s:,;)\\]}*\\\\]|\\.\\.\\.|$)`,
  "gu",
);
const crateName = new RegExp(
  `(?<!\\w)(?:${escaped([...recordedCrates.keys()])})(?!_?[a-zA-Z0-9])`,
  "gu",
);

// A cache key over all Rust sources named two folders before the move.
const rustGlobs = ["*.rs", "Cargo.toml"].map((file) => {
  const list = (names: readonly string[]) => names.map((name) => `'${name}/**/${file}'`).join(", ");
  return [list(rustRoots), list(["crates", "davinci"])] as const;
});

/** The name `crate` had before the move; a crate the move did not rename is unchanged. */
export function recordedCrate(crate: string): string {
  return recordedCrates.get(crate) ?? crate;
}

/** The text of a workflow or a program, with every folder and crate named as before the move. */
export function beforeRoleNames(text: string): string {
  for (const [now, before] of rustGlobs) text = text.replaceAll(now, before);
  return text
    .replace(folderName, (name) => recordedFolders.get(name)!)
    .replace(crateName, (name) => recordedCrates.get(name)!);
}
