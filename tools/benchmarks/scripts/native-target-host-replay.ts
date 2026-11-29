/** Separate immutable native producer authority from the observer's exact Git revision. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { hash, productionFeatures, roles } from "./native-target-host-common.ts";
import type { Report, SourceRole } from "./imported-props-types.ts";

interface Image {
  member: string;
  source: string;
  tree: string;
  token: string;
  sha256: string;
}
interface Policy {
  runId: number;
  artifact: number;
  productAnchor: string;
  zipSHA256: string;
  reportSHA256: string;
  featuresSHA256: string;
  packageLockSHA256: string;
  images: Record<SourceRole, Image>;
  allowedObserverFiles: string[];
}
interface Authority {
  schema: string;
  policySHA256: string;
  producerRun: number;
  artifact: number;
  zipSHA256: string;
  allOriginalCRCs: boolean;
  reportSHA256: string;
  featuresSHA256: string;
  packageLockSHA256: string;
  images: Record<SourceRole, string>;
  observer: {
    sha: string;
    tree: string;
    productAnchor: string;
    changedFiles: string[];
    fileSHA256: Record<string, string>;
  };
}

export function verifiedReplay(root: string, original: Report) {
  const file = path.join(root, "replay-authority.json");
  if (!process.env.NATIVE_TARGET_REPLAY_RUN) {
    assert(!fs.existsSync(file), "an undeclared replay cannot select product images");
    return undefined;
  }
  const policyBytes = fs.readFileSync(new URL("./native-target-host-replay.json", import.meta.url));
  const policy = JSON.parse(policyBytes.toString("utf8")) as Policy;
  const bytes = fs.readFileSync(file);
  const authority = JSON.parse(bytes.toString("utf8")) as Authority;
  assert.equal(process.env.NATIVE_TARGET_REPLAY_RUN, String(policy.runId));
  assert.equal(authority.schema, "vize.nativeTargetReplayAuthority.v1");
  assert.equal(authority.policySHA256, hash(policyBytes));
  assert.equal(authority.producerRun, policy.runId);
  assert.equal(authority.artifact, policy.artifact);
  assert.equal(authority.zipSHA256, policy.zipSHA256);
  assert.equal(authority.allOriginalCRCs, true);
  const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
  assert.equal(authority.observer.sha, git("rev-parse", "HEAD"));
  assert.equal(authority.observer.tree, git("rev-parse", "HEAD^{tree}"));
  assert.equal(authority.observer.productAnchor, policy.productAnchor);
  assert.equal(git("status", "--porcelain", "--untracked-files=no"), "");
  const changed = git("diff", "--name-only", policy.productAnchor, "HEAD").split("\n");
  assert.deepEqual(changed, authority.observer.changedFiles);
  assert(changed.length > 0 && changed.every((name) => policy.allowedObserverFiles.includes(name)));
  for (const name of changed)
    assert.equal(hash(fs.readFileSync(name)), authority.observer.fileSHA256[name]);
  assert.equal(hash(fs.readFileSync(path.join(root, "report.json"))), policy.reportSHA256);
  assert.equal(authority.reportSHA256, policy.reportSHA256);
  const featureBytes = fs.readFileSync(path.join(root, "producer-cargo-features.json"));
  assert.equal(hash(featureBytes), policy.featuresSHA256);
  assert.equal(authority.featuresSHA256, policy.featuresSHA256);
  const packageLock = path.join(root, "producer-package-lock.json");
  assert.equal(hash(fs.readFileSync(packageLock)), policy.packageLockSHA256);
  assert.equal(authority.packageLockSHA256, policy.packageLockSHA256);
  const features = JSON.parse(featureBytes.toString("utf8")) as Record<
    SourceRole,
    ReturnType<typeof productionFeatures>
  >;
  for (const side of roles) {
    const source = original.sources[side];
    const expected = policy.images[side];
    assert(source);
    assert.equal(source.sha, expected.source);
    assert.equal(source.tree, expected.tree);
    assert.equal(source.token, expected.token);
    assert.equal(source.imageSha256, expected.sha256);
    const image = path.resolve(root, expected.member);
    assert.equal(authority.images[side], image);
    assert(fs.lstatSync(image).isFile() && !fs.lstatSync(image).isSymbolicLink());
    assert.equal(hash(fs.readFileSync(image)), expected.sha256);
    for (const crate of ["napi", "napi-sys", "vize_vitrine"]) {
      const rows = features[side].filter((row) => row.crate === crate);
      assert(rows.length > 0);
      for (const row of rows) {
        assert.equal(hash(row.json), row.sha256);
        const raw = JSON.parse(row.json) as { features: string };
        assert.deepEqual(JSON.parse(raw.features), row.features);
        assert(!row.features.includes("dyn-symbols") && !row.features.includes("noop"));
      }
    }
  }
  assert.equal(authority.images.base, authority.images.aa);
  return {
    authority,
    authoritySHA256: hash(bytes),
    features,
    images: authority.images,
    packageLock,
    packageLockSHA256: policy.packageLockSHA256,
  };
}
