// Refresh the goldens, receipts and digests that pin canon's generated text.
//
//   node .x/commands/fixtures/canon-goldens.ts --check [--capture DIR]
//   node .x/commands/fixtures/canon-goldens.ts --write [--capture DIR] [--base REV] [--record FILE]
//
// DIR holds what the real producers wrote under `VIZE_GOLDEN_CAPTURE=DIR`:
//   cargo test -p vize_typechecker_generator --lib loose_is_listener
//   cargo test -p vize_typechecker --test empty_vue_star_exports complete_current_package
//   cargo test -p vize_language_server --features legacy --test davinci_ts40_projection evidence
//   cargo test -p vize_language_server --test split_script_checker
//   node --test tests/tooling/lsp-experimental-router-params.test.ts
// A golden without a capture keeps its bytes. Everything derived from goldens
// and sources (identities, hunks, deltas, positions, digest constants) is
// recomputed, and a value that is still right keeps its exact bytes.
//
// Only the newest layer is refreshed: each owner names it through the golden it
// includes, and older layers stay frozen. Without `--record`, the newest source
// record is the one whose recorded files are unchanged, which is what `--check`
// verifies. After its helpers change, name it with `--record FILE`; `--base`
// (default: the merge base with origin/main) then supplies their predecessor
// sources.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual, parseArgs } from "node:util";

import { beforeSharedNamespace } from "../../../tests/_helpers/shared-namespace-output-transition.ts";
import { sha256 } from "../../../tests/differential/sha256.ts";
import { isEntrypoint } from "../../support/command-runtime.ts";
import { recordedSource } from "../../support/compat/content-mapper/reviewed-source.ts";
import { roleFolderPath } from "../../support/role-move-source.ts";
import { embeddedHunk, lineHunks, replayHunks, type Hunk } from "../../support/fixtures/hunks.ts";

type Identity = { bytes: number; sha256: string };
type RecordFile = { path: string; before: Identity; after: Identity; hunks: Hunk[] };
type SourceRecord = {
  files: RecordFile[];
  compiledPreambles: RecordFile[];
  generatedEdits?: Hunk[];
};
// Receipts keep fields this tool does not own.
type Json = any;
type Options = { capture?: string; base?: string; record?: string };

const records = "tests/_fixtures/tooling";
const router = "tests/_fixtures/differential/lsp/experimental-router-params-10518";
const projection = "language_tools/server/tests/davinci_ts40_projection_support";
const helperImports =
  "typechecker/generator/src/virtual_ts/helpers/declarations/content-mapper-type-imports.d.ts.txt";

/** Modules that authenticate a source record by its digest. */
const recordOwners = [
  ".x/support/compat/content-mapper",
  "typechecker/typechecker/tests/empty_vue_star_exports/membership/constructor_without_args/payload_update",
];

/** Producers whose golden is one whole captured text, named by its owner. */
const included = [
  {
    capture: "loose-targets.ts",
    owner: "typechecker/generator/src/virtual_ts/loose_is_listener_tests.rs",
    golden: /include_str!\(\s*"(loose_is_listener_tests\/current_output\/loose-targets[^"]*)"/u,
  },
  {
    capture: "split-script.ts",
    owner: "language_tools/server/tests/split_script_checker.rs",
    golden: /include_str!\(\s*"(fixtures\/split_script_checker[^"]*)"/u,
  },
];
const projections = [
  { capture: "options-api-slots.record", owner: "evidence.rs", lane: "slots" },
  { capture: "mixed-vue2.record", owner: "evidence/mixed_vue2.rs", lane: "mixed_vue2" },
];

const identity = (text: string): Identity => ({
  bytes: Buffer.byteLength(text),
  sha256: sha256(text),
});
const only = <T>(values: readonly T[], label: string): T => {
  assert.equal(values.length, 1, `${label}: expected one, found ${values.length}`);
  return values[0]!;
};
const captured = (text: string, pattern: RegExp, label: string): string => {
  const found = pattern.exec(text)?.[1];
  assert.ok(found, label);
  return found;
};

