import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { capture } from "./capture.ts";

export type SourceOptions = {
  sourceRoot: string;
  evidence: string;
  label: string;
  revision: string;
  tree?: string;
  deadline: number;
  env: NodeJS.ProcessEnv;
};
export type SourceObservation = {
  sourceRoot: string;
  revision: string;
  tree: string;
  entries: number;
  contentSha256: string;
  physicalSha256: string;
  manifest: string;
  manifestSha256: string;
  configurationSha256: string;
};
export const hash = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
export const decode = (bytes: Buffer) => new TextDecoder("utf-8", { fatal: true }).decode(bytes);

/** The existing kernel saves raw FD bytes/status/group disposition before this admission. */
export async function guardedOutput(options: {
  sourceRoot: string;
  evidence: string;
  label: string;
  argv: string[];
  deadline: number;
  env: NodeJS.ProcessEnv;
}): Promise<Buffer> {
  const result = await capture({ ...options, cwd: options.sourceRoot });
  assert.equal(result.passed, true, `command ${options.label} did not finish cleanly`);
  assert.equal(result.code, 0);
  assert.equal(result.exitSignal, null);
  assert.equal(result.drained, true);
  const prefix = path.join(options.evidence, options.label);
  assert.deepEqual(fs.readFileSync(prefix + ".status"), Buffer.from("0\n"));
  return fs.readFileSync(prefix + ".stdout");
}

function facts(stat: fs.BigIntStats) {
  return {
    dev: String(stat.dev),
    ino: String(stat.ino),
    mode: String(stat.mode),
    size: String(stat.size),
    mtimeNs: String(stat.mtimeNs),
    ctimeNs: String(stat.ctimeNs),
  };
}
function sameRead(before: fs.BigIntStats, after: fs.BigIntStats) {
  assert.deepEqual(facts(after), facts(before), "a consumed filesystem object changed during read");
}
export function gitBlob(bytes: Buffer) {
  return createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
}
type Expected = { path: string; gitMode: string; gitBlob: string; kind: string };
type Inventory = { records: Expected[]; manifest: string; sha256: string; inputs: string };
const inventories = new Map<string, Inventory>();

async function expectedInventory(options: SourceOptions, revision: string, tree: string) {
  const key = JSON.stringify([options.sourceRoot, revision, tree]);
  const previous = inventories.get(key);
  if (previous) {
    assert.equal(hash(fs.readFileSync(previous.manifest)), previous.sha256);
    return previous;
  }
  const raw = await guardedOutput({
    ...options,
    label: options.label + "-expected-tree",
    argv: ["git", "ls-tree", "-r", "-z", tree],
  });
  const entries = decode(raw).split("\0");
  assert.equal(entries.pop(), "");
  const records = entries.map((entry) => {
    const match = /^(100644|100755|120000|160000) (blob|commit) ([a-f0-9]{40})\t(.+)$/u.exec(entry);
    assert(match, "only a closed immutable Git tree entry is admitted");
    const [, gitMode, type, gitBlob, name] = match;
    assert.equal(type, gitMode === "160000" ? "commit" : "blob");
    components(name!);
    return {
      path: name!,
      gitMode: gitMode!,
      gitBlob: gitBlob!,
      kind:
        gitMode === "160000"
          ? "opaque-gitlink"
          : gitMode === "120000"
            ? "literal-symlink"
            : "regular-file",
    };
  });
  const manifest = path.join(options.evidence, options.label + ".expected.jsonl");
  const bytes = records.map((record) => JSON.stringify(record) + "\n").join("");
  fs.writeFileSync(manifest, bytes, { flag: "wx" });
  const inventory = { records, manifest, sha256: hash(bytes), inputs: manifest + ".input-bytes" };
  inventories.set(key, inventory);
  return inventory;
}

function retainInput(directory: string, bytes: Buffer) {
  fs.mkdirSync(directory, { recursive: true });
  assert.equal(fs.realpathSync(directory), path.resolve(directory));
  const file = path.join(directory, hash(bytes));
  const previous = fs.lstatSync(file, { throwIfNoEntry: false });
  if (previous) {
    assert(previous.isFile() && !previous.isSymbolicLink());
    const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    try {
      assert.deepEqual(fs.readFileSync(fd), bytes);
    } finally {
      fs.closeSync(fd);
    }
  } else fs.writeFileSync(file, bytes, { flag: "wx" });
  return file;
}
function components(name: string) {
  assert(name.length > 0 && !path.isAbsolute(name) && !name.includes("\\"));
  const result = name.split("/");
  assert(
    result.every((part) => part !== "" && part !== "." && part !== ".." && !part.includes("\0")),
  );
  return result;
}

