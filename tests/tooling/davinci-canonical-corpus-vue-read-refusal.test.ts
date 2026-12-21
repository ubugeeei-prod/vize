import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { release, tmpdir } from "node:os";
import { join, posix } from "node:path";
import { test } from "node:test";
import {
  finiteCommittedInventory,
  kernelPrefixWitness,
  qualifyKernelBoundary,
  resolveLogical,
  walkCommittedGraph,
} from "../../tools/support/compat/github/canonical-corpus-logical-walk.ts";
import type {
  MetadataEntry,
  NativeObservation,
} from "../../tools/support/compat/github/canonical-corpus-types.ts";
import { counterexample, fixture } from "./support/canonical-vue-read-fixture.ts";
import {
  captureKernelObservation,
  inspectKernelObservation,
} from "./support/kernel-prefix-assertions.ts";
import { authoredKernelMetadata } from "./support/kernel-prefix-authored-metadata.ts";
import { kernelPrefixObserver } from "./support/kernel-prefix-observation.ts";

type StatArguments = Parameters<typeof fs.statSync>;
type StatTail = StatArguments extends [unknown, ...infer Rest] ? Rest : never;

await test("authored N=41 metadata requires admission of all 480 Vue tuples", (context) => {
  const root = fs.mkdtempSync(join(tmpdir(), "canonical-authored-positive-"));
  try {
    const { nodes, children, expectedFiles } = fixture(root);
    const authored = authoredKernelMetadata(root, nodes, children, 41);
    const byPath = new Map(authored.map((row) => [join(root, row.path), row]));
    const calls: string[] = [];
    const stat = fs.statSync;
    context.mock.method(fs, "statSync", (path: StatArguments[0], ...args: StatTail) => {
      const row = typeof path === "string" ? byPath.get(path) : undefined;
      if (!row) return stat(path, ...args);
      calls.push(row.path);
      if (row.error) throw Object.assign(new Error(row.error.message), row.error);
      // Successful metadata belongs to this authored model. Its physical
      // regular-file/directory result comes from the fresh canonical source.
      return stat(join(root, resolveLogical(nodes, row.path).path), ...args);
    });
    syncBuiltinESMExports();
    const actual = captureKernelObservation(
      root,
      nodes,
      children,
      expectedFiles,
      kernelPrefixObserver("authored-positive", root, nodes, children),
    );
    assert(actual.accepted);
    assert.equal(actual.refusal, undefined);
    assert.deepEqual(actual.refusalCauses, []);
    assert.equal(actual.boundary.firstRejected, 41);
    assert.equal(actual.ready.length, 480);
    assert.deepEqual(actual.raw.metadata, authored);
    assert.deepEqual(
      calls,
      authored.map((row) => row.path),
    );
    assert.deepEqual(actual.accepted.files, expectedFiles(41));
    assert.equal(actual.accepted.files.length, 480);
    const at = (depth: number, name: string) =>
      `jellyfin-vue/${"packaging/deb/root/".repeat(depth)}${name}`;
    assert.deepEqual(actual.raw.rejected, [
      { path: at(39, "a-chain"), code: "ELOOP", followed: 41 },
      { path: at(40, "a-chain"), code: "ELOOP", followed: 42 },
      { path: at(40, "b-chain"), code: "ELOOP", followed: 41 },
      { path: at(40, "copy"), code: "ELOOP", followed: 41 },
      { path: at(40, "packaging/deb/root"), code: "ELOOP", followed: 41 },
    ]);
  } finally {
    context.mock.restoreAll();
    syncBuiltinESMExports();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

await test("the immutable Linux refusal retains every raw stat error and the complete authored Vue vector", () => {
  const { raw, captured, nodes, children, expectedFiles } = counterexample();
  const witnesses = captured.observedPrefixWitnesses.map(
    ({ precedingMetadata: _precedingMetadata, ...row }) => row,
  );
  const boundary = qualifyKernelBoundary(nodes, raw.rejected, raw.successfulFollows, witnesses);
  assert.equal(boundary.firstRejected, 41);
  assert.deepEqual(raw.files, expectedFiles(41));
  assert.equal(raw.files.length, 480);
  const vue = raw.rejected.filter((row) => posix.extname(row.path) === ".vue");
  assert.deepEqual(
    vue.map((row) => row.followed),
    [40, 38],
  );
  for (const row of vue) {
    const metadata = raw.metadata!.find((entry) => entry.path === row.path)!;
    assert.equal(metadata.isDirectory, undefined);
    assert.equal(metadata.error?.code, "ELOOP");
    assert.equal(metadata.error?.syscall, "stat");
    assert.equal(metadata.error?.errno, -40);
    assert.equal(metadata.followed, row.followed);
    const source = resolveLogical(nodes, row.path);
    assert.equal(source.mode, "100644");
    assert.equal(source.allowed, true);
    assert.equal(raw.files.find(([path]) => path === row.path)?.[3], source.id);
  }
  for (const source of captured.source.directOwningSources) {
    const bytes = Buffer.from(source.sourceBase64, "base64");
    assert.equal(createHash("sha256").update(bytes).digest("hex"), source.sha256);
    assert.equal(
      createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex"),
      source.blob,
    );
    assert.equal(source.blob, source.committedBlob);
    assert.equal(source.matchesCommitted, true);
  }
  // The historical capture has no future descriptor proof. Preserve its
  // strict refusal; fresh replay evidence cannot retroactively qualify it.
  assert.throws(
    () => walkCommittedGraph(nodes, children, boundary),
    /Unreadable committed Vue input/,
  );
});

await test("owned Vue stat refusals remain fatal even when independent whole reads succeed", (context) => {
  const root = fs.mkdtempSync(join(tmpdir(), "canonical-vue-read-"));
  try {
    const { nodes, children, expectedFiles } = fixture(root);
    // Fresh low-prefix refusals replay the two kinds of leaf from the capture.
    // Their counts belong to this authored control, not the historical event.
    const refused = [
      `jellyfin-vue/${"packaging/deb/root/".repeat(3)}src/Z.vue`,
      `jellyfin-vue/${"packaging/deb/root/".repeat(1)}src/\ue000.vue`,
    ];
    const stat = fs.statSync;
    context.mock.method(fs, "statSync", (path: StatArguments[0], ...args: StatTail) => {
      if (typeof path === "string" && refused.some((logical) => path === join(root, logical)))
        throw Object.assign(new Error(`authored replay of retained Vue stat ELOOP: ${path}`), {
          code: "ELOOP",
          errno: -40,
          syscall: "stat",
          path,
        });
      return stat(path, ...args);
    });
    syncBuiltinESMExports();
    const { raw, accepted, refusal } = captureKernelObservation(
      root,
      nodes,
      children,
      expectedFiles,
      () => {},
    );
    assert.equal(accepted, undefined);
    assert(refusal instanceof assert.AssertionError);
    assert(raw?.metadata);
    const observed = inspectKernelObservation(root, nodes, children, raw, expectedFiles);
    assert.equal(raw.successfulFollows, observed.boundary.firstRejected - 1);
    assert.deepEqual(
      raw.rejected.filter((row) => refused.includes(row.path)).map((row) => row.path),
      refused,
    );
    for (const path of refused) {
      const metadata: MetadataEntry = raw.metadata.find((row) => row.path === path)!;
      assert.equal(metadata.isDirectory, undefined, "A failed stat never becomes readiness");
      assert.equal(metadata.error?.code, "ELOOP");
      assert.equal(metadata.error?.path, join(root, path));
      assert.equal(metadata.leafRefusal, undefined, "Vue reads receive no ignored-leaf authority");
      assert(
        raw.files.some(([logical]) => logical === path),
        "The independent whole read succeeds",
      );
    }
  } finally {
    context.mock.restoreAll();
    syncBuiltinESMExports();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

await test("the observation harness keeps all 480 tuples while both refused stats remain unready", () => {
  const { raw, captured, nodes, children, expectedFiles } = counterexample();
  const before = JSON.stringify(raw);
  const observed = inspectKernelObservation(captured.root, nodes, children, raw, expectedFiles);
  assert.equal(observed.ready.length, 478);
  assert.deepEqual(
    observed.refusalCauses,
    raw.rejected
      .filter((row) => posix.extname(row.path) === ".vue")
      .map((row) => ({ path: row.path, reason: "refused Vue stat" })),
  );
  assert.deepEqual(observed.boundary.rejected, raw.rejected);
  const refused = raw.rejected.filter((row) => posix.extname(row.path) === ".vue");
  for (const row of refused)
    assert.equal(
      observed.ready.some(([path]) => path === row.path),
      false,
    );
  assert.equal(JSON.stringify(raw), before, "No refusal or whole-read row is normalized");
  for (const tamper of [
    (value: NativeObservation) => {
      value.metadata!.find((row) => row.path === refused[0].path)!.isDirectory = false;
    },
    (value: NativeObservation) => {
      value.metadata!.find((row) => row.path === refused[0].path)!.error!.code = "ENOENT";
    },
    (value: NativeObservation) => {
      value.rejected.reverse();
    },
    (value: NativeObservation) => {
      value.rejected.find((row) => row.path === refused[0].path)!.followed -= 1;
    },
    (value: NativeObservation) => {
      value.files.splice(
        value.files.findIndex(([path]) => path === refused[0].path),
        1,
      );
    },
    (value: NativeObservation) => {
      value.files[0][1] = "0".repeat(64);
    },
    (value: NativeObservation) => {
      value.metadata!.splice(1, 1);
    },
  ]) {
    const changed = structuredClone(raw);
    tamper(changed);
    assert.throws(() =>
      inspectKernelObservation(captured.root, nodes, children, changed, expectedFiles),
    );
  }
});

await test("each leaf and alias family measures its own actual successful prefixes and first refusal", () => {
  const root = fs.mkdtempSync(join(tmpdir(), "canonical-vue-families-"));
  const families: unknown[] = [];
  try {
    const { nodes, sources } = fixture(root);
    for (const alias of ["a-chain", "b-chain", "copy", "src"]) {
      for (const source of sources) {
        const rows: unknown[] = [];
        const bytes = Buffer.from(source.sourceBase64, "base64");
        let refused = false;
        for (let depth = 0; depth < 1024; depth += 1) {
          const path = `jellyfin-vue/${"packaging/deb/root/".repeat(depth)}${alias}/${posix.basename(source.path)}`;
          const resolved = resolveLogical(nodes, path);
          const row: Record<string, unknown> = { path, depth, followed: resolved.followed };
          rows.push(row);
          for (const syscall of ["stat", "read"] as const) {
            try {
              if (syscall === "stat") {
                assert.equal(fs.statSync(join(root, path)).isFile(), true);
                row.stat = "regular file";
              } else {
                const actual = fs.readFileSync(join(root, path));
                assert.deepEqual(actual, bytes);
                row.read = {
                  sha256: createHash("sha256").update(actual).digest("hex"),
                  bytes: actual.length,
                  blob: resolved.id,
                };
              }
            } catch (error) {
              assert.equal((error as NodeJS.ErrnoException).code, "ELOOP");
              assert.equal(
                (error as NodeJS.ErrnoException).syscall,
                syscall === "stat" ? "stat" : "open",
              );
              assert.equal((error as NodeJS.ErrnoException).path, join(root, path));
              assert(
                Number.isSafeInteger((error as NodeJS.ErrnoException).errno) &&
                  (error as NodeJS.ErrnoException).errno! < 0,
              );
              row.refusal = Object.fromEntries(
                (["code", "errno", "syscall", "path", "message"] as const).map((key) => [
                  key,
                  (error as NodeJS.ErrnoException)[key],
                ]),
              );
              row.failedOperation = syscall;
              refused = true;
              break;
            }
          }
          if (refused) break;
        }
        assert(refused, "Each independent family must retain its actual first refusal");
        assert(rows.length > 1);
        assert(rows.slice(0, -1).every((row) => (row as Record<string, unknown>).read));
        assert((rows.at(-1) as Record<string, unknown>).refusal);
        families.push({ alias, source: source.path, rows });
      }
    }
  } finally {
    // All probes are retained, including a successful stat followed by a failed
    // read. No family borrows another family's limit or retries a refused path.
    fs.mkdirSync("target/ci-evidence/kernel-prefix", { recursive: true });
    const evidence = fs.mkdtempSync("target/ci-evidence/kernel-prefix/leaf-families-");
    fs.writeFileSync(
      join(evidence, "probes.json"),
      JSON.stringify({
        schema: "vize.kernel-prefix-independent-family-probes.v1",
        qualification: "unit observations only; no corpus admission or metadata promotion",
        runtime: {
          node: process.version,
          platform: process.platform,
          arch: process.arch,
          release: release(),
        },
        families,
      }),
      { flag: "wx" },
    );
    fs.rmSync(root, { recursive: true, force: true });
  }
  assert.equal(families.length, 12);
});

await test("the finite SSR corpus is identical across the observed ELOOP depths (#12563)", () => {
  const { nodes, children, expectedFiles } = counterexample();
  // The finite traversal visits the four source aliases before and after
  // following the ancestor link once. A second packaging edge is the cut.
  const cut = "jellyfin-vue/packaging/deb/root/packaging";
  const expected = expectedFiles(41)
    .filter(([path]) => !path.startsWith(cut + "/"))
    .map(([path, , , blob]) => [path, blob]);
  assert.equal(expected.length, 24);

  for (const depth of [36, 37, 41]) {
    const metadata = authoredKernelMetadata("/fixture", nodes, children, depth);
    const rejected = metadata.flatMap((row) => {
      if (!row.error) return [];
      assert.equal(row.error.code, "ELOOP");
      assert.ok(row.followed !== undefined);
      return [{ path: row.path, code: row.error.code, followed: row.followed }];
    });
    const witnesses = rejected.flatMap(
      ({ path }) => kernelPrefixWitness(nodes, path, posix.dirname(path)) ?? [],
    );
    const boundary = qualifyKernelBoundary(nodes, rejected, depth - 1, witnesses, metadata);
    const inventory = finiteCommittedInventory(nodes, children, boundary);
    assert.deepEqual(inventory.cut, [cut]);
    assert.deepEqual(inventory.files, expected);
    assert.deepEqual(
      inventory.original,
      expectedFiles(depth).map(([path, , , blob]) => [path, blob]),
    );
    // A different depth has to be witnessed independently.
    assert.throws(
      () => finiteCommittedInventory(nodes, children, { ...boundary, firstRejected: depth + 1 }),
      /boundary/,
    );
  }
});