class Tree {
  readonly changed = new Map<string, string>();
  readonly root: string;
  readonly base: string | undefined;

  constructor(root: string, base: string | undefined) {
    this.root = root;
    this.base = base;
  }

  read(file: string): string {
    // A record names a producer by the path it had when the record was made.
    const source = () => recordedSource(file, pathToFileURL(`${this.root}/`));
    return this.changed.get(file) ?? fs.readFileSync(source(), "utf8");
  }

  atBase(file: string): string {
    const base =
      this.base ??
      execFileSync("git", ["merge-base", "HEAD", "origin/main"], {
        cwd: this.root,
        encoding: "utf8",
      }).trim();
    const show = (at: string) =>
      execFileSync("git", ["show", `${base}:${at}`], {
        cwd: this.root,
        encoding: "utf8",
        maxBuffer: 1 << 28,
      });
    const known = execFileSync("git", ["ls-tree", "--name-only", base, "--", file], {
      cwd: this.root,
      encoding: "utf8",
    }).trim();
    return show(known === "" ? roleFolderPath(file) : file);
  }

  write(file: string, next: string): void {
    if (this.read(file) !== next) this.changed.set(file, next);
  }

  /** Set the one digest literal `owner` pins `file` by, inside `scope` when given. */
  pin(file: string, owner: string, scope?: string): void {
    const text = this.read(owner);
    const part = scope ?? text;
    const digest = only([...part.matchAll(/"([0-9a-f]{64})"/gu)], `${owner}: ${file}`)[1]!;
    const pinned = part.replace(digest, sha256(this.read(file)));
    this.write(
      owner,
      text.replace(part, () => pinned),
    );
  }

  json(file: string, edit: (value: Json) => void): void {
    const text = this.read(file);
    const value = parse(text, file);
    edit(value);
    this.write(file, render(text, value));
  }
}

const render = (previous: string, value: Json): string =>
  JSON.stringify(value, null, 2) + (previous.endsWith("\n") ? "\n" : "");

function parse(text: string, file: string): Json {
  const value = JSON.parse(text);
  assert.equal(render(text, value), text, `${file} is not in the generated JSON layout`);
  return value;
}

/** Keep the recorded value when it equals the observed one, with its key order. */
const observed = (recorded: Json, actual: Json): Json =>
  isDeepStrictEqual(recorded, actual) ? recorded : actual;

function refresh(root: string, { capture, base, record }: Options): Tree {
  const tree = new Tree(root, base);
  const produced = (name: string): string | undefined => {
    const file = capture && path.join(capture, name);
    return file && fs.existsSync(file) ? fs.readFileSync(file, "utf8") : undefined;
  };

  for (const { capture: name, owner, golden } of included) {
    const text = produced(name);
    const file = path.join(path.dirname(owner), captured(tree.read(owner), golden, owner));
    if (text !== undefined) tree.write(file, text);
  }
  for (const entry of projections) refreshProjection(tree, entry, produced(entry.capture));
  refreshSourceRecord(tree, produced, record);
  return tree;
}

