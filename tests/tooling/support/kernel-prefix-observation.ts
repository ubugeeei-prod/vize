import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  writeFileSync,
} from "node:fs";
import { arch, platform, release } from "node:os";
import { join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import {
  kernelPrefixWitness,
  type CorpusChildren,
  type CorpusNodes,
} from "../../../tools/support/compat/github/canonical-corpus-logical-walk.ts";
import type { NativeObservation } from "../../../tools/support/compat/github/canonical-corpus-native-walk.ts";

const repository = fileURLToPath(new URL("../../../", import.meta.url));
const evidence = join(repository, "target/ci-evidence/kernel-prefix");
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const blob = (bytes: Buffer) =>
  createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
const owningSources = [
  "tests/tooling/davinci-canonical-corpus-kernel-prefix.test.ts",
  "tests/tooling/davinci-canonical-corpus-native-walk.test.mjs",
  "tests/tooling/davinci-canonical-corpus-vue-read-refusal.test.ts",
  "tests/tooling/support/kernel-prefix-observation.ts",
  "tests/tooling/support/kernel-prefix-assertions.ts",
  "tests/tooling/support/canonical-native-layout.ts",
  "tests/tooling/support/canonical-vue-read-fixture.ts",
  "tests/tooling/support/kernel-prefix-authored-metadata.ts",
  "tools/support/compat/github/canonical-corpus-logical-walk.ts",
  "tools/support/compat/github/canonical-corpus-native-walk.ts",
  "tools/support/compat/github/canonical-corpus-types.ts",
];

function sourceSnapshot() {
  const git = (...args: string[]) =>
    execFileSync("git", ["--no-replace-objects", ...args], {
      cwd: repository,
      encoding: "utf8",
    }).trim();
  const committed = new Map(
    git("ls-tree", "HEAD", "--", ...owningSources)
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [entry, name] = line.split("\t");
        return [name!, entry!.split(" ")[2]!] as const;
      }),
  );
  return {
    revision: git("rev-parse", "HEAD"),
    tree: git("rev-parse", "HEAD^{tree}"),
    directOwningSources: owningSources.map((path) => {
      const bytes = readFileSync(join(repository, path));
      return {
        path,
        sha256: sha256(bytes),
        blob: blob(bytes),
        committedBlob: committed.get(path) ?? null,
        matchesCommitted: committed.get(path) === blob(bytes),
        sourceBase64: bytes.toString("base64"),
      };
    }),
  };
}

function fixtureCensus(root: string, nodes: CorpusNodes, children: CorpusChildren) {
  return [...nodes.values()].map((node) => {
    const path = join(root, node.path);
    const stat = lstatSync(path);
    const bytes =
      node.mode === "120000"
        ? readlinkSync(path, { encoding: "buffer" })
        : node.mode === "100644" || node.mode === "100755"
          ? readFileSync(path)
          : null;
    if (node.mode === "120000") assert(stat.isSymbolicLink());
    else if (bytes) assert(stat.isFile());
    else assert(stat.isDirectory());
    if (bytes) assert.equal(blob(bytes), node.id, "authored fixture bytes changed");
    return {
      ...node,
      physicalMode: stat.mode,
      children: [...(children.get(node.path) ?? [])],
      ...(bytes
        ? { bytes: bytes.length, sha256: sha256(bytes), sourceBase64: bytes.toString("base64") }
        : {}),
    };
  });
}

// These are diagnostic observations of an authored unit fixture. They do not
// qualify a real external corpus or prove boundary-only row completeness.
// The observer runs before collector qualification, including on refusal.
export function kernelPrefixObserver(
  label: string,
  root: string,
  nodes: CorpusNodes,
  children: CorpusChildren,
) {
  assert.match(label, /^[a-z-]+$/u);
  return (raw: NativeObservation) => {
    mkdirSync(evidence, { recursive: true });
    const directory = mkdtempSync(join(evidence, `${label}-`));
    const save = (name: string, value: unknown) =>
      writeFileSync(join(directory, name), `${JSON.stringify(value, null, 2)}\n`);
    // Preserve unmodified observations first, even if later census/source
    // capture cannot complete. No failure row is inferred or normalized.
    save("raw.json", raw);
    const metadata = new Map((raw.metadata ?? []).map((row) => [row.path, row]));
    // Witness diagnostics are additional data; raw.json retains every row.
    const witnesses = raw.rejected.flatMap((row) => {
      const parent = posix.dirname(row.path);
      const witness = kernelPrefixWitness(nodes, row.path, parent);
      return witness ? [{ ...witness, precedingMetadata: metadata.get(parent) ?? null }] : [];
    });
    save("fixture.json", {
      schema: "vize.kernel-prefix-authored-unit-observation.v1",
      qualification: "diagnostic only; no real-corpus or native-collector credit",
      label,
      root,
      runtime: {
        node: process.version,
        executable: process.execPath,
        platform: platform(),
        arch: arch(),
        release: release(),
      },
      source: sourceSnapshot(),
      authoredFixtureCensus: fixtureCensus(root, nodes, children),
      observedPrefixWitnesses: witnesses,
      successfulFollows: raw.successfulFollows,
    });
    return directory;
  };
}
