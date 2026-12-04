import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { constants, tmpdir } from "node:os";
import { join, posix } from "node:path";
import { test } from "node:test";
import { kernelPrefixObserver } from "./support/kernel-prefix-observation.ts";
import { gitObjectId } from "../../tools/support/compat/github/canonical-corpus-inventory.mjs";
import { nativeWalkIdentity } from "../../tools/support/compat/github/canonical-corpus-finite-walk.mjs";
import {
  cycleOwner,
  resolveLogical,
  walkCommittedGraph,
} from "../../tools/support/compat/github/canonical-corpus-logical-walk.ts";
import {
  collectorHarness,
  collectNativePhysical,
} from "../../tools/support/compat/github/canonical-corpus-native-walk.ts";
import type {
  Boundary,
  CorpusChildren,
  CorpusNodes,
  CorpusIdentity,
  NativeObservation,
  NativeReceipt,
} from "../../tools/support/compat/github/canonical-corpus-types.ts";

type StatArguments = Parameters<typeof fs.statSync>;
type StatTail = StatArguments extends [unknown, ...infer Rest] ? Rest : never;

function fixture(root: string) {
  const nodes: CorpusNodes = new Map([["", { path: "", mode: "40000" }]]);
  const children: CorpusChildren = new Map([["", new Set()]]);
  const add = (path: string, mode: string, bytes = Buffer.alloc(0)) => {
    const owner = posix.dirname(path) === "." ? "" : posix.dirname(path);
    if (!nodes.has(owner)) add(owner, "40000");
    const node = {
      path,
      mode,
      repository: cycleOwner.repository,
      revision: cycleOwner.revision,
      ...(mode === "40000" ? {} : { id: gitObjectId("blob", bytes) }),
      ...(mode === "120000" ? { target: bytes.toString("utf8") } : {}),
    };
    nodes.set(path, node);
    children.get(owner)!.add(posix.basename(path));
    if (mode === "40000") {
      children.set(path, new Set());
      fs.mkdirSync(join(root, path));
    } else if (mode === "120000") fs.symlinkSync(bytes.toString("utf8"), join(root, path));
    else fs.writeFileSync(join(root, path), bytes);
  };
  add("jellyfin-vue/src/Z.vue", "100644", Buffer.from("<template>authored\r\n雪😀</template>\r\n"));
  add(
    "jellyfin-vue/src/.vue",
    "100644",
    Buffer.from("not a Rust extension match\0whole leaf bytes\r\n"),
  );
  add("jellyfin-vue/z-metadata", "100644", Buffer.from("independent committed non-Vue leaf\n"));
  add(cycleOwner.path, "120000", Buffer.from(cycleOwner.target));
  add("jellyfin-vue/copy", "120000", Buffer.from("src"));
  return { nodes, children, add };
}

function metadataFailure(path: string) {
  return Object.assign(new Error(`authored ELOOP control: ${path}`), {
    code: "ELOOP",
    errno: -constants.errno.ELOOP,
    syscall: "stat",
    path,
  });
}

