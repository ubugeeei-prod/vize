/** Source-only packaging controls; actual roots are retained and never execute Vize. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  packagePreservedOwners,
  type PackagingControls,
  type PackagingReport,
  type PackagedOwner,
} from "./package-preserved.ts";
import { withTransactionalCache, TransactionalCacheError } from "./transactional-cache.ts";

const output = path.resolve(process.argv[2] ?? "evidence/package-preserved-controls");
assert(!fs.existsSync(output), "fresh packaging controls evidence owner");
fs.mkdirSync(output, { recursive: true });
const project = fs.mkdtempSync(path.join(os.tmpdir(), "vize-preserved-packaging-project-"));
const results: unknown[] = [];
const actualRoots = new Set<string>();
function write(file: string, data: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
}
async function create(
  evidence: string,
  name: string,
  selected = "actual",
  preserveSuccess = true,
): Promise<{ root: string; owner: string }> {
  let root = "",
    owner = "";
  await withTransactionalCache(
    { cwd: project, owner: path.join(evidence, selected, name), preserveSuccess },
    async (cache) => {
      root = cache.root;
      owner = cache.owner;
      write(path.join(cache.env.VIZE_CANON_CACHE_ROOT, "a-first.bin"), "original-first");
      write(path.join(cache.env.VIZE_CANON_CACHE_ROOT, "z-later.bin"), "original-later-canon");
      write(path.join(cache.env.XDG_CACHE_HOME, ".hidden/later.bin"), "original-later-xdg");
      write(path.join(cache.env.TMPDIR, "later.bin"), "original-later-tmp");
      cache.checkpoint({
        status: 1,
        signal: null,
        error: null,
        productInvocations: 0,
        controlOnly: true,
      });
    },
  );
  if (preserveSuccess) actualRoots.add(root);
  return { root, owner };
}
function verifyLater(owner: PackagedOwner): void {
  for (const [file, expected] of [
    ["canon/z-later.bin", "original-later-canon"],
    ["xdg/.hidden/later.bin", "original-later-xdg"],
    ["tmp/later.bin", "original-later-tmp"],
  ]) {
    const member = owner.files.find((row) => row.path === file);
    assert(member?.copy);
    assert.equal(fs.readFileSync(member.copy, "utf8"), expected);
  }
}
async function packageCase(
  evidence: string,
  controls?: PackagingControls,
): Promise<PackagingReport> {
  return await packagePreservedOwners({
    evidenceRoot: evidence,
    selectedRoots: [path.join(evidence, "actual"), path.join(evidence, "not-started")],
    controls,
  });
}
async function failureCase(name: string, controls: PackagingControls): Promise<void> {
  const evidence = path.join(output, name, "evidence");
  const first = await create(evidence, "a-first"),
    second = await create(evidence, "z-second");
  const report = await packageCase(evidence, controls);
  assert(report.failed);
  assert.equal(report.owners.length, 2);
  const firstResult = report.owners.find((row) => row.root === first.root),
    secondResult = report.owners.find((row) => row.root === second.root);
  assert(firstResult && secondResult);
  verifyLater(firstResult);
  verifyLater(secondResult);
  assert(fs.existsSync(first.root) && fs.existsSync(second.root));
  assert.equal(report.actualRootsDeleted, 0);
  assert.equal(report.qualificationCredit, false);
  results.push({
    name,
    failedAsExpected: true,
    laterFilesAndRootCopied: true,
    issues: firstResult.issues,
    aggregatePath: report.aggregatePath,
  });
}
try {
  const evidence = path.join(output, "healthy-selected-only", "evidence");
  const selected = await create(evidence, "pending");
  const excluded = await create(evidence, "intentional-control", "controls");
  const removed = await create(evidence, "already-removed", "actual", false);
  const healthy = await packageCase(evidence, {
    beforeRead(source) {
      assert(
        !source.startsWith(excluded.owner) && !source.startsWith(excluded.root),
        "unselected control owner must never be collected",
      );
    },
  });
  assert.equal(healthy.failed, false);
  assert.equal(healthy.owners.length, 2);
  assert(healthy.absentSelectedRoots.some((root) => root.endsWith("not-started")));
  const packaged = healthy.owners.find((owner) => owner.root === selected.root),
    alreadyRemoved = healthy.owners.find((owner) => owner.root === removed.root);
  assert(packaged && alreadyRemoved);
  assert.equal(packaged.status, "packaged");
  assert(packaged.rawComplete && packaged.identityVerified);
  verifyLater(packaged);
  assert.equal(alreadyRemoved.status, "already-removed");
  assert(!alreadyRemoved.rootPreserved);
  assert(fs.existsSync(selected.root) && fs.existsSync(excluded.root));
  results.push({
    name: "selected-only-and-already-removed",
    owners: 2,
    excludedRootUntouched: true,
    absentPrefixRecorded: true,
    qualificationCredit: false,
  });

  await failureCase("unreadable-first-member", {
    beforeRead(source) {
      if (source.endsWith("canon/a-first.bin")) throw new Error("deterministic source-read fault");
    },
  });
  await failureCase("first-copy-fault", {
    beforeCopy(source) {
      if (source.endsWith("canon/a-first.bin")) throw new Error("deterministic first copy fault");
    },
  });
  await failureCase("copy-corruption", {
    afterCopy(source, destination) {
      if (source.endsWith("canon/a-first.bin")) fs.writeFileSync(destination, "corrupt-copy");
    },
  });
  await failureCase("owner-inventory-fault", {
    beforeReceipt(destination, kind) {
      if (kind === "owner-inventory" && destination.includes(`${path.sep}00000${path.sep}`))
        throw new Error("deterministic normal owner receipt fault");
    },
  });
  await failureCase("aggregate-receipt-fault", {
    beforeReceipt(_destination, kind) {
      if (kind === "aggregate") throw new Error("deterministic aggregate receipt fault");
    },
  });
  await failureCase("registration-copy-fault", {
    beforeCopy(source, destination) {
      if (source.endsWith("started.json") && destination.includes("discovery-receipts"))
        throw new Error("deterministic initial registration copy fault");
    },
  });

  const badMetadataEvidence = path.join(output, "malformed-native-metadata", "evidence");
  const corrupt = await create(badMetadataEvidence, "first"),
    later = await create(badMetadataEvidence, "later");
  write(path.join(corrupt.root, "canon/a.receipt.tsbuildinfo"), '{"key":');
  const badMetadata = await packageCase(badMetadataEvidence);
  assert(badMetadata.failed);
  const corruptResult = badMetadata.owners.find((owner) => owner.root === corrupt.root);
  assert(corruptResult);
  verifyLater(corruptResult);
  const corruptCopy = corruptResult.files.find((row) => row.path === "canon/a.receipt.tsbuildinfo");
  assert(corruptCopy?.copy);
  assert.equal(fs.readFileSync(corruptCopy.copy, "utf8"), '{"key":');
  const laterResult = badMetadata.owners.find((owner) => owner.root === later.root);
  assert(laterResult);
  verifyLater(laterResult);
  results.push({
    name: "raw-malformed-receipt-before-parse",
    rawBytesPreserved: true,
    metadataErrorRetained: true,
    laterOwnerCopied: true,
  });

  const brokenReceiptEvidence = path.join(output, "malformed-terminal", "evidence");
  const brokenReceipt = await create(brokenReceiptEvidence, "first");
  write(path.join(brokenReceipt.owner, "terminal.json"), "invalid-full-terminal-json");
  const brokenReport = await packageCase(brokenReceiptEvidence);
  assert(brokenReport.failed);
  const brokenOwner = brokenReport.owners[0];
  assert(brokenOwner);
  verifyLater(brokenOwner);
  const terminalRaw = brokenOwner.metadataCopies.find((row) =>
    row.source.endsWith("terminal.json"),
  );
  assert(terminalRaw);
  assert.equal(fs.readFileSync(terminalRaw.copy, "utf8"), "invalid-full-terminal-json");
  results.push({
    name: "malformed-owner-metadata-raw-retained",
    rawBeforeParse: true,
    otherValidSealedOutcomeUsed: true,
  });

  const liveEvidence = path.join(output, "live-token-refused", "evidence");
  let liveRoot = "",
    settle: (() => void) | undefined;
  try {
    await withTransactionalCache(
      { cwd: project, owner: path.join(liveEvidence, "actual/live") },
      async (cache) => {
        liveRoot = cache.root;
        write(
          path.join(cache.env.VIZE_CANON_CACHE_ROOT, "must-not-read.bin"),
          "synthetic-live-root",
        );
        settle = cache.beginNativeWork();
        cache.checkpoint({
          status: null,
          signal: null,
          error: "synthetic live token; no native actor",
        });
      },
    );
  } catch (error) {
    assert(error instanceof TransactionalCacheError);
  }
  actualRoots.add(liveRoot);
  const liveReport = await packageCase(liveEvidence, {
    beforeRead(source) {
      assert(!source.startsWith(liveRoot), "live root must not be scanned");
    },
  });
  assert(liveReport.failed);
  assert.equal(liveReport.owners[0]?.status, "refused-live-or-unknown");
  assert.equal(liveReport.owners[0]?.files.length, 0);
  settle?.();
  results.push({
    name: "live-root-refused",
    bytesClaimedCopied: false,
    rootUntouched: fs.existsSync(liveRoot),
  });

  const missingAnchorEvidence = path.join(output, "missing-anchor-refused", "evidence");
  const missingAnchor = await create(missingAnchorEvidence, "a-first"),
    intactPeer = await create(missingAnchorEvidence, "z-second");
  const missingAnchorFile = path.join(missingAnchor.owner, "started.json");
  const missingValue: unknown = JSON.parse(fs.readFileSync(missingAnchorFile, "utf8"));
  assert(
    missingValue !== null &&
      typeof missingValue === "object" &&
      "cacheRootIdentity" in missingValue,
  );
  Reflect.deleteProperty(missingValue, "cacheRootIdentity");
  fs.writeFileSync(missingAnchorFile, JSON.stringify(missingValue));
  const missingAnchorReport = await packageCase(missingAnchorEvidence, {
    beforeRead(source) {
      assert(!source.startsWith(missingAnchor.root));
    },
  });
  assert(missingAnchorReport.failed);
  assert(missingAnchorReport.issues.some((issue) => issue.stage === "registration"));
  const intactPeerResult = missingAnchorReport.owners.find(
    (owner) => owner.root === intactPeer.root,
  );
  assert(intactPeerResult);
  verifyLater(intactPeerResult);
  results.push({
    name: "missing-anchor-is-error-not-silent-skip",
    refusedRootUnread: true,
    intactLaterOwnerCopied: true,
  });

  const identityEvidence = path.join(output, "wrong-identity-refused", "evidence");
  const wrongIdentity = await create(identityEvidence, "owner");
  const startedPath = path.join(wrongIdentity.owner, "started.json");
  const started: unknown = JSON.parse(fs.readFileSync(startedPath, "utf8"));
  assert(started !== null && typeof started === "object" && "cacheRootIdentity" in started);
  const anchor = started.cacheRootIdentity;
  assert(
    anchor !== null &&
      typeof anchor === "object" &&
      "ino" in anchor &&
      typeof anchor.ino === "number",
  );
  anchor.ino++;
  fs.writeFileSync(startedPath, JSON.stringify(started));
  const wrongIdentityReport = await packageCase(identityEvidence, {
    beforeRead(source) {
      assert(!source.startsWith(wrongIdentity.root));
    },
  });
  assert(wrongIdentityReport.failed);
  assert.equal(wrongIdentityReport.owners[0]?.status, "refused-identity");
  results.push({
    name: "different-inode-not-collected",
    noActualRootReads: true,
    originalRootUntouched: true,
  });

  const unknownEvidence = path.join(output, "unknown-lifecycle-refused", "evidence");
  const unknown = await create(unknownEvidence, "owner");
  for (const name of ["after.json", "pending-oracle.json"])
    fs.unlinkSync(path.join(unknown.owner, name));
  const unknownReport = await packageCase(unknownEvidence, {
    beforeRead(source) {
      assert(!source.startsWith(unknown.root));
    },
  });
  assert(unknownReport.failed);
  assert.equal(unknownReport.owners[0]?.status, "refused-live-or-unknown");
  results.push({
    name: "started-zero-never-proves-quiescence",
    rootNotRead: true,
    qualificationCredit: false,
  });

  const symlinkEvidence = path.join(output, "symlink-recorded-only", "evidence");
  const linked = await create(symlinkEvidence, "owner");
  const outside = path.join(output, "outside-never-read.bin");
  write(outside, "outside-target-must-not-copy");
  fs.symlinkSync(outside, path.join(linked.root, "canon/external.tsbuildinfo"));
  const linkedReport = await packageCase(symlinkEvidence, {
    beforeRead(source) {
      assert.notEqual(source, outside);
    },
  });
  assert(linkedReport.failed);
  const linkedOwner = linkedReport.owners[0];
  assert(linkedOwner);
  verifyLater(linkedOwner);
  assert(
    linkedOwner.files.some(
      (row) => row.kind === "symlink" && row.target === outside && row.state === "recorded-only",
    ),
  );
  const nativeLink = linkedOwner.files.find((row) => row.path === "canon/external.tsbuildinfo");
  assert(nativeLink?.link);
  assert.equal(nativeLink.link.nativeWitnessCredit, 0);
  assert.equal(Buffer.from(nativeLink.link.targetBase64, "base64").toString("utf8"), outside);
  results.push({
    name: "symlink-target-not-followed",
    recordedLiteralTarget: true,
    laterRootsCopied: true,
  });

  const absentEvidence = path.join(output, "all-not-started", "evidence");
  const absent = await packageCase(absentEvidence);
  assert(!absent.failed);
  assert.equal(absent.owners.length, 0);
  assert.equal(absent.absentSelectedRoots.length, 2);
  results.push({
    name: "all-not-started-explicit",
    absentPrefixes: 2,
    noArbitraryRootSearch: true,
  });

  for (const root of actualRoots)
    assert(fs.existsSync(root), "packaging never removes actual roots");
  fs.writeFileSync(
    path.join(output, "complete.json"),
    `${JSON.stringify(
      {
        schema: "vize.project-discovery.preserved-package-controls",
        version: 1,
        cases: results.length,
        results,
        actualRootsStillExisting: [...actualRoots],
        productInvocations: 0,
        rustBuilds: 0,
        nativeInvocations: 0,
        packagingQualificationCredit: false,
      },
      null,
      2,
    )}\n`,
  );
  console.log(
    JSON.stringify({
      cases: results.length,
      actualRootsPreserved: actualRoots.size,
      productInvocations: 0,
      rustBuilds: 0,
      nativeInvocations: 0,
    }),
  );
} finally {
  fs.rmSync(project, { recursive: true, force: true });
}
