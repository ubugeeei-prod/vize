/** Read-only transport authority for an existing source Check NAPI product. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import {
  validatePrivateReleaseAuthority,
  validatePrivateReleasePackages,
  validatePrivateReleaseProducer,
  type PrivateReleaseSource,
} from "./content-mapper-release-provider.ts";

export const hash = (bytes: string | Uint8Array): string =>
  createHash("sha256").update(bytes).digest("hex");
export const json = (file: string): any => JSON.parse(readFileSync(file, "utf8"));
export const save = (file: string, value: unknown): void =>
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);

export type ProviderAuthority = {
  schema: "vize.existing-mapper-provider.v1";
  ready: true;
  repository: "ubugeeei-prod/vize";
  sourceHead: string;
  source: string;
  tree: string;
  releaseSource: string;
  runId: number;
  attempt: number;
  artifact: { id: number; name: string; digest: string };
  members: Record<string, { path: string; sha256: string }>;
  packs: Record<
    "platform" | "native" | "cli",
    { filename: string; sha256: string; integrity: string }
  >;
  image: { filename: string; sha256: string; bytes: number; token: string };
  emitterSources: Record<string, string>;
  buildProfile: string;
  providerKind?: "source-check" | "private-release";
  producerDriver?: string;
  privateSource?: PrivateReleaseSource;
};

const sha = (value: unknown): void => assert.match(String(value), /^[a-f0-9]{64}$/u);
const revision = (value: unknown): void => assert.match(String(value), /^[a-f0-9]{40}$/u);
export function validateAuthority(value: any): asserts value is ProviderAuthority {
  assert.equal(value.schema, "vize.existing-mapper-provider.v1");
  assert.equal(value.ready, true, "provider receipts are not frozen; dispatch refused");
  assert.equal(value.repository, "ubugeeei-prod/vize");
  assert.ok(
    value.providerKind === undefined ||
      value.providerKind === "source-check" ||
      value.providerKind === "private-release",
    "unknown provider kind",
  );
  if (value.providerKind !== "private-release") {
    assert.equal(value.producerDriver, undefined, "producerDriver is private-release only");
    assert.equal(value.privateSource, undefined, "privateSource is private-release only");
  }
  for (const key of ["sourceHead", "source", "tree", "releaseSource"]) revision(value[key]);
  for (const key of ["runId", "attempt"])
    assert.ok(Number.isSafeInteger(value[key]) && value[key] > 0);
  assert.ok(Number.isSafeInteger(value.artifact.id) && value.artifact.id > 0);
  assert.equal(
    value.artifact.name,
    `${value.providerKind === "private-release" ? "private-release-mapper" : "source-child-props"}-${value.source}-${value.runId}-${value.attempt}`,
  );
  assert.match(value.artifact.digest, /^sha256-[a-f0-9]{64}$|^sha256:[a-f0-9]{64}$/u);
  for (const key of ["source", "producer", "archive-platform", "archive-native", "archive-cli"]) {
    const member = value.members[key];
    assert.ok(member, `missing frozen receipt: ${key}`);
    safeMember(member.path);
    sha(member.sha256);
  }
  for (const key of ["platform", "native", "cli"] as const) {
    const pack = value.packs[key];
    assert.equal(basename(pack.filename), pack.filename);
    assert.match(pack.filename, /^[a-zA-Z0-9@._-]+\.tgz$/u);
    sha(pack.sha256);
    assert.match(pack.integrity, /^sha512-[A-Za-z0-9+/]+=*$/u);
  }
  sha(value.image.sha256);
  assert.equal(value.image.filename, "vize-vitrine.linux-x64-gnu.node");
  assert.ok(Number.isSafeInteger(value.image.bytes) && value.image.bytes > 0);
  assert.match(value.image.token, /^[a-f0-9]{32}$/u);
  const paths = Object.keys(value.emitterSources);
  assert.ok(
    paths.includes("crates/vize_canon/src/virtual_ts/scope/native_prop_names/isolation.rs"),
  );
  assert.ok(paths.includes("crates/vize_canon/src/virtual_ts/scope/native_prop_names.rs"));
  for (const file of paths) {
    safeMember(file);
    sha(value.emitterSources[file]);
  }
  assert.ok(typeof value.buildProfile === "string" && value.buildProfile.length > 0);
  if (value.providerKind === "private-release") validatePrivateReleaseAuthority(value);
}

export function safeMember(file: string): void {
  assert.ok(typeof file === "string" && file.length > 0);
  assert.ok(!file.startsWith("/") && !file.includes("\\") && !file.includes("\0"));
  assert.ok(file.split("/").every((part) => part !== ".." && part !== "." && part !== ""));
}

export function validateProducer(
  authority: ProviderAuthority,
  source: any,
  producer: any,
  releaseBuild?: any,
  privateBuild?: any,
): void {
  assert.ok(
    authority.providerKind === undefined ||
      authority.providerKind === "source-check" ||
      authority.providerKind === "private-release",
    "unknown provider kind",
  );
  if (authority.providerKind === "private-release") {
    validatePrivateReleaseProducer(authority, source, producer, releaseBuild, privateBuild);
    return;
  }
  assert.equal(source.source, authority.source);
  assert.equal(source.tree, authority.tree);
  assert.equal(source.workingDiff, hash(""), "producer had tracked source changes");
  assert.equal(producer.schema, "vize.native-image-build-token.v1");
  assert.equal(producer.source, authority.source);
  assert.equal(String(producer.runId), String(authority.runId));
  assert.equal(String(producer.runAttempt), String(authority.attempt));
  assert.equal(producer.platform, "linux");
  assert.equal(producer.arch, "x64");
  assert.match(producer.node, /^v24\./u);
  assert.equal(producer.identity.kind, "native");
  assert.equal(producer.identity.token, authority.image.token);
  assert.deepEqual(producer.binary, {
    filename: authority.image.filename,
    bytes: authority.image.bytes,
    sha256: authority.image.sha256,
  });
}

async function github(
  authority: ProviderAuthority,
  path: string,
  token: string,
): Promise<Response> {
  const response = await fetch(`https://api.github.com/repos/${authority.repository}/${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
  });
  assert.equal(response.ok, true, `GitHub read failed: ${path} (${response.status})`);
  return response;
}

/** ZIP members are selected by frozen names and extracted without trusting archive paths. */
export function extractProviderZip(
  archive: string,
  output: string,
  members: Record<string, string>,
): void {
  for (const [source, target] of Object.entries(members)) {
    safeMember(source);
    safeMember(target);
  }
  mkdirSync(output, { recursive: false });
  execFileSync(
    "python3",
    [
      "-c",
      `
import json, pathlib, stat, sys, zipfile
archive, output, wanted = sys.argv[1], pathlib.Path(sys.argv[2]), json.loads(sys.argv[3])
with zipfile.ZipFile(archive) as z:
    names = z.namelist()
    assert len(names) == len(set(names)), 'duplicate ZIP members'
    for info in z.infolist():
        p = pathlib.PurePosixPath(info.filename)
        assert not p.is_absolute() and '..' not in p.parts and '\\\\' not in info.filename
        mode = info.external_attr >> 16
        assert not stat.S_ISLNK(mode), 'ZIP symbolic link'
    for source, target in wanted.items():
        info = z.getinfo(source)
        assert not info.is_dir(), 'required regular ZIP member'
        destination = output / target
        destination.parent.mkdir(parents=True, exist_ok=True)
        with destination.open('xb') as f: f.write(z.read(info))
`,
      archive,
      output,
      JSON.stringify(members),
    ],
    { stdio: "pipe" },
  );
}