/** The newest projection record, its receipt and the receipt's digest constant. */
function refreshProjection(
  tree: Tree,
  { owner, lane }: (typeof projections)[number],
  text: string | undefined,
): void {
  const newest = captured(
    tree.read(path.join(projection, owner)),
    new RegExp(String.raw`record\.as_str\(\),\s*(?:super::)?(\w+)::${lane}\(`, "u"),
    `${owner}: newest ${lane} layer`,
  );
  const moduleFile = path.join(projection, "evidence", `${newest}.rs`);
  const module = tree.read(moduleFile);
  const body = captured(
    module,
    new RegExp(String.raw`fn ${lane}\(([\s\S]*?)\n\}`, "u"),
    `${newest}: ${lane}`,
  );
  const file = (name: string) =>
    path.join(
      projection,
      "evidence",
      captured(body, new RegExp(String.raw`"([^"]*\/${name})"`, "u"), `${newest}: ${name}`),
    );
  const record = path.normalize(file(String.raw`projection-record\.txt`));
  const receipt = path.normalize(file(String.raw`receipt\.json`));
  if (text !== undefined) tree.write(record, text);
  tree.json(receipt, (value) => {
    const texts = { predecessor: "", successor: "" };
    for (const side of ["predecessor", "successor"] as const) {
      const source = path.join(path.dirname(receipt), "..", value[side].path);
      texts[side] = tree.read(path.normalize(source));
      Object.assign(value[side], identity(texts[side]));
    }
    const delta = (read: (record: string) => number) =>
      read(texts.successor) - read(texts.predecessor);
    value.delta.canonGeneratedTextBytes = delta((text) => field(text, "canon", "text"));
    value.delta.contentMapperGeneratedTextBytes = delta((text) =>
      field(text, "content-mapper", "text"),
    );
    value.delta.maestroGeneratedTextBytes = delta((text) => field(text, "maestro", "text"));
    value.delta.contentMapperMappings = delta((text) => field(text, "content-mapper", "mappings"));
    value.delta.contentMapperAuthoredHits = delta((text) =>
      field(text, "content-mapper", "authored-hits"),
    );
  });
  tree.pin(receipt, moduleFile, body);
}

const field = (record: string, section: string, key: string): number => {
  const start = record.indexOf(`[${section}]\n`);
  assert.ok(start >= 0, section);
  return Number(
    captured(record.slice(start), new RegExp(`^${key}=(\\d+):`, "mu"), `${section}.${key}`),
  );
};

/** The record whose images are the current ones: no record continues it and no edit followed. */
function refreshSourceRecord(
  tree: Tree,
  produced: (name: string) => string | undefined,
  named: string | undefined,
): void {
  const parsed = fs
    .readdirSync(path.join(tree.root, records))
    .filter((name) => name.endsWith(".json"))
    .map((name) => path.join(records, name))
    .map((file) => ({ file, value: JSON.parse(tree.read(file)) as Partial<SourceRecord> }))
    .filter(
      ({ value }) => value.compiledPreambles?.length && value.files?.every((entry) => entry.hunks),
    );
  const strict = (value: Partial<SourceRecord>) => value.compiledPreambles!.at(-1)!;
  // A layer that removes its preamble addition by content carries no compiled
  // hunks; it continues the record whose images it names as predecessors.
  const predecessors = new Set(
    fs
      .readdirSync(path.join(tree.root, records), { recursive: true, encoding: "utf8" })
      .filter((name) => name.endsWith(".json"))
      .flatMap(
        (name) =>
          (JSON.parse(tree.read(path.join(records, name))) as { preamblePredecessors?: unknown })
            .preamblePredecessors,
      )
      .flatMap((row) => (row as Partial<Identity> | undefined)?.sha256 ?? []),
  );
  const { file } = only(
    parsed.filter(({ file, value }) =>
      named === undefined
        ? !predecessors.has(strict(value).after.sha256) &&
          !parsed.some(
            (other) => strict(other.value).before.sha256 === strict(value).after.sha256,
          ) &&
          // A layer without a source record may sit between two records,
          // so the newest one is also the one no later edit changed.
          value.files!.every((entry) =>
            isDeepStrictEqual(identity(tree.read(entry.path)), entry.after),
          )
        : path.normalize(named) === file,
    ),
    "newest source record",
  );
  tree.json(file, (value: SourceRecord) => {
    const compiled = value.compiledPreambles.map((entry) => ({
      entry,
      text: produced(entry.path.split("::").at(-1)!),
    }));
    for (const entry of value.files) {
      const after = tree.read(entry.path);
      const inverse = replayHunks(after, entry.hunks, "after");
      const current =
        inverse !== undefined &&
        isDeepStrictEqual(identity(inverse), entry.before) &&
        isDeepStrictEqual(identity(after), entry.after);
      const before = current ? inverse : tree.atBase(entry.path);
      entry.before = identity(before);
      entry.after = identity(after);
      // Compiled preambles embed the canonical texts whole, as one edit each.
      const whole = compiled.some(({ text }) => text?.includes(after.trimEnd()));
      if (!current) entry.hunks = whole ? [embeddedHunk(before, after)] : lineHunks(before, after);
      if (roleFolderPath(entry.path) === helperImports && value.generatedEdits)
        value.generatedEdits = exportListEdits(value.generatedEdits, before, after);
    }
    const embedded = compiledSourceHunks(
      value.files,
      (file) => tree.read(file),
      compiled.flatMap(({ text }) => (text === undefined ? [] : [text])),
    );
    for (const { entry, text } of compiled) {
      if (text === undefined) continue;
      const before = replayHunks(text, embedded, "after");
      assert.ok(before !== undefined, `${entry.path}: the capture holds each helper edit once`);
      // Older layers need not record a preamble image; the owning Rust test
      // peels every layer down to frozen bytes, so it authenticates this one.
      const predecessor = identity(before);
      Object.assign(entry, { before: predecessor, after: identity(text), hunks: embedded });
    }
  });
  for (const directory of recordOwners)
    for (const name of fs.readdirSync(path.join(tree.root, directory))) {
      const owner = path.join(directory, name);
      if (/\.(?:rs|ts)$/u.test(name) && tree.read(owner).includes(path.basename(file)))
        tree.pin(file, owner);
    }
}

