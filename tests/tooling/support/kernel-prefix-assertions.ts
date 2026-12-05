import assert from "node:assert/strict";
import { join, posix } from "node:path";
import {
  kernelPrefixWitness,
  pathOrder,
  qualifyKernelBoundary,
  resolveLogical,
  walkCommittedGraph,
  type CorpusChildren,
  type CorpusNodes,
  type VueFile,
} from "../../../tools/support/compat/github/canonical-corpus-logical-walk.ts";
import {
  collectNativePhysical,
  type NativeObservation,
} from "../../../tools/support/compat/github/canonical-corpus-native-walk.ts";
import type { MetadataEntry } from "../../../tools/support/compat/github/canonical-corpus-types.ts";

// Replay every observed metadata decision, including failed stats. This oracle
// describes the raw fixture walk; it never authorizes corpus admission.
export function inspectKernelObservation(
  root: string,
  nodes: CorpusNodes,
  children: CorpusChildren,
  raw: NativeObservation,
  expectedFiles: (firstRejected: number) => VueFile[],
) {
  assert(raw.metadata);
  const witnesses = raw.rejected.flatMap(
    (row) => kernelPrefixWitness(nodes, row.path, posix.dirname(row.path)) ?? [],
  );
  assert.equal(witnesses.length, 1);
  for (const witness of witnesses) {
    const preceding: MetadataEntry | undefined = raw.metadata.find(
      (row) => row.path === witness.preceding.path,
    );
    assert(preceding);
    assert.equal(preceding?.isDirectory, true, "Missing actual successful parent stat");
    assert.equal(preceding.error, undefined);
    assert.equal(witness.preceding.followed + 1, witness.followed);
  }
  const boundary = qualifyKernelBoundary(
    nodes,
    raw.rejected,
    raw.successfulFollows,
    witnesses,
    raw.metadata,
  );
  const expected = new Map(expectedFiles(boundary.firstRejected).map((row) => [row[0], row]));
  const files: VueFile[] = [];
  const rejected: NativeObservation["rejected"] = [];
  const ready: VueFile[] = [];
  let cursor = 0;
  let successfulFollows = 0;
  const visit = (logical: string, physical: string) => {
    for (const name of [...children.get(physical)!].sort(pathOrder)) {
      if (["node_modules", "_git-worktrees"].includes(name)) continue;
      const path = logical ? `${logical}/${name}` : name;
      const row = raw.metadata![cursor++];
      assert(row, `Missing raw metadata: ${path}`);
      assert.equal(row.path, path, "Raw metadata order changed");
      const node = resolveLogical(nodes, path);
      const directory = ["40000", "160000"].includes(node.mode);
      if (row.error) {
        assert.equal(row.isDirectory, undefined, "Failed metadata cannot become readiness");
        assert.equal(row.error.code, "ELOOP");
        assert.equal(row.error.syscall, "stat");
        assert.equal(row.error.path, join(root, path));
        assert(Number.isSafeInteger(row.error.errno) && row.error.errno! < 0);
        assert.equal(row.followed, node.followed);
        rejected.push({ path, code: "ELOOP", followed: node.followed });
      } else assert.equal(row.isDirectory, directory, "Successful fixture metadata changed");
      if (row.isDirectory) {
        if (nodes.has(path)) {
          assert.equal(row.followed, node.followed);
          successfulFollows = Math.max(successfulFollows, node.followed);
        } else assert.equal(row.followed, undefined, "Aliases retain their original raw stat row");
        visit(path, node.path);
      } else if (posix.extname(name) === ".vue") {
        const tuple = expected.get(path);
        assert(tuple, `Vue path lies outside the independent fixture layout: ${path}`);
        assert.equal(tuple[3], node.id);
        assert.equal(row.followed, node.followed);
        files.push(tuple);
        // This mirrors the raw whole-read counter, never a successful stat.
        successfulFollows = Math.max(successfulFollows, node.followed);
        if (!row.error) ready.push(tuple);
      }
    }
  };
  visit("", "");
  assert.equal(cursor, raw.metadata.length, "Extra raw metadata rows");
  assert.deepEqual(rejected, raw.rejected, "Raw refusal order/count/provenance changed");
  assert.deepEqual(files, raw.files, "Raw ordered whole Vue tuples changed");
  assert.equal(successfulFollows, raw.successfulFollows);
  const refusalCauses = raw.metadata.flatMap((row) => {
    if (!row.error) return [];
    const node = resolveLogical(nodes, row.path);
    if (posix.extname(row.path) === ".vue") return [{ path: row.path, reason: "refused Vue stat" }];
    if (["40000", "160000"].includes(node.mode) && node.followed < boundary.firstRejected)
      return [{ path: row.path, reason: "refused directory below witnessed boundary" }];
    if (
      node.followed + 1 < boundary.firstRejected &&
      !boundary.leafRefusals?.some((proof) => proof.path === row.path)
    )
      return [{ path: row.path, reason: "unproven earlier ignored leaf refusal" }];
    return [];
  });
  if (!refusalCauses.length)
    assert.deepEqual(
      raw.files,
      expectedFiles(boundary.firstRejected),
      "Refusal-free layout must be complete",
    );
  return { boundary, witnesses, ready, refusalCauses };
}

export function captureKernelObservation(
  root: string,
  nodes: CorpusNodes,
  children: CorpusChildren,
  expectedFiles: (firstRejected: number) => VueFile[],
  observe: (raw: NativeObservation) => unknown,
) {
  let raw: NativeObservation | undefined;
  let accepted: ReturnType<typeof collectNativePhysical> | undefined;
  let failure: unknown;
  try {
    accepted = collectNativePhysical(root, nodes, children, (value) => {
      raw = value;
      observe(value);
    });
  } catch (error) {
    failure = error;
  }
  assert(raw, "A rejected fixture must retain its first observation");
  const inspected = inspectKernelObservation(root, nodes, children, raw, expectedFiles);
  let committed: ReturnType<typeof walkCommittedGraph> | undefined;
  let refusal: unknown;
  try {
    committed = walkCommittedGraph(nodes, children, inspected.boundary);
  } catch (error) {
    refusal = error;
  }
  if (inspected.refusalCauses.length) {
    assert(refusal instanceof assert.AssertionError, "Unexpected committed fixture refusal");
    assert.match(
      refusal.message,
      /^(Unreadable committed Vue input|Committed kernel boundary paths changed)(?:\n|$)/u,
    );
    assert(failure instanceof assert.AssertionError, "The producer must refuse the same capture");
    for (const key of ["message", "code", "actual", "expected", "operator"] as const)
      assert.deepEqual(failure[key], refusal[key], `Strict ${key} refusal changed`);
    assert.equal(accepted, undefined, "Failed metadata must not gain inventory admission");
  } else {
    assert.equal(
      refusal,
      undefined,
      "A layout with no independently observed refusal cause must be admitted",
    );
    assert.equal(failure, undefined);
    assert(accepted && committed);
    assert.deepEqual(accepted.files, expectedFiles(inspected.boundary.firstRejected));
    assert.deepEqual(
      committed.files,
      accepted.files.map(([path, , , blob]) => [path, blob]),
    );
  }
  return { ...inspected, raw, accepted, refusal };
}
