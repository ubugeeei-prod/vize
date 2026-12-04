import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { asStringArray, parseJson } from "../../tools/support/json-value.ts";
import { decode, gitBlob, guardedOutput, hash, type SourceOptions } from "./source-identity.ts";

const physical = (value: fs.BigIntStats) => ({
  dev: String(value.dev),
  ino: String(value.ino),
  mode: String(value.mode),
  size: String(value.size),
  mtimeNs: String(value.mtimeNs),
  ctimeNs: String(value.ctimeNs),
});
export function readCallerFile(
  root: string,
  relative: string,
  expectedBlob: string,
  expectedMode: string,
) {
  assert(
    relative.length > 0 &&
      !path.isAbsolute(relative) &&
      relative.split("/").every((part) => part !== "" && part !== "." && part !== ".."),
  );
  const file = path.join(root, relative);
  assert.equal(fs.realpathSync(file), file);
  const before = fs.lstatSync(file, { bigint: true });
  assert(before.isFile() && !before.isSymbolicLink());
  assert.equal((before.mode & 0o111n) === 0n ? "100644" : "100755", expectedMode);
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  let bytes: Buffer;
  try {
    assert.deepEqual(physical(fs.fstatSync(fd, { bigint: true })), physical(before));
    bytes = fs.readFileSync(fd);
    assert.deepEqual(physical(fs.fstatSync(fd, { bigint: true })), physical(before));
  } finally {
    fs.closeSync(fd);
  }
  assert.deepEqual(physical(fs.lstatSync(file, { bigint: true })), physical(before));
  assert.equal(gitBlob(bytes), expectedBlob, `changed live caller bytes: ${relative}`);
  return {
    bytes,
    receipt: {
      path: relative,
      gitBlob: expectedBlob,
      sha256: hash(bytes),
      physical: physical(before),
    },
  };
}
type Expected = { path: string; mode: string; blob: string };
// Only immutable Git records are cached. Every validation reads every actual file again.
const expectedByRevision = new Map<string, Expected[]>();
export async function observeDriver(options: SourceOptions) {
  const root = fs.realpathSync(options.sourceRoot);
  assert.equal(root, options.sourceRoot);
  assert.match(options.revision, /^[a-f0-9]{40}$/u);
  const command = (suffix: string, argv: string[]) =>
    guardedOutput({ ...options, label: `${options.label}-${suffix}`, argv });
  assert.equal(
    decode(await command("head", ["git", "rev-parse", "HEAD"])).trim(),
    options.revision,
  );
  let expected = expectedByRevision.get(options.revision);
  if (!expected) {
    const closure = asStringArray(
      parseJson(
        decode(
          await command("closure", [
            "git",
            "show",
            `${options.revision}:.qualification/linked-editing/driver-closure.json`,
          ]),
        ),
      ),
    );
    assert(closure.length > 0 && new Set(closure).size === closure.length);
    for (const relative of closure)
      assert(!path.isAbsolute(relative) && !relative.split("/").includes(".."));
    const tree = decode(
      await command("inventory", [
        "git",
        "ls-tree",
        "-rz",
        "--full-tree",
        options.revision,
        "--",
        ".qualification/linked-editing",
        ...closure,
      ]),
    );
    assert(tree.endsWith("\0"));
    expected = tree
      .slice(0, -1)
      .split("\0")
      .map((line) => {
        const tab = line.indexOf("\t"),
          meta = line.slice(0, tab).split(" ");
        assert.equal(meta.length, 3);
        assert.equal(meta[1], "blob");
        assert(meta[0] === "100644" || meta[0] === "100755");
        return { path: line.slice(tab + 1), mode: meta[0], blob: meta[2]! };
      });
    for (const relative of closure)
      assert(
        expected.some((entry) => entry.path === relative),
        `missing immutable caller dependency ${relative}`,
      );
    expectedByRevision.set(options.revision, expected);
  }
  const retained = path.join(options.evidence, "retained-caller");
  fs.mkdirSync(retained, { recursive: true });
  const rows = expected.map((entry) => {
    assert(
      Date.now() < options.deadline,
      "caller custody exhausted the unchanged absolute deadline",
    );
    const observed = readCallerFile(root, entry.path, entry.blob, entry.mode),
      destination = path.join(retained, entry.path);
    if (fs.existsSync(destination)) assert.deepEqual(fs.readFileSync(destination), observed.bytes);
    else {
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.writeFileSync(destination, observed.bytes, { flag: "wx" });
    }
    return observed.receipt;
  });
  const receipt = {
    revision: options.revision,
    fileCount: rows.length,
    rows,
    sha256: hash(Buffer.from(JSON.stringify(rows))),
    scope:
      "closed live caller/transitive repository bytes; providers/toolchain separate; no atomic global-filesystem guarantee",
  };
  fs.writeFileSync(
    path.join(options.evidence, `${options.label}.json`),
    JSON.stringify(receipt, null, 2) + "\n",
    { flag: "wx" },
  );
  return receipt;
}
