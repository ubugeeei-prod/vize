/** Actual Corsa build-info dependency evidence; no filename-only or inline fallback. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { object, save, sha, string } from "./protocol.ts";
import type { SdkSnapshot } from "./sdk-provider.ts";
import { nativeBuildInfo, retainNativeCache, validateNativeCache } from "./cache-evidence.ts";
import type { NativeCheckContext } from "./native-source-evidence.ts";
export const REQUIRED_SDK_FILES = [
  "virtual-ts.d.mts",
  "virtual-ts-raw-props.d.ts",
  "generated/content-mapper-types.d.ts",
];
interface LoadedDeclaration {
  path: string;
  gitPath: string;
  gitBlobSha1: string;
  sha256: string;
  bytes: number;
  contentVersion: string;
  rawFileInfo: unknown;
}
export function inspectSdkProgram(
  data: Buffer,
  buildInfoFile: string,
  project: string,
  snapshot: SdkSnapshot,
): unknown | null {
  // This admits only the pinned Corsa envelope. Actual host schema/mirror
  // admission still requires preflight evidence; no filename fallback exists.
  const { raw, fileNames: names, fileInfos: infos } = nativeBuildInfo(data);
  const files = names.map((name) => path.resolve(path.dirname(buildInfoFile), name));
  const consumer = fs.realpathSync(path.join(project, "src/sdk-consumer.ts"));
  const real = files.map((file) => (fs.existsSync(file) ? fs.realpathSync(file) : file));
  const root = fs.realpathSync(path.join(project, "node_modules/vize"));
  for (const resolved of real)
    if (resolved.split(path.sep).join("/").includes("/node_modules/vize/"))
      assert.ok(resolved.startsWith(root + path.sep), `foreign SDK in Corsa program: ${resolved}`);
  if (!real.includes(consumer)) return null;
  const loaded: LoadedDeclaration[] = [];
  for (let index = 0; index < files.length; index++) {
    const resolved = real[index]!;
    if (!resolved.split(path.sep).join("/").includes("/node_modules/vize/")) continue;
    assert.ok(
      resolved.startsWith(root + path.sep),
      `foreign provider or unproved Canon mirror: ${resolved}`,
    );
    const relative = path.relative(root, resolved),
      expected = snapshot.declarations.find((row) => row.path === "npm/cli/" + relative);
    assert.ok(expected, `uncontracted SDK dependency: ${relative}`);
    const bytes = fs.readFileSync(resolved);
    assert.equal(bytes.length, expected.bytes);
    assert.equal(sha(bytes), expected.sha256);
    const rawInfo = infos[index],
      contentVersion = typeof rawInfo === "string" ? rawInfo : string(object(rawInfo).version);
    assert.ok(contentVersion);
    loaded.push({
      path: resolved,
      gitPath: expected.path,
      gitBlobSha1: expected.gitBlobSha1,
      sha256: expected.sha256,
      bytes: expected.bytes,
      contentVersion,
      rawFileInfo: rawInfo,
    });
  }
  for (const required of REQUIRED_SDK_FILES)
    assert.equal(
      loaded.filter((row) => row.gitPath === "npm/cli/" + required).length,
      1,
      `missing/duplicate real SDK dependency: ${required}`,
    );
  return {
    source: snapshot.identity.source,
    schema: "pinned Corsa7.0.2 top-level fileNames/fileInfos",
    buildInfoVersion: raw.version,
    buildInfoFile,
    buildInfoSha256: sha(data),
    bytes: data.length,
    consumer,
    fileNames: names,
    resolvedFileNames: real,
    loadedSdkDeclarations: loaded,
    requiredDependencies: REQUIRED_SDK_FILES,
    mirrorAdmission: false,
  };
}
export function observeSdkDependencies(
  cacheRoot: string,
  project: string,
  snapshot: SdkSnapshot,
  evidence: string,
  context?: NativeCheckContext,
): unknown {
  const retained = retainNativeCache(cacheRoot, evidence);
  const state = validateNativeCache(retained, false, context);
  const matched: unknown[] = [],
    allFiles: unknown[] = [];
  for (const entry of retained.files) {
    const { original: file, data: bytes, retained: copy, ...identity } = entry;
    let result: unknown = null;
    if (!entry.path.endsWith(".receipt.tsbuildinfo"))
      result = inspectSdkProgram(bytes, file, project, snapshot);
    if (result) matched.push(result);
    allFiles.push({
      original: file,
      retained: copy,
      ...identity,
      matchedConsumerProgram: result !== null,
    });
  }
  assert.equal(
    matched.length,
    1,
    "exactly one real consumer program must prove all three SDK dependencies; inline/partial/mirror fallback is unqualified",
  );
  const result = {
    source: snapshot.identity.source,
    program: matched[0],
    rawFiles: allFiles,
    witness: state.witness,
  };
  save(path.join(evidence, "sdk-dependencies.json"), result);
  return result;
}

/** Normal Corsa file-list absence is the negative installed-SDK witness for the old eight. */
export function observeNoSdkDependencies(
  cacheRoot: string,
  sdkNames: string[],
  evidence: string,
  context?: NativeCheckContext,
): unknown {
  const retained = retainNativeCache(cacheRoot, evidence);
  const state = validateNativeCache(retained, false, context);
  const files = state.programs.map(({ entry, program }) => {
    const file = entry.original,
      names = program.fileNames;
    const resolved = names.map((name) => path.resolve(path.dirname(file), name));
    for (const name of [...names, ...resolved]) {
      assert.ok(
        !name.split(path.sep).join("/").includes("/node_modules/vize/"),
        `unexpected installed SDK in original workload: ${name}`,
      );
      assert.ok(
        !sdkNames.includes(path.basename(name)),
        `SDK declaration loaded in original workload: ${name}`,
      );
    }
    return {
      path: file,
      retained: entry.retained,
      sha256: entry.sha256,
      bytes: entry.bytes,
      fileNames: names,
      resolvedFileNames: resolved,
      sdkDependencies: [],
    };
  });
  const result = { mode: "actual Corsa module-list SDK absence", files, witness: state.witness };
  save(path.join(evidence, "no-sdk-dependencies.json"), result);
  return result;
}