await test("an already witnessed terminal ignored leaf is never opened for unnecessary proof", (context) => {
  const root = fs.mkdtempSync(join(tmpdir(), "canonical-terminal-leaf-"));
  try {
    const { nodes, children } = fixture(root);
    const original = collectNativePhysical(root, nodes, children);
    assert(original.boundary.firstRejected > 3);
    const logical = `jellyfin-vue/${Array(original.boundary.firstRejected - 2)
      .fill("packaging/deb/root")
      .join("/")}/copy/.vue`;
    assert.equal(resolveLogical(nodes, logical).followed + 1, original.boundary.firstRejected);
    const target = join(root, logical);
    const physical = join(fs.realpathSync(root), "jellyfin-vue/src/.vue");
    const stat = fs.statSync;
    const open = fs.openSync;
    let opened = 0;
    context.mock.method(fs, "statSync", (path: StatArguments[0], ...args: StatTail) => {
      if (path === target) throw metadataFailure(target);
      return stat(path, ...args);
    });
    context.mock.method(fs, "openSync", (...args: Parameters<typeof open>) => {
      if (args[0] === physical) {
        opened += 1;
        throw Object.assign(new Error("An ignored terminal leaf must remain unread"), {
          code: "EACCES",
        });
      }
      return open(...args);
    });
    syncBuiltinESMExports();
    const evidenceRoot = "target/ci-evidence/kernel-prefix";
    fs.mkdirSync(evidenceRoot, { recursive: true });
    const evidence = fs.mkdtempSync(join(evidenceRoot, "terminal-open-"));
    const actual = collectNativePhysical(root, nodes, children, (raw) => {
      fs.writeFileSync(join(evidence, "raw.json"), JSON.stringify(raw), { flag: "wx" });
      fs.writeFileSync(
        join(evidence, "expected-vector.nul"),
        Buffer.from(original.files.map(([path]) => `${path}\0`).join("")),
        { flag: "wx" },
      );
      fs.writeFileSync(
        join(evidence, "control.json"),
        JSON.stringify({
          logical,
          physical,
          firstRejected: original.boundary.firstRejected,
          opened,
          ignoredBlob: nodes.get("jellyfin-vue/src/.vue")!.id,
          deniedError: "EACCES",
        }),
        { flag: "wx" },
      );
    });
    assert.equal(
      opened,
      0,
      "Existing terminal refusals need no descriptor or whole-byte read of the ignored leaf",
    );
    assert.equal(actual.boundary.leafRefusals, undefined);
    assert.deepEqual(actual.files, original.files);
    assert.deepEqual(actual.boundary.rejected, [
      { path: logical, code: "ELOOP", followed: original.boundary.firstRejected - 1 },
      ...original.boundary.rejected,
    ]);
  } finally {
    context.mock.restoreAll();
    syncBuiltinESMExports();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

await test("a refused owned non-Vue regular leaf needs exact raw metadata and independently authenticated whole bytes", async (context) => {
  const root = fs.mkdtempSync(join(tmpdir(), "canonical-leaf-proof-"));
  try {
    const { nodes, children } = fixture(root);
    const original = collectNativePhysical(root, nodes, children);
    const frozen = fs.readFileSync("tests/tooling/fixtures/canonical_corpus_collector_original.rs");
    const { body, harness } = collectorHarness(frozen);
    assert.equal(Buffer.byteLength(body), 778, "The original collector body is unchanged");
    const build = join(root, "original.rs");
    fs.writeFileSync(build, harness);
    execFileSync("rustc", ["--edition=2024", build, "-o", join(root, "original")]);
    const vector = execFileSync(join(root, "original"), [root]);
    const logical = `${cycleOwner.path}/copy/.vue`;
    const failure = metadataFailure(join(root, logical));
    const stat = fs.statSync;
    context.mock.method(fs, "statSync", (path: StatArguments[0], ...args: StatTail) => {
      if (path === failure.path) throw failure;
      return stat(path, ...args);
    });
    syncBuiltinESMExports();
    let raw: NativeObservation | undefined;
    const retain = kernelPrefixObserver("ignored-leaf", root, nodes, children);
    const actual = collectNativePhysical(root, nodes, children, (value) => {
      raw = value;
      const evidence = retain(value);
      fs.writeFileSync(join(evidence, "original-vector.nul"), vector);
      fs.writeFileSync(join(evidence, "original-collector.rs"), harness);
      fs.copyFileSync(join(root, "original"), join(evidence, "original-collector"));
    });
    // Import the new archive API only after admission. The identical test can
    // therefore exercise the frozen base and fail at its original refusal.
    const {
      archiveLeafRefusals,
      validateLeafRefusalArchive,
      requireLeafRefusalIdentity,
      verifyLeafRefusalObservation,
    } = await import("../../tools/support/compat/github/canonical-corpus-leaf-archive.ts");
    assert(raw?.physical && raw.metadata);
    assert.deepEqual(
      actual.files,
      original.files,
      "Every original ordered Vue tuple remains exact",
    );
    assert.deepEqual(vector, Buffer.from(actual.files.map(([path]) => `${path}\0`).join("")));
    assert.equal(actual.boundary.firstRejected, original.boundary.firstRejected);
    const proof = actual.boundary.leafRefusals?.find((row) => row.path === logical);
    assert(proof?.leafRefusal);
    assert.equal(proof.followed, resolveLogical(nodes, logical).followed);
    assert(proof.followed! + 1 < actual.boundary.firstRejected);
    assert.deepEqual(proof.error, {
      code: failure.code,
      errno: failure.errno,
      syscall: failure.syscall,
      path: failure.path,
      message: failure.message,
    });
    assert.deepEqual(
      proof,
      raw.metadata.find((row) => row.path === logical),
    );
    assert.deepEqual(
      proof.leafRefusal.physical,
      raw.physical.find((row) => row.path === "jellyfin-vue/src/.vue"),
    );
    assert.deepEqual(
      Buffer.from(proof.leafRefusal.bytesBase64, "base64"),
      fs.readFileSync(join(root, "jellyfin-vue/src/.vue")),
    );
    assert.deepEqual(actual.boundary.rejected, [
      { path: logical, code: "ELOOP", followed: proof.followed },
      ...original.boundary.rejected,
    ]);
    assert.deepEqual(
      walkCommittedGraph(nodes, children, JSON.parse(JSON.stringify(actual.boundary))).files,
      actual.committed,
    );
    verifyLeafRefusalObservation(actual.boundary, raw);
    const observation = join(root, "proof-capture");
    const archive = join(root, "proof-archive");
    fs.mkdirSync(observation);
    fs.mkdirSync(archive);
    const originalRaw = Buffer.from(JSON.stringify(raw));
    fs.writeFileSync(join(observation, "physical.json"), originalRaw);
    const leafEvidenceSha256 = archiveLeafRefusals(observation, archive, actual.boundary);
    assert(leafEvidenceSha256);
    const receipt = { boundary: actual.boundary, leafEvidenceSha256 } as NativeReceipt;
    assert.equal(
      nativeWalkIdentity(receipt).leafEvidenceSha256,
      leafEvidenceSha256,
      "The outer native identity seals the first raw leaf archive as well as the boundary",
    );
    const identity = { nativeWalk: nativeWalkIdentity(receipt) } as CorpusIdentity;
    requireLeafRefusalIdentity(identity, receipt);
    assert.throws(
      () => requireLeafRefusalIdentity({ ...identity, nativeWalk: undefined }, receipt),
      /independently sealed/,
    );
    assert.throws(
      () =>
        requireLeafRefusalIdentity(
          {
            ...identity,
            nativeWalk: { ...identity.nativeWalk!, leafEvidenceSha256: "0".repeat(64) },
          },
          receipt,
        ),
      /independently sealed/,
    );
    validateLeafRefusalArchive(archive, receipt);
    const retainedPath = join(archive, `native-leaf-refusals-${leafEvidenceSha256}.json`);
    assert.deepEqual(
      fs.readFileSync(retainedPath),
      originalRaw,
      "The first raw observation is copied byte-for-byte",
    );
    fs.writeFileSync(retainedPath, Buffer.concat([originalRaw, Buffer.from(" ")]));
    assert.throws(() => validateLeafRefusalArchive(archive, receipt), /observation bytes changed/);
    fs.writeFileSync(retainedPath, originalRaw);
    assert.throws(
      () => validateLeafRefusalArchive(archive, { ...receipt, leafEvidenceSha256: undefined }),
      /Missing first leaf observation digest/,
    );
    assert.throws(
      () => validateLeafRefusalArchive(archive, { ...receipt, boundary: original.boundary }),
      /lacks a witnessed refusal/,
    );
    const foreignCensus = structuredClone(raw);
    foreignCensus.physical!.find((row) => row.path === proof.leafRefusal!.physical.path)!.mtimeMs +=
      1;
    assert.throws(
      () => verifyLeafRefusalObservation(actual.boundary, foreignCensus),
      /first physical census/,
    );
    const foreignMetadata = structuredClone(raw);
    foreignMetadata.metadata!.find((row) => row.path === logical)!.error!.message += " changed";
    assert.throws(
      () => verifyLeafRefusalObservation(actual.boundary, foreignMetadata),
      /first observation|first failed stat/i,
    );

    const changed = (mutate: (boundary: Boundary) => void) => {
      const boundary: Boundary = structuredClone(actual.boundary);
      mutate(boundary);
      assert.throws(() => walkCommittedGraph(nodes, children, boundary));
    };
    changed((boundary) => {
      delete boundary.leafRefusals;
    });
    changed((boundary) => {
      boundary.leafRefusals![0]!.leafRefusal = undefined;
      Reflect.set(boundary.leafRefusals![0]!, "authenticated", true);
    });
    changed((boundary) => {
      boundary.leafRefusals![0]!.leafRefusal!.bytesBase64 =
        Buffer.from("different").toString("base64");
    });
    changed((boundary) => {
      boundary.leafRefusals![0]!.leafRefusal!.bytesBase64 += "!";
    });
    changed((boundary) => {
      boundary.leafRefusals![0]!.leafRefusal!.sha256 = "0".repeat(64);
    });
    changed((boundary) => {
      boundary.leafRefusals![0]!.leafRefusal!.physical.mode = 0o040755;
    });
    changed((boundary) => {
      boundary.leafRefusals![0]!.leafRefusal!.physical.mode = 0o120777;
    });
    changed((boundary) => {
      boundary.leafRefusals![0]!.leafRefusal!.physical.path = "jellyfin-vue/src/Z.vue";
    });
    changed((boundary) => {
      boundary.leafRefusals![0]!.leafRefusal!.physical.size += 1;
    });
    changed((boundary) => {
      boundary.leafRefusals![0]!.error!.code = "EIO";
    });
    changed((boundary) => {
      boundary.leafRefusals![0]!.error!.syscall = "scandir";
    });
    changed((boundary) => {
      boundary.leafRefusals![0]!.error!.path = "/foreign/not-this-leaf";
    });
    changed((boundary) => {
      boundary.leafRefusals![0]!.isDirectory = false;
    });
    changed((boundary) => {
      boundary.leafRefusals![0]!.followed! += 1;
    });
    changed((boundary) => {
      boundary.rejected.shift();
    });
    changed((boundary) => {
      boundary.leafRefusals!.push(structuredClone(boundary.leafRefusals![0]!));
    });
    const changedGraph = structuredClone(nodes);
    changedGraph.get("jellyfin-vue/src/.vue")!.id = "0".repeat(40);
    assert.throws(
      () => walkCommittedGraph(changedGraph, children, actual.boundary),
      /committed blob/,
    );
  } finally {
    context.mock.restoreAll();
    syncBuiltinESMExports();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

for (const [name, suffix] of [
  ["Vue input", "src/Z.vue"],
  ["Vue-bearing directory", "src"],
  ["terminal file symlink", "src/leaf-link"],
]) {
  await test(`an early ${name} refusal cannot obtain non-Vue regular leaf authority`, (context) => {
    const root = fs.mkdtempSync(join(tmpdir(), "canonical-leaf-refusal-"));
    try {
      const { nodes, children, add } = fixture(root);
      add("jellyfin-vue/src/leaf-link", "120000", Buffer.from(".vue"));
      const target = join(root, cycleOwner.path, suffix!);
      const stat = fs.statSync;
      context.mock.method(fs, "statSync", (path: StatArguments[0], ...args: StatTail) => {
        if (path === target) throw metadataFailure(target);
        return stat(path, ...args);
      });
      syncBuiltinESMExports();
      let raw: NativeObservation | undefined;
      assert.throws(() =>
        collectNativePhysical(root, nodes, children, (value) => {
          raw = value;
        }),
      );
      const refusal = raw?.metadata?.find((row) => row.error?.path === target);
      assert(refusal?.error, "The original first failed stat is retained");
      assert.equal(refusal.leafRefusal, undefined, "No unverified leaf authority is attached");
    } finally {
      context.mock.restoreAll();
      syncBuiltinESMExports();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
}

await test("changed whole bytes and a physical directory cannot masquerade as the committed ignored leaf", (context) => {
  for (const kind of ["changed", "empty-directory", "vue-directory"] as const) {
    const root = fs.mkdtempSync(join(tmpdir(), "canonical-leaf-physical-"));
    try {
      const { nodes, children } = fixture(root);
      const file = join(root, "jellyfin-vue/z-metadata");
      if (kind !== "changed") {
        fs.unlinkSync(file);
        fs.mkdirSync(file);
        if (kind === "vue-directory") fs.writeFileSync(join(file, "Added.vue"), "<template/>");
      } else fs.writeFileSync(file, "not the committed whole bytes");
      const stat = fs.statSync;
      context.mock.method(fs, "statSync", (path: StatArguments[0], ...args: StatTail) => {
        if (
          typeof path === "string" &&
          path.includes("/packaging/deb/root/") &&
          path.endsWith("/z-metadata")
        )
          throw metadataFailure(path);
        return stat(path, ...args);
      });
      syncBuiltinESMExports();
      let raw: NativeObservation | undefined;
      assert.throws(
        () =>
          collectNativePhysical(root, nodes, children, (value) => {
            raw = value;
          }),
        kind === "vue-directory"
          ? /Invalid committed symlink traversal/
          : kind === "empty-directory"
            ? /physical regular file/
            : /committed blob/,
      );
      assert(
        raw?.metadata?.some((row) => row.error),
        "First refusal remains raw evidence on failed admission",
      );
    } finally {
      context.mock.restoreAll();
      syncBuiltinESMExports();
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
});
