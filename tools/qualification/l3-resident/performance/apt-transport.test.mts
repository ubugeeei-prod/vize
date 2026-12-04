import test from "node:test";
import assert from "node:assert/strict";
import { ARCHIVE_LINE, MIRROR_PATH, checkPackageVersions, requireMirrorOwner, selectOfficialArchive } from "./apt-transport.mts";
const suffix = ARCHIVE_LINE + "https://security.ubuntu.com/ubuntu/\tpriority:3\n";
const azure = "http://azure.archive.ubuntu.com/ubuntu/\tpriority:1\n" + suffix;
const aws = "http://us-west-2.ec2.archive.ubuntu.com/ubuntu/\tpriority:1\n" + suffix;
const identity = { path: MIRROR_PATH, canonical: MIRROR_PATH, regular: true, symlink: false, bytes: 144 };
const pair = "valgrind\t1:3.22.0-0ubuntu3\tamd64\tinstalled\nlibc6-dbg\t2.39-0ubuntu8.12\tamd64\tinstalled\n";
test("the owning archive row alone is selected from actual Azure and AWS shapes", () => {
  assert.equal(Buffer.byteLength(azure), 144); assert.equal(Buffer.byteLength(aws), 152);
  assert.equal(selectOfficialArchive(azure), ARCHIVE_LINE); assert.equal(selectOfficialArchive(aws), ARCHIVE_LINE);
  assert.doesNotThrow(() => requireMirrorOwner(identity));
});
test("missing, duplicate, lookalike and incomplete official archive rows refuse", () => {
  for (const value of [undefined, "", azure.replace(ARCHIVE_LINE, ""), azure + ARCHIVE_LINE, azure.replace("archive.ubuntu.com/ubuntu/\tpriority:2", "archive.ubuntu.com.evil/ubuntu/\tpriority:2"), azure.slice(0, -1), azure + "\0\n"]) assert.throws(() => selectOfficialArchive(value));
});
test("absent, symlink, nonregular, aliased and oversized mirror identities refuse", () => {
  for (const value of [undefined, { ...identity, symlink: true }, { ...identity, regular: false }, { ...identity, canonical: "/other" }, { ...identity, path: "/other" }, { ...identity, bytes: 0 }, { ...identity, bytes: 4097 }, { ...identity, extra: true }]) assert.throws(() => requireMirrorOwner(value));
});
test("fresh absent target packages are admitted only before installation", () => {
  const fresh = "bash\t5.2\tamd64\tinstalled\n";
  assert.deepEqual(checkPackageVersions(fresh, "before"), { phase: "before", packages: [] });
  assert.throws(() => checkPackageVersions(fresh, "after"));
});
test("both exact actual package versions and installed amd64 status are retained", () => {
  assert.deepEqual(checkPackageVersions(pair, "after"), { phase: "after", packages: [{ name: "libc6-dbg", version: "2.39-0ubuntu8.12", architecture: "amd64", status: "installed" }, { name: "valgrind", version: "1:3.22.0-0ubuntu3", architecture: "amd64", status: "installed" }] });
});
test("changed versions, architecture, status and duplicate target rows cannot fallback", () => {
  for (const value of [pair.replace("1:3.22.0-0ubuntu3", "1:3.22.0-0ubuntu4"), pair.replace("2.39-0ubuntu8.12", "2.39-0ubuntu8.11"), pair.replace("amd64", "arm64"), pair.replace("installed", "config-files"), pair + pair]) for (const phase of ["before", "after"]) assert.throws(() => checkPackageVersions(value, phase));
});
test("missing/truncated package-query data and unknown modes refuse", () => {
  for (const value of [undefined, "", pair.slice(0, -1), "garbage\n", "bash\t5.2\tamd64\tunknown\n"]) for (const phase of ["before", "after"]) assert.throws(() => checkPackageVersions(value, phase));
  assert.throws(() => checkPackageVersions(pair, "other"));
});