export async function retainProvider(
  authority: ProviderAuthority,
  output: string,
): Promise<string> {
  validateAuthority(authority);
  const token = process.env.GITHUB_TOKEN;
  assert.ok(token, "read-only Actions token required");
  const run = await (await github(authority, `actions/runs/${authority.runId}`, token)).json();
  const runHead =
    authority.providerKind === "private-release" ? authority.producerDriver : authority.sourceHead;
  assert.equal(run.head_sha, runHead);
  assert.equal(run.run_attempt, authority.attempt);
  assert.equal(
    run.conclusion,
    "success",
    "the selected source Check must pass before observer admission",
  );
  const artifact = await (
    await github(authority, `actions/artifacts/${authority.artifact.id}`, token)
  ).json();
  assert.equal(artifact.name, authority.artifact.name);
  assert.equal(artifact.expired, false);
  assert.equal(artifact.workflow_run.id, authority.runId);
  assert.equal(artifact.workflow_run.head_sha, runHead);
  assert.equal(artifact.digest, authority.artifact.digest.replace("sha256-", "sha256:"));
  save(join(output, "producer-run.json"), run);
  save(join(output, "producer-artifact.json"), artifact);
  const bytes = Buffer.from(
    await (
      await github(authority, `actions/artifacts/${authority.artifact.id}/zip`, token)
    ).arrayBuffer(),
  );
  assert.equal(
    hash(bytes),
    authority.artifact.digest.slice(7),
    "artifact transport digest changed",
  );
  const zip = join(output, "provider.zip");
  writeFileSync(zip, bytes);
  const selected = Object.fromEntries(
    Object.entries(authority.members).map(([key, member]) => [member.path, `${key}.json`]),
  );
  for (const [key, pack] of Object.entries(authority.packs))
    selected[`packs/${pack.filename}`] = `packs/${key}.tgz`;
  const stage = join(output, "provider");
  extractProviderZip(zip, stage, selected);
  for (const [key, member] of Object.entries(authority.members))
    assert.equal(hash(readFileSync(join(stage, `${key}.json`))), member.sha256);
  validateProducer(
    authority,
    json(join(stage, "source.json")),
    json(join(stage, "producer.json")),
    authority.providerKind === "private-release"
      ? json(join(stage, "release-build.json"))
      : undefined,
    authority.providerKind === "private-release"
      ? json(join(stage, "private-build.json"))
      : undefined,
  );
  for (const [key, pack] of Object.entries(authority.packs)) {
    const bytes = readFileSync(join(stage, `packs/${key}.tgz`));
    const receipt = json(join(stage, `archive-${key}.json`));
    assert.equal(hash(bytes), pack.sha256);
    assert.equal(receipt.sha256, pack.sha256);
    assert.equal(receipt.integrity, pack.integrity);
    assert.equal(`sha512-${createHash("sha512").update(bytes).digest("base64")}`, pack.integrity);
  }
  if (authority.providerKind === "private-release")
    validatePrivateReleasePackages(authority, stage);
  for (const [file, expected] of Object.entries(authority.emitterSources)) {
    const response = await github(authority, `contents/${file}?ref=${authority.source}`, token);
    const object = await response.json();
    const text = Buffer.from(object.content.replace(/\s/gu, ""), "base64");
    assert.equal(hash(text), expected, `source admission implementation changed: ${file}`);
    writeFileSync(join(output, basename(file)), text);
  }
  save(join(output, "authority.json"), authority);
  return realpathSync(stage);
}