const isCanonicalHelper = (file: string) =>
  file.endsWith(".txt") && roleFolderPath(file) !== helperImports && file.includes("/virtual_ts/");

/** Shared preambles embed the exported resolver, not its private per-SFC twin. */
export function compiledSourceHunks(
  files: readonly { path: string; hunks: Hunk[] }[],
  read: (file: string) => string,
  preambles: readonly string[],
): Hunk[] {
  const privateResolver =
    "typechecker/generator/src/virtual_ts/helpers/declarations/slot-resolver.d.ts.txt";
  return files.flatMap((entry) => {
    const place = roleFolderPath(entry.path);
    // Its declaration is also a suffix of `export type ...`; applying both
    // source edits would reverse the same compiled declaration twice.
    if (place === privateResolver || place === helperImports) return [];
    const whole = preambles.some((text) => text.includes(read(entry.path).trimEnd()));
    return whole || isCanonicalHelper(entry.path) ? entry.hunks : [];
  });
}

/** The helper names a declaration module re-exports, as one contiguous edit. */
function exportListEdits(recorded: Hunk[], before: string, after: string): Hunk[] {
  const names = (text: string) => [...text.matchAll(/^ {2}([$\w]+),$/gmu)].map(([, name]) => name!);
  const [old, next] = [names(before), names(after)];
  const joined = (list: string[]) => list.join(", ");
  if (replayHunks(joined(old), recorded, "before") === joined(next)) return recorded;
  let start = 0;
  while (old[start] === next[start]) start += 1;
  let end = 0;
  while (old.at(-1 - end) === next.at(-1 - end)) end += 1;
  const window = (list: string[]) =>
    joined(list.slice(Math.max(0, start - 1), list.length - Math.max(0, end - 1)));
  return [{ before: window(old), after: window(next) }];
}

