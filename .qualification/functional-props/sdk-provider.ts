/** Exact Git/ABI provider construction. Inspections do not authorize future sources. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { array, encoded, object, parseJson, sha, sourceSha, string } from "./protocol.ts";
export const SDK_CASE = "sdk-prop-checker-consumer";
export const ABI_PATH = "crates/vize/src/commands/content_mapper/helper-abi.json";
export const ABI_MODULES = [
  "./content-mapper-helpers",
  "./virtual-ts",
  "./virtual-ts-checker",
  "./virtual-ts-checker-strict",
];
export interface GitIdentity {
  path: string;
  mode: "100644" | "100755";
  gitBlobSha1: string;
  sha256: string;
  bytes: number;
}
export interface GitBlob extends GitIdentity {
  data: Buffer;
}
export interface SdkIdentity {
  source: string;
  manifest: GitIdentity;
  abi: GitIdentity;
  admissionLaw: GitIdentity;
  modules: { subpath: string; exports: unknown; files: string[] }[];
  declarations: GitIdentity[];
  declarationCount: number;
  inventorySha256: string;
}
export interface SdkSnapshot {
  identity: SdkIdentity;
  manifest: GitBlob;
  abi: GitBlob;
  admissionLaw: GitBlob;
  declarations: GitBlob[];
}
const identity = ({ data: _data, ...row }: GitBlob): GitIdentity => row;
export function safeDeclaration(file: string): string {
  assert.ok(file && !path.posix.isAbsolute(file) && !file.includes("\\"));
  assert.equal(path.posix.normalize(file), file);
  assert.ok(!file.split("/").includes(".."));
  assert.match(file, /\.d\.(?:ts|mts|cts)$/u);
  return file;
}
export function readGitBlob(repo: string, source: string, file: string): GitBlob {
  sourceSha(source);
  assert.ok(!path.posix.isAbsolute(file) && !file.split("/").includes(".."));
  const raw = execFileSync("git", ["--literal-pathspecs", "ls-tree", "-z", source, "--", file], {
    cwd: repo,
    encoding: "utf8",
    maxBuffer: 1 << 20,
  });
  const match = /^(100644|100755) blob ([0-9a-f]{40})\t([^\0]+)\0$/u.exec(raw);
  assert.ok(match, `non-regular or missing Git blob: ${file}`);
  assert.equal(match[3], file);
  const mode = match[1] as "100644" | "100755",
    gitBlobSha1 = match[2]!;
  const data = execFileSync("git", ["cat-file", "blob", gitBlobSha1], {
    cwd: repo,
    maxBuffer: 1 << 25,
  });
  const actualBlob = createHash("sha1")
    .update(Buffer.concat([Buffer.from(`blob ${data.length}\0`), data]))
    .digest("hex");
  assert.equal(actualBlob, gitBlobSha1);
  return { path: file, mode, gitBlobSha1, sha256: sha(data), bytes: data.length, data };
}
export function validateAbi(
  manifestBytes: Buffer,
  abiBytes: Buffer,
): { modules: SdkIdentity["modules"]; union: Map<string, string> } {
  const manifest = object(parseJson(manifestBytes.toString("utf8"))),
    abi = object(parseJson(abiBytes.toString("utf8")));
  assert.equal(manifest.name, "vize");
  assert.ok(!("typesVersions" in manifest));
  assert.equal(abi.schema, 1);
  assert.deepEqual(Object.keys(abi).sort(), ["consumers", "modules", "schema"]);
  const consumers = array(abi.consumers).map(string);
  assert.ok(consumers.length && new Set(consumers).size === consumers.length);
  const union = new Map<string, string>();
  const modules = array(abi.modules).map((value) => {
    const module = object(value);
    assert.deepEqual(Object.keys(module).sort(), ["exports", "files", "subpath"]);
    const subpath = string(module.subpath);
    assert.deepEqual(
      module.exports,
      object(manifest.exports)[subpath],
      `untouched export map mismatch: ${subpath}`,
    );
    const files = array(module.files).map((value) => {
      const row = object(value);
      assert.deepEqual(Object.keys(row).sort(), ["path", "sha256"]);
      const file = safeDeclaration(string(row.path)),
        digest = string(row.sha256);
      assert.match(digest, /^[0-9a-f]{64}$/u);
      if (union.has(file))
        assert.equal(union.get(file), digest, `unequal duplicate ABI hash: ${file}`);
      union.set(file, digest);
      return file;
    });
    assert.ok(files.length, "every native ABI module must retain its declaration closure");
    assert.equal(new Set(files).size, files.length, "duplicate path inside one ABI module");
    return { subpath, exports: module.exports, files };
  });
  assert.deepEqual(modules.map((row) => row.subpath).sort(), [...ABI_MODULES].sort());
  assert.equal(new Set(modules.map((row) => row.subpath)).size, 4);
  assert.equal(union.size, 18, "full four-module/18-declaration native closure required");
  return { modules, union };
}
export function readSdkSnapshot(repo: string, source: string): SdkSnapshot {
  const manifest = readGitBlob(repo, source, "npm/cli/package.json"),
    abi = readGitBlob(repo, source, ABI_PATH),
    admissionLaw = readGitBlob(
      repo,
      source,
      "crates/vize/src/commands/content_mapper/helper_abi.rs",
    );
  const { modules, union } = validateAbi(manifest.data, abi.data);
  const declarations = [...union]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([file, digest]) => {
      const blob = readGitBlob(repo, source, "npm/cli/" + file);
      assert.equal(blob.sha256, digest, file);
      return blob;
    });
  const ids = declarations.map(identity);
  return {
    manifest,
    abi,
    admissionLaw,
    declarations,
    identity: {
      source,
      manifest: identity(manifest),
      abi: identity(abi),
      admissionLaw: identity(admissionLaw),
      modules,
      declarations: ids,
      declarationCount: 18,
      inventorySha256: sha(encoded(ids)),
    },
  };
}
export function assertSdkSnapshot(snapshot: SdkSnapshot): void {
  assert.equal(snapshot.declarations.length, 18);
  assert.equal(snapshot.identity.declarationCount, 18);
  const { union, modules } = validateAbi(snapshot.manifest.data, snapshot.abi.data);
  assert.deepEqual(snapshot.identity.modules, modules);
  assert.deepEqual(snapshot.identity.manifest, identity(snapshot.manifest));
  assert.deepEqual(snapshot.identity.abi, identity(snapshot.abi));
  assert.deepEqual(snapshot.identity.admissionLaw, identity(snapshot.admissionLaw));
  assert.deepEqual(snapshot.identity.declarations, snapshot.declarations.map(identity));
  assert.equal(
    snapshot.identity.inventorySha256,
    sha(encoded(snapshot.declarations.map(identity))),
  );
  for (const blob of [
    snapshot.manifest,
    snapshot.abi,
    snapshot.admissionLaw,
    ...snapshot.declarations,
  ]) {
    assert.equal(blob.data.length, blob.bytes);
    assert.equal(sha(blob.data), blob.sha256);
  }
  for (const blob of snapshot.declarations)
    assert.equal(union.get(blob.path.slice("npm/cli/".length)), blob.sha256);
}
export function installSdkProvider(project: string, snapshot: SdkSnapshot): string {
  assertSdkSnapshot(snapshot);
  const root = path.join(project, "node_modules/vize");
  assert.ok(!fs.existsSync(root));
  fs.mkdirSync(root);
  for (const blob of [snapshot.manifest, ...snapshot.declarations]) {
    const relative = blob.path.slice("npm/cli/".length),
      target = path.join(root, relative);
    assert.ok(target.startsWith(root + path.sep));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, blob.data, { flag: "wx" });
    fs.chmodSync(target, blob.mode === "100644" ? 0o644 : 0o755);
  }
  return root;
}
export function verifySdkProvider(project: string, snapshot: SdkSnapshot): unknown {
  assertSdkSnapshot(snapshot);
  const modules = path.join(project, "node_modules");
  assert.ok(fs.lstatSync(modules).isDirectory() && !fs.lstatSync(modules).isSymbolicLink());
  const root = path.join(project, "node_modules/vize");
  assert.ok(fs.lstatSync(root).isDirectory() && !fs.lstatSync(root).isSymbolicLink());
  const actual: string[] = [];
  const walk = (directory: string) => {
    for (const item of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, item.name);
      assert.ok(!item.isSymbolicLink(), "symlinked SDK provider forbidden");
      if (item.isDirectory()) walk(file);
      else {
        assert.ok(item.isFile());
        actual.push(path.relative(root, file));
      }
    }
  };
  walk(root);
  const expected = [snapshot.manifest, ...snapshot.declarations];
  assert.deepEqual(actual.sort(), expected.map((row) => row.path.slice("npm/cli/".length)).sort());
  const inventory = expected.map((blob) => {
    const file = path.join(root, blob.path.slice("npm/cli/".length)),
      data = fs.readFileSync(file),
      mode = fs.statSync(file).mode & 0o777;
    assert.equal(mode, blob.mode === "100644" ? 0o644 : 0o755);
    assert.equal(data.length, blob.bytes);
    assert.equal(sha(data), blob.sha256);
    return {
      path: file,
      gitPath: blob.path,
      gitBlobSha1: blob.gitBlobSha1,
      sha256: sha(data),
      bytes: data.length,
      mode: blob.mode,
    };
  });
  return {
    source: snapshot.identity.source,
    root: fs.realpathSync(root),
    manifestSha256: snapshot.identity.manifest.sha256,
    abiSha256: snapshot.identity.abi.sha256,
    declarationCount: 18,
    staticNativeAdmissionPrerequisites: true,
    actualNativeAdmissionObserved: false,
    inventory,
  };
}