/** Each component is opened relative to this observation's own directory FD on Linux. */
function readTracked(root: number, name: string, gitMode: string) {
  const parts = components(name),
    opened: number[] = [];
  let parent = root;
  try {
    for (const part of parts.slice(0, -1)) {
      parent = fs.openSync(
        `/proc/self/fd/${parent}/${part}`,
        fs.constants.O_RDONLY | fs.constants.O_DIRECTORY | fs.constants.O_NOFOLLOW,
      );
      opened.push(parent);
    }
    const anchored = `/proc/self/fd/${parent}/${parts.at(-1)!}`;
    if (gitMode === "160000") {
      // Gitlink contents are outside this byte observation, including uninitialized links.
      const present = fs.lstatSync(anchored, { bigint: true, throwIfNoEntry: false });
      assert(!present || (present.isDirectory() && !present.isSymbolicLink()));
      return { bytes: undefined, stat: present ? facts(present) : null, kind: "opaque-gitlink" };
    }
    const before = fs.lstatSync(anchored, { bigint: true });
    if (gitMode === "120000") {
      assert(before.isSymbolicLink());
      const bytes = fs.readlinkSync(anchored, { encoding: "buffer" });
      sameRead(before, fs.lstatSync(anchored, { bigint: true }));
      return { bytes, stat: facts(before), kind: "literal-symlink" };
    }
    assert(gitMode === "100644" || gitMode === "100755");
    assert(before.isFile() && !before.isSymbolicLink());
    const fd = fs.openSync(anchored, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    try {
      sameRead(before, fs.fstatSync(fd, { bigint: true }));
      const bytes = fs.readFileSync(fd);
      sameRead(before, fs.fstatSync(fd, { bigint: true }));
      sameRead(before, fs.lstatSync(anchored, { bigint: true }));
      assert.equal((Number(before.mode) & 0o111) !== 0, gitMode === "100755");
      return { bytes, stat: facts(before), kind: "regular-file" };
    } finally {
      fs.closeSync(fd);
    }
  } finally {
    for (const fd of opened.reverse()) fs.closeSync(fd);
  }
}

function configurationPaths(root: string, env: NodeJS.ProcessEnv) {
  const result = new Set<string>();
  for (let current = root; ; current = path.dirname(current)) {
    for (const name of ["config", "config.toml"]) result.add(path.join(current, ".cargo", name));
    if (path.dirname(current) === current) break;
  }
  assert(env.HOME, "HOME is required and must be preserved");
  assert(path.isAbsolute(env.HOME));
  if (env.CARGO_HOME) assert(path.isAbsolute(env.CARGO_HOME));
  for (const name of ["config", "config.toml"])
    result.add(path.join(env.CARGO_HOME ?? path.join(env.HOME, ".cargo"), name));
  return [...result].sort();
}

/** Re-reads actual bytes, including restored-mtime edits; there is no source hash cache. */
export async function observeSource(options: SourceOptions): Promise<SourceObservation> {
  assert.equal(process.platform, "linux");
  assert.match(options.revision, /^[a-f0-9]{40}$/);
  const root = path.resolve(options.sourceRoot);
  assert.equal(fs.realpathSync(root), root, "source path must be physical");
  assert.equal(options.env.HOME, process.env.HOME, "HOME must be preserved");
  fs.mkdirSync(options.evidence, { recursive: true });
  const command = async (suffix: string, args: string[]) =>
    guardedOutput({
      ...options,
      sourceRoot: root,
      label: `${options.label}-${suffix}`,
      argv: ["git", ...args],
    });
  const revision = decode(await command("head", ["rev-parse", "HEAD"])).trim();
  const tree = decode(await command("tree", ["rev-parse", "HEAD^{tree}"])).trim();
  assert.equal(revision, options.revision);
  assert.match(tree, /^[a-f0-9]{40}$/);
  if (options.tree) assert.equal(tree, options.tree);
  const status = await command("status", ["status", "--porcelain=v1", "--untracked-files=all"]);
  const diff = await command("diff", ["diff", "--no-ext-diff", "--binary", "HEAD", "--"]);
  const staged = await command("staged", [
    "diff",
    "--cached",
    "--no-ext-diff",
    "--binary",
    "HEAD",
    "--",
  ]);
  assert.equal(status.length, 0, "source checkout must be clean");
  assert.equal(diff.length, 0, "source/index must match the exact commit");
  assert.equal(staged.length, 0, "the actual current index must match the exact commit");
  const expected = await expectedInventory({ ...options, sourceRoot: root }, revision, tree);
  const controls = path.join(options.evidence, options.label + ".control-files.jsonl");
  const fd = fs.openSync(controls, "wx"),
    sourceFD = fs.openSync(
      root,
      fs.constants.O_RDONLY | fs.constants.O_DIRECTORY | fs.constants.O_NOFOLLOW,
    );
  const rootBefore = fs.fstatSync(sourceFD, { bigint: true });
  const content = createHash("sha256");
  const physical = createHash("sha256");
  const retainedNames = new Set([
    "Cargo.toml",
    "Cargo.lock",
    "package.json",
    "pnpm-lock.yaml",
    "package-lock.json",
    "yarn.lock",
    "bun.lock",
    "bun.lockb",
    "go.mod",
    "go.sum",
    "rust-toolchain",
    "rust-toolchain.toml",
    "config.toml",
  ]);
  let count = 0;
  try {
    for (const entry of expected.records) {
      assert(Date.now() < options.deadline, "source custody exhausted the shared work deadline");
      const { path: name, gitMode, gitBlob: expectedBlob } = entry;
      const observed = readTracked(sourceFD, name, gitMode);
      const row = {
        path: name,
        gitMode,
        gitBlob: expectedBlob,
        ...observed,
        bytes: undefined,
        actualGitBlob: observed.bytes ? gitBlob(observed.bytes) : null,
        sha256: observed.bytes ? hash(observed.bytes) : null,
      };
      physical.update(JSON.stringify(row) + "\n");
      if (observed.bytes && retainedNames.has(path.posix.basename(name))) {
        const body = retainInput(expected.inputs, observed.bytes);
        fs.writeFileSync(fd, JSON.stringify({ ...row, body }) + "\n");
      }
      if (observed.bytes && row.actualGitBlob !== expectedBlob)
        fs.writeFileSync(
          path.join(options.evidence, options.label + "-mismatch.bin"),
          observed.bytes,
          { flag: "wx" },
        );
      if (observed.bytes)
        assert.equal(row.actualGitBlob, expectedBlob, `changed source bytes: ${name}`);
      content.update(JSON.stringify([name, gitMode, expectedBlob, row.sha256]) + "\n");
      count++;
    }
    sameRead(rootBefore, fs.lstatSync(root, { bigint: true }));
  } finally {
    fs.closeSync(sourceFD);
    fs.closeSync(fd);
  }
  const configurations: Array<{
    path: string;
    state?: "absent";
    sha256?: string;
    physical?: ReturnType<typeof facts>;
  }> = [];
  for (const [index, file] of configurationPaths(root, options.env).entries()) {
    const stat = fs.lstatSync(file, { bigint: true, throwIfNoEntry: false });
    if (!stat) {
      configurations.push({ path: file, state: "absent" });
      continue;
    }
    assert.equal(fs.realpathSync(path.dirname(file)), path.dirname(file));
    assert(stat.isFile() && !stat.isSymbolicLink(), "Cargo config must be a physical regular file");
    const configFD = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    let bytes: Buffer;
    try {
      sameRead(stat, fs.fstatSync(configFD, { bigint: true }));
      bytes = fs.readFileSync(configFD);
      sameRead(stat, fs.fstatSync(configFD, { bigint: true }));
      sameRead(stat, fs.lstatSync(file, { bigint: true }));
    } finally {
      fs.closeSync(configFD);
    }
    fs.writeFileSync(
      path.join(options.evidence, `${options.label}-cargo-config-${index}.bin`),
      bytes,
      { flag: "wx" },
    );
    configurations.push({ path: file, sha256: hash(bytes), physical: facts(stat) });
  }
  const environment = Object.fromEntries(
    Object.entries(options.env).filter(
      ([key]) =>
        /^(?:CARGO(?:_|$)|RUST(?:C|UP|FLAGS|DOC)|HOME$)/u.test(key) &&
        !/(?:TOKEN|PASSWORD|SECRET|CREDENTIAL|AUTH)/u.test(key),
    ),
  );
  const observation = {
    sourceRoot: root,
    revision,
    tree,
    entries: count,
    contentSha256: content.digest("hex"),
    manifest: expected.manifest,
    manifestSha256: expected.sha256,
    physicalSha256: physical.digest("hex"),
    configurationSha256: hash(
      JSON.stringify({
        configurations: configurations.map(({ physical: _, ...row }) => row),
        environment,
      }),
    ),
  };
  fs.writeFileSync(
    path.join(options.evidence, options.label + ".source.json"),
    JSON.stringify(
      {
        ...observation,
        configurations,
        environment,
        controls,
        controlsSha256: hash(fs.readFileSync(controls)),
        expectedInventoryPolicy:
          "Only immutable Git records are cached by exact root/commit/tree; every actual file mode/byte read is fresh. Control bytes are deduplicated after fresh reads, never used as filesystem validation.",
        gitlinks:
          "Opaque commit/path/presence only; no gitlink dependency/provider contents admitted.",
      },
      null,
      2,
    ) + "\n",
    { flag: "wx" },
  );
  return observation;
}

export function assertSameSource(before: SourceObservation, after: SourceObservation): void {
  for (const key of [
    "sourceRoot",
    "revision",
    "tree",
    "entries",
    "contentSha256",
    "configurationSha256",
  ] as const)
    assert.equal(after[key], before[key], `source ${key} changed`);
}
