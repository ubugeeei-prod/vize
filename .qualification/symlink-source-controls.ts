/** Source-bound installed-provider topology controls; no CLI, Corsa, Rust or retained ELF runs. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  withTransactionalCache,
  releaseVerifiedTransactionalOwners,
  TransactionalCacheError,
  type TransactionalCache,
  type CacheMember,
} from "./transactional-cache.ts";
import { packagePreservedOwners } from "./package-preserved.ts";
import { assertNativeWitnesses } from "./invoke.ts";
import { object } from "./schema.ts";

const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const sourcePins = {
  "crates/vize_canon/src/batch/runtime_deps/vue.rs":
    "78e1a0752d7b2f3552e645fe8448f67ccf1e9b332ce4010083a801c7cb4cd1c8",
  "crates/vize_canon/src/batch/runtime_deps.rs":
    "d6f3144acabff4f192bce2b10bc3b59952b3ea5919ac65f9c1b311b7f946e4cf",
  "crates/vize_canon/src/batch/runtime_deps/resolver.rs":
    "b3f4c2bd3292ee035696ac1923a7512499968fb57b63f29fc35aa9c5c27217c7",
  "crates/vize_canon/src/batch/type_checker/installed_sources/persistent.rs":
    "3ec0239b11bf3e27b9c272a8abbd6479d557263171e189f13040298471cd9a2c",
  "crates/vize_canon/src/batch/type_checker/installed_storage.rs":
    "c84834ebbe333a865cf00a606188b1565b6721da1019bf41035ef2a5323fef9f",
  "crates/vize_canon/src/batch/type_checker.rs":
    "7014d3093053b743183e45fd2be72c86d09e6041deffdeded11af9b94f9e3fea",
  "crates/vize_canon/src/batch/virtual_project/project.rs":
    "f1570c875a8d6ba48109420c2fb8326ddb7ecabda84b853d1d2bb8784077f1c8",
};
const providerPins = {
  vue: "cee6c3f39c78ad85415fa0afbfd19fd3f9fdee0f04d92f1d33ce1fcc3ad757b9",
  "runtime-dom": "c9de47781a637bac8505f2ccc86d2d743dbb25dcbd01d2da40422b27dffb2259",
  "runtime-core": "7641e72e65d821a1d11446553bcb449095f568b6fa2cfafbdab6c592255d554a",
  reactivity: "165275b72d43a83ab175ca52215a2341c5a5b45975de3a573c692c964711c1e5",
};
function write(file: string, data: string | Buffer): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
}
function vueInventory(root: string): {
  files: { path: string; bytes: number; sha256: string }[];
  sha256: string;
} {
  const files: { path: string; bytes: number; sha256: string }[] = [];
  const walk = (directory: string) => {
    for (const name of fs.readdirSync(directory).sort()) {
      const file = path.join(directory, name),
        info = fs.lstatSync(file);
      if (info.isDirectory()) walk(file);
      else {
        assert(info.isFile() && !info.isSymbolicLink());
        const bytes = fs.readFileSync(file);
        files.push({
          path: path.relative(root, file).split(path.sep).join("/"),
          bytes: bytes.length,
          sha256: sha(bytes),
        });
      }
    }
  };
  walk(root);
  return { files, sha256: sha(Buffer.from(JSON.stringify(files))) };
}
function publishedPayload(inventory: ReturnType<typeof vueInventory>) {
  const manifestBytes = fs.readFileSync(new URL("./vue-published-payload.json", import.meta.url));
  const manifest: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(manifestBytes));
  assert(object(manifest));
  assert.equal(manifest.schema, "vize.observer.immutable-vue-payload");
  assert.equal(manifest.version, 1);
  assert(object(manifest.source));
  assert.equal(manifest.source.integrity, "sha512-Bkc/Qd6FuPh6YbXkxDNtxqVQ3r6O3+hzSZfR9OtL5R74x3pIpjB/Qovqf6ysq0Fs6AIMFpClUOo8JfhhiVW2ow==");
  assert.equal(manifest.source.archiveSha256, "d47222c7dfbed08acc194f2c593cef57d7890484fc00628bf378a9685d932caf");
  assert.equal(manifest.source.archiveBytes, 861978);
  assert(Array.isArray(manifest.files));
  const published = manifest.files.map((row: unknown) => {
    assert(object(row));
    assert(typeof row.path === "string" && row.path !== "" && !path.isAbsolute(row.path));
    assert(row.path.split("/").every((part) => part !== ".." && part !== "." && part !== ""));
    assert(typeof row.bytes === "number" && Number.isSafeInteger(row.bytes) && row.bytes >= 0);
    assert(typeof row.sha256 === "string" && /^[a-f0-9]{64}$/u.test(row.sha256));
    return { path: row.path, bytes: row.bytes, sha256: row.sha256 };
  });
  assert.equal(published.length, 39, "published archive membership, independent of installer shims");
  assert.equal(new Set(published.map((row) => row.path)).size, published.length);
  for (const row of published)
    assert.deepEqual(inventory.files.find((actual) => actual.path === row.path), row);
  const generatedPaths = ["node_modules/.bin/tsc", "node_modules/.bin/tsserver"];
  assert.deepEqual(manifest.generatedInstallationPaths, generatedPaths);
  const generated = inventory.files.filter((row) => !published.some((item) => item.path === row.path));
  for (const row of generated) {
    assert(generatedPaths.includes(row.path), "unexpected installed member is not published payload");
    assert(row.bytes > 0, "actual installer wrapper bytes are retained without platform pins");
  }
  return {
    manifestSha256: sha(manifestBytes),
    source: manifest.source,
    published,
    generatedInstallationFiles: generated,
    generatedBytesAuthority: "actual installation only; no published payload or native credit",
  };
}
function retainProvider(root: string, inventory: ReturnType<typeof vueInventory>, destination: string) {
  for (const row of inventory.files) {
    const source = path.join(root, row.path), info = fs.lstatSync(source);
    assert(info.isFile() && !info.isSymbolicLink());
    const bytes = fs.readFileSync(source);
    assert.equal(bytes.length, row.bytes);
    assert.equal(sha(bytes), row.sha256);
    write(path.join(destination, row.path), bytes);
    assert.deepEqual(fs.readFileSync(path.join(destination, row.path)), bytes);
  }
  write(path.join(destination, "../inventory.json"), JSON.stringify(inventory, null, 2) + "\n");
}
function adjacent(packageSource: string, name: string): string {
  const direct = path.join(path.dirname(packageSource), name);
  if (fs.existsSync(direct)) return direct;
  const canonical = path.join(path.dirname(fs.realpathSync(packageSource)), name);
  assert(fs.existsSync(canonical), `source-derived adjacent ${name}`);
  return canonical;
}
function rawLink(row: CacheMember | undefined, expected: Buffer): void {
  assert(row?.link);
  assert.equal(row.link.targetBase64, expected.toString("base64"));
  assert.equal(row.link.targetBytes, expected.length);
  assert.equal(row.link.targetSha256, sha(expected));
  assert.equal(row.link.targetReadbackSha256, sha(expected));
  assert.deepEqual(row.link.before, row.link.after);
  assert.equal(row.link.followsTarget, false);
  assert.equal(row.link.descendantsVisited, false);
  assert.equal(row.link.nativeWitnessCredit, 0);
}
export async function runSymlinkSourceControls(options: {
  output: string;
  vuePackageJson?: string;
}): Promise<void> {
  const out = path.resolve(options.output);
  assert(!fs.existsSync(out));
  fs.mkdirSync(out, { recursive: true });
  const sourceProof: unknown[] = [];
  for (const [role, ref] of [
    ["base", "609a688ae09c01a52a3c2ffa22c2acef742691d1"],
    ["head", "96a067b03dae28c6ffdd7aec7d90b604a9a16219"],
  ] as const) {
    const repository = fs.existsSync(path.resolve(role, ".git"))
      ? path.resolve(role)
      : process.cwd();
    for (const [file, expected] of Object.entries(sourcePins)) {
      const bytes = execFileSync("git", ["-C", repository, "show", `${ref}:${file}`], {
        maxBuffer: 8 * 1024 * 1024,
      });
      assert.equal(sha(bytes), expected);
      sourceProof.push({
        role,
        ref,
        file,
        bytes: bytes.length,
        sha256: expected,
        authority: "exact owning Git bytes only; no runtime invocation",
      });
    }
  }
  const require = createRequire(path.resolve("tests/package.json"));
  const metadata = fs.realpathSync(options.vuePackageJson ?? require.resolve("vue/package.json")),
    vue = path.dirname(metadata),
    namespace = path.join(path.dirname(vue), "@vue");
  assert.equal(sha(fs.readFileSync(metadata)), providerPins.vue);
  const providerBefore = vueInventory(vue);
  const payloadProof = publishedPayload(providerBefore);
  retainProvider(vue, providerBefore, path.join(out, "provider-before", "actual-files"));
  const changedPublished = structuredClone(providerBefore);
  const published = changedPublished.files.find((row) => row.path === "package.json");
  assert(published);
  published.sha256 = "0".repeat(64);
  changedPublished.sha256 = sha(Buffer.from(JSON.stringify(changedPublished.files)));
  assert.throws(() => publishedPayload(changedPublished), "changed published payload is refused");
  const changedGenerated = structuredClone(providerBefore);
  const generatedRows = changedGenerated.files.filter((entry) => entry.path.startsWith("node_modules/.bin/"));
  if (generatedRows.length === 0) {
    const synthetic = { path: "node_modules/.bin/tsc", bytes: 1, sha256: sha(Buffer.from("initial synthetic wrapper")) };
    changedGenerated.files.push(synthetic);
    generatedRows.push(synthetic);
  }
  assert(generatedRows.length > 0, "platform-wrapper contrast cannot be vacuous on a payload-only install");
  const differentWrapper = Buffer.from("different platform generated wrapper");
  for (const row of generatedRows) {
    row.sha256 = sha(differentWrapper);
    row.bytes = differentWrapper.length;
  }
  changedGenerated.sha256 = sha(Buffer.from(JSON.stringify(changedGenerated.files)));
  assert.doesNotThrow(() => publishedPayload(changedGenerated));
  const unknownGenerated = structuredClone(providerBefore);
  unknownGenerated.files.push({ path: "unexpected-generated-file", bytes: 1, sha256: "0".repeat(64) });
  unknownGenerated.sha256 = sha(Buffer.from(JSON.stringify(unknownGenerated.files)));
  assert.throws(() => publishedPayload(unknownGenerated));
  write(path.join(out, "installation-authority-contrasts.json"), JSON.stringify({
    actualInstallationUnmodified: true,
    syntheticClassificationInputsOnly: true,
    changedPublished: { input: changedPublished, rejected: true },
    changedGenerated: { input: changedGenerated, syntheticRawBase64: differentWrapper.toString("base64"), acceptedAsPublishedPayload: false, acceptedAsGeneratedInstallationOnly: true, changedRows: generatedRows.length },
    unknownGenerated: { input: unknownGenerated, rejected: true },
  }, null, 2) + "\n");
  const dom = path.join(namespace, "runtime-dom"),
    core = adjacent(dom, "runtime-core"),
    reactivity = adjacent(core, "reactivity");
  const providerProof = Object.entries({
    vue,
    "runtime-dom": dom,
    "runtime-core": core,
    reactivity,
  }).map(([name, source]) => {
    const canonical = fs.realpathSync(source),
      bytes = fs.readFileSync(path.join(canonical, "package.json"));
    const expected: unknown = Reflect.get(providerPins, name);
    assert.equal(typeof expected, "string");
    assert.equal(sha(bytes), expected);
    return { name, source, canonical, metadataSha256: sha(bytes) };
  });
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), "vize-link-source-control-")),
    project = path.join(fixture, "project");
  fs.mkdirSync(project);
  const results: unknown[] = [],
    retainedRoots: string[] = [];
  try {
    const evidence = path.join(out, "genuine-vue", "evidence"),
      prefix = path.join(evidence, "actual"),
      links: string[] = [];
    let root = "";
    await withTransactionalCache(
      {
        cwd: project,
        owner: path.join(prefix, "provider"),
        preserveSuccess: true,
        controls: {
          beforeRead(source) {
            assert(
              !links.some((link) => source.startsWith(`${link}${path.sep}`)),
              "no link-target descendant reads",
            );
          },
        },
      },
      async (cache) => {
        root = cache.root;
        const modules = path.join(
            cache.env.VIZE_CANON_CACHE_ROOT,
            "source-derived-mirror/node_modules",
          ),
          vueScope = path.join(modules, "@vue");
        fs.mkdirSync(vueScope, { recursive: true });
        const link = (source: string, target: string) => {
          fs.symlinkSync(source, target, "dir");
          links.push(target);
        };
        link(vue, path.join(modules, "vue"));
        if (fs.existsSync(path.join(namespace, "runtime-core"))) {
          for (const name of fs.readdirSync(namespace)) {
            const source = path.join(namespace, name),
              target = path.join(vueScope, name);
            if (fs.statSync(source).isDirectory()) link(source, target);
            else if (fs.statSync(source).isFile()) fs.copyFileSync(source, target);
          }
        } else
          for (const [name, source] of [
            ["runtime-dom", dom],
            ["runtime-core", core],
            ["reactivity", reactivity],
          ]) {
            assert(name && source);
            link(fs.realpathSync(source), path.join(vueScope, name));
          }
        write(
          path.join(cache.env.VIZE_CANON_CACHE_ROOT, "native/program.receipt.tsbuildinfo"),
          '{"key":"Node-source-control-not-Corsa"}',
        );
        write(
          path.join(cache.env.VIZE_CANON_CACHE_ROOT, "native/program.tsbuildinfo"),
          "Node native-witness fixture bytes",
        );
        write(path.join(cache.env.XDG_CACHE_HOME, "later.bin"), "later real root");
        cache.checkpoint({
          status: 1,
          signal: null,
          error: null,
          authority: "Node fixture, no product/Corsa",
        });
        const capture = await cache.capture();
        assert(capture.complete);
        assert.deepEqual(capture.captureErrors, []);
        assertNativeWitnesses(
          "required-positive-check",
          capture.nativeFiles,
          capture.nativeNamedSymlinks,
        );
        for (const linkPath of links) {
          const local = path.relative(cache.env.VIZE_CANON_CACHE_ROOT, linkPath);
          rawLink(
            capture.files.find((row) => row.root === "VIZE_CANON_CACHE_ROOT" && row.path === local),
            fs.readlinkSync(linkPath, { encoding: "buffer" }),
          );
          assert(!capture.files.some((row) => row.path.startsWith(`${local}${path.sep}`)));
        }
      },
    );
    const packaged = await packagePreservedOwners({
      evidenceRoot: evidence,
      selectedRoots: [prefix],
      controls: {
        beforeRead(source) {
          assert(!links.some((link) => source.startsWith(`${link}${path.sep}`)));
        },
      },
    });
    assert.equal(packaged.failed, false);
    assert.equal(packaged.owners[0]?.rawComplete, true);
    assert(fs.existsSync(root));
    await releaseVerifiedTransactionalOwners([root]);
    assert(!fs.existsSync(root));
    const providerAfter = vueInventory(vue);
    retainProvider(vue, providerAfter, path.join(out, "provider-after", "actual-files"));
    assert.deepEqual(providerAfter, providerBefore);
    results.push({
      name: "genuine-pinned-Vue-source-derived-topology",
      ordinaryLinks: links.length,
      cacheComplete: true,
      packageComplete: true,
      providerBytesUnchanged: true,
      actualProductInvocations: 0,
    });

    const invalidEvidence = path.join(out, "invalid-utf8", "evidence"),
      invalidPrefix = path.join(invalidEvidence, "actual");
    const first = Buffer.from([0x66, 0x80, 0xff]),
      second = Buffer.from([0x66, 0x81, 0xfe]);
    assert.equal(first.toString("utf8"), second.toString("utf8"));
    let invalidRoot = "",
      invalidPath = "";
    await withTransactionalCache(
      { cwd: project, owner: path.join(invalidPrefix, "owner"), preserveSuccess: true },
      async (cache) => {
        invalidRoot = cache.root;
        invalidPath = path.join(cache.env.VIZE_CANON_CACHE_ROOT, "ordinary-invalid");
        fs.symlinkSync(first, invalidPath);
        write(path.join(cache.env.XDG_CACHE_HOME, "later.bin"), "later real root");
        cache.checkpoint({ status: 0, signal: null, error: null });
        const capture = await cache.capture();
        assert(capture.complete);
        rawLink(
          capture.files.find((row) => row.path === "ordinary-invalid"),
          first,
        );
      },
    );
    const invalidPackage = await packagePreservedOwners({
      evidenceRoot: invalidEvidence,
      selectedRoots: [invalidPrefix],
    });
    assert(!invalidPackage.failed);
    const invalidRow = invalidPackage.owners[0]?.files.find(
      (row) => row.path === "canon/ordinary-invalid",
    );
    assert(invalidRow?.link);
    assert.equal(invalidRow.link.targetBase64, first.toString("base64"));
    fs.unlinkSync(invalidPath);
    fs.symlinkSync(second, invalidPath);
    await assert.rejects(() => releaseVerifiedTransactionalOwners([invalidRoot]));
    assert(fs.existsSync(invalidRoot));
    retainedRoots.push(invalidRoot);
    results.push({
      name: "invalid-UTF8-target-literal-and-pending-identity",
      rawBytesPreserved: true,
      displayEqualMutationRefused: true,
      packageComplete: true,
    });

    for (const kind of ["direct-native-link", "ancestor-link-fake-pair"] as const) {
      const fake = path.join(fixture, kind);
      fs.mkdirSync(fake);
      write(path.join(fake, "program.receipt.tsbuildinfo"), '{"key":"outside-not-creditable"}');
      write(path.join(fake, "program.tsbuildinfo"), "outside fake native pair");
      const caseEvidence = path.join(out, kind, "evidence"),
        casePrefix = path.join(caseEvidence, "actual");
      let failed: unknown;
      try {
        await withTransactionalCache(
          {
            cwd: project,
            owner: path.join(casePrefix, "owner"),
            controls: {
              beforeRead(source) {
                assert(!source.startsWith(fake));
                assert(!source.includes(`${path.sep}alias${path.sep}`));
              },
            },
          },
          async (cache) => {
            if (kind === "direct-native-link")
              for (const name of ["program.receipt.tsbuildinfo", "program.tsbuildinfo"])
                fs.symlinkSync(
                  path.join(fake, name),
                  path.join(cache.env.VIZE_CANON_CACHE_ROOT, name),
                );
            else fs.symlinkSync(fake, path.join(cache.env.VIZE_CANON_CACHE_ROOT, "alias"), "dir");
            write(path.join(cache.env.XDG_CACHE_HOME, "later.bin"), "later real root");
            cache.checkpoint({ status: 1, signal: null, error: null });
            const capture = await cache.capture();
            assert.equal(capture.nativeFiles.length, 0);
            assertNativeWitnesses(
              "required-positive-check",
              capture.nativeFiles,
              capture.nativeNamedSymlinks,
            );
          },
        );
      } catch (error) {
        failed = error;
      }
      assert(failed instanceof TransactionalCacheError);
      assert.equal(failed.report.nativeFiles.length, 0);
      retainedRoots.push(failed.report.root);
      assert(
        failed.report.files.some(
          (row) =>
            row.root === "XDG_CACHE_HOME" &&
            row.path === "later.bin" &&
            row.state === "copied-verified",
        ),
      );
      const packageResult = await packagePreservedOwners({
        evidenceRoot: caseEvidence,
        selectedRoots: [casePrefix],
        controls: {
          beforeRead(source) {
            assert(!source.startsWith(fake));
            assert(!source.includes(`${path.sep}alias${path.sep}`));
          },
        },
      });
      assert.equal(packageResult.failed, kind === "direct-native-link");
      assert(
        packageResult.owners[0]?.files.some(
          (row) => row.path === "xdg/later.bin" && row.state === "copied-verified",
        ),
      );
      assert.equal(packageResult.qualificationCredit, false);
      results.push({
        name: kind,
        creditedNativeFiles: 0,
        linkedTargetReads: 0,
        laterRealRootCaptured: true,
        packageQualificationCredit: false,
      });
    }
    fs.writeFileSync(
      path.join(out, "complete.json"),
      `${JSON.stringify(
        {
          schema: "vize.project-discovery.source-bound-symlink-controls",
          version: 1,
          sourceProof,
          providerProof,
          providerInventory: providerBefore,
          publishedPayload: payloadProof,
          installationAuthorityControls: {
            changedPublishedRefused: true,
            changedPlatformWrapperAllowedWithFullRawCustody: true,
            unexpectedInstalledMemberRefused: true,
          },
          cases: results.length,
          results,
          retainedRoots,
          scope:
            "source-derived Node topology using genuine hash-pinned installed provider; not actual Canon/CLI execution",
          linkTargetReadScope:
            "provider package bytes are read only for explicit pinning/before-after audit; cache capture and packaging never read, stat or resolve a link target",
          productInvocations: 0,
          corsaInvocations: 0,
          retainedElfInvocations: 0,
          rustBuilds: 0,
        },
        null,
        2,
      )}\n`,
    );
    console.log(
      JSON.stringify({
        cases: results.length,
        pinnedSourceFilesPerRole: Object.keys(sourcePins).length,
        vueFiles: providerBefore.files.length,
        productInvocations: 0,
        corsaInvocations: 0,
        rustBuilds: 0,
      }),
    );
  } finally {
    fs.rmSync(fixture, { recursive: true, force: true });
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await runSymlinkSourceControls({
    output: process.argv[2] ?? "evidence/symlink-source-controls",
    ...(process.argv[3] ? { vuePackageJson: process.argv[3] } : {}),
  });