async function refreshRouter(tree: Tree, capture: string | undefined): Promise<void> {
  const expected = (variant: string) => path.join(router, `${variant}.expected.json`);
  const layer = captured(
    tree.read(expected("lf")),
    /"lf\.valid\.([\w-]+)\.virtual\.ts\.txt"/u,
    "newest router layer",
  );
  const support = `tests/tooling/support/lsp/experimental-router-${layer}.ts`;
  // The certified edit reads the record from disk, so a pending one hides it.
  const certified =
    capture === undefined || tree.changed.size > 0
      ? undefined
      : (only(
          Object.entries(await import(pathToFileURL(path.join(tree.root, support)).href)).filter(
            ([name]) => name.startsWith("apply"),
          ),
          support,
        )[1] as (previous: Buffer) => Buffer);
  const receipt = path.join(router, `${layer}.json`);
  const receiptRows = JSON.parse(tree.read(receipt)).entries as Json[];
  for (const variant of ["lf", "crlf", "explicit"]) {
    for (const kind of ["valid", "invalid"] as const) {
      const file = path.join(router, `${variant}.${kind}.${layer}.virtual.ts.txt`);
      const observation = capture && path.join(capture, `router.${variant}.${kind}.json`);
      const packet: Json =
        observation && fs.existsSync(observation)
          ? JSON.parse(fs.readFileSync(observation, "utf8"))
          : undefined;
      // The session edits only the files it opens; the rest follow the certified edit.
      const row = receiptRows.find(({ current }) => current.file === path.basename(file));
      assert.ok(row, `${receipt}: ${file}`);
      if (packet) tree.write(file, beforeSharedNamespace(packet.generated));
      else if (certified) {
        const previous = Buffer.from(tree.read(path.join(router, row.previous.file)));
        tree.write(file, certified(previous).toString("utf8"));
      }
      tree.json(expected(variant), (value) => {
        value.generated[kind].sha256 = sha256(tree.read(file));
        if (!packet || kind !== "valid") return;
        value.requests = observed(value.requests, packet.requests);
        value.resolved = observed(value.resolved, packet.resolved);
      });
    }
  }
  tree.json(receipt, (value) => {
    for (const row of value.entries)
      for (const side of ["previous", "current"])
        Object.assign(row[side], identity(tree.read(path.join(router, row[side].file))));
    for (const [key, moved] of Object.entries<Json>(value.completionDataPositions)) {
      const text = tree.read(expected(key.split(":")[0]!));
      const positions = new Set([...text.matchAll(/"position": (\d+)/gu)].map(([, at]) => +at!));
      moved.after = only([...positions], `${key}: completion data position`);
    }
    for (const packet of value.expectedPackets ?? []) {
      assert.deepEqual(
        identity(tree.read(path.join(router, packet.previous.file))),
        {
          bytes: packet.previous.bytes,
          sha256: packet.previous.sha256,
        },
        "retain the complete previous expected packet",
      );
      Object.assign(packet.current, identity(tree.read(path.join(router, packet.current.file))));
    }
  });
  tree.pin(receipt, support);
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      check: { type: "boolean" },
      write: { type: "boolean" },
      capture: { type: "string" },
      base: { type: "string" },
      record: { type: "string" },
    },
  });
  assert.notEqual(Boolean(values.check), Boolean(values.write), "pass --check or --write");
  const root = path.resolve(import.meta.dirname, "../../..");
  const report = (tree: Tree) => {
    for (const [file, text] of tree.changed) {
      process.stdout.write(`${values.write ? "wrote" : "stale"} ${file}\n`);
      if (values.write) fs.writeFileSync(path.join(root, file), text);
      else process.exitCode = 1;
    }
    if (values.write) tree.changed.clear();
  };
  report(await refreshAll(root, values, values.write ? report : undefined));
}

/** Every refreshed file that differs from the working tree; `commit` may write the first part. */
export async function refreshAll(
  root: string,
  options: Options = {},
  commit?: (tree: Tree) => void,
): Promise<Tree> {
  const capture = options.capture && path.resolve(options.capture);
  const tree = refresh(root, { ...options, capture });
  commit?.(tree);
  await refreshRouter(tree, capture);
  return tree;
}

if (isEntrypoint(import.meta.url)) await main();
