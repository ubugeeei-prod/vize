/** Capture every fixed public packet from existing normal images; no product verdict. */
import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as pause } from "node:timers/promises";
import { admit, fileHash, record, sha, utf8 } from "./admission.ts";
import { command, save, stdoutText, successful } from "./command.ts";

const scripts = dirname(fileURLToPath(import.meta.url));
const evidence = process.env.NAPI_REPLAY_EVIDENCE,
  header = process.env.NAPI_REPLAY_HEADER_FILE;
assert(evidence && header && process.env.NAPI_REPLAY_OWNED_SPAWN);
const deadlineMs = Number(process.env.NAPI_REPLAY_PAYLOAD_DEADLINE_MS);
assert(Number.isSafeInteger(deadlineMs) && deadlineMs > Date.now());
const env: NodeJS.ProcessEnv = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  LANG: "C",
  LC_ALL: "C",
};
const planFile = join(scripts, "plan.json"),
  planBytes = readFileSync(planFile);
assert.equal(sha(planBytes), process.env.NAPI_REPLAY_PLAN_SHA256);
const plan: unknown = JSON.parse(utf8(planBytes));
record(plan);
assert.equal(process.version, plan.host.node);
assert.equal(process.platform, "linux");
assert.equal(process.arch, "x64");
for (const [file, hash] of Object.entries(plan.observerClosure))
  assert.equal(fileHash(resolve(file)).sha256, hash);
assert.equal(plan.counts.freshProcesses, 32);
let owned: unknown;
const readyDeadline = Math.min(deadlineMs, Date.now() + 2000);
let readyReads = 0;
while (Date.now() < readyDeadline) {
  readyReads++;
  try {
    owned = JSON.parse(utf8(readFileSync(process.env.NAPI_REPLAY_OWNED_SPAWN)));
    break;
  } catch {
    await pause(10);
  }
}
record(owned);
assert.equal(owned.pid, process.pid);
assert.equal(owned.processGroupId, process.pid);
assert.equal(owned.dedicated, true);
save(join(evidence, "controller-identity.json"), {
  pid: process.pid,
  owned,
  readyReads,
  source: plan.controllerParent,
  deadlineMs,
  noDetachedInnerChildren: true,
});
save(join(evidence, "plan.json"), plan);
let ordinal = 0;
const run = (label: string, argv: string[], timeoutMs = 30_000) =>
  command({
    argv,
    cwd: process.cwd(),
    raw: join(evidence, "raw", `${String(ordinal++).padStart(3, "0")}-${label}`),
    timeoutMs,
    deadlineMs,
    env,
  });
const git = (...args: string[]) => {
  const result = run("git", ["git", ...args]);
  successful(result);
  return stdoutText(result).trim();
};
const sourceBefore = {
  head: git("rev-parse", "HEAD"),
  tree: git("rev-parse", "HEAD^{tree}"),
  status: git("status", "--porcelain=v1"),
};
assert.equal(sourceBefore.status, "");
save(join(evidence, "source-before.json"), sourceBefore);
const rows: Record<string, any>[] = [];
const failures: string[] = [];
function packetCode(packet: Record<string, any>): string | undefined {
  if (packet.root?.kind !== "reference") return undefined;
  const node = packet.nodes.find((node: Record<string, any>) => node.id === packet.root.id);
  const property = node?.properties.find(
    (p: Record<string, any>) => p.key.kind === "string" && p.key.value === "code",
  );
  return property?.kind === "data" && property.value.kind === "string"
    ? property.value.value
    : undefined;
}
function download(image: Record<string, any>, suffix: string, file: string, label: string) {
  let result: ReturnType<typeof run> | undefined;
  try {
    result = run(
      label,
      [
        "curl",
        "--disable",
        "--location",
        "--fail",
        "--silent",
        "--show-error",
        "--retry",
        "0",
        "--connect-timeout",
        "10",
        "--max-time",
        suffix ? "120" : "30",
        "--header",
        `@${header}`,
        "--output",
        file,
        "--write-out",
        "%{http_code}\n",
        `https://api.github.com/repos/ubugeeei-prod/vize/actions/artifacts/${image.artifactId}${suffix}`,
      ],
      suffix ? 130_000 : 40_000,
    );
  } finally {
    save(file + ".download.json", {
      result: result ?? null,
      partialFile: file,
      retained: existsSync(file) ? fileHash(file) : null,
    });
  }
  assert(result);
  successful(result);
  assert.match(stdoutText(result), /^200\n$/u);
}
try {
  for (const image of plan.images) {
    record(image);
    const fetch = run(
      "fetch-source",
      [
        "git",
        "-c",
        "credential.helper=",
        "fetch",
        "--no-tags",
        "--depth=1",
        "origin",
        image.sourceRef,
      ],
      90_000,
    );
    successful(fetch);
    assert.equal(git("rev-parse", `${image.sourceRef}^{tree}`), image.sourceTree);
    for (const [file, hash] of Object.entries(image.ownerHashes)) {
      const actual = run("source-owner", ["git", "show", `${image.sourceRef}:${file}`]);
      successful(actual);
      assert.equal(actual.streams.stdout.sha256, hash);
    }
    const imageDir = join(evidence, image.id);
    mkdirSync(imageDir);
    const metadataPath = join(imageDir, "producer-artifact.json");
    download(image, "", metadataPath, "artifact-metadata");
    const metadata: unknown = JSON.parse(utf8(readFileSync(metadataPath)));
    record(metadata);
    record(metadata.workflow_run);
    assert.equal(metadata.id, image.artifactId);
    assert.equal(metadata.workflow_run.id, image.producerRun);
    assert.equal(metadata.workflow_run.head_sha, image.pullRequestHead ?? image.sourceRef);
    assert.equal(metadata.size_in_bytes, image.archiveBytes);
    assert.equal(metadata.digest, "sha256:" + image.archiveSha256);
    assert.equal(metadata.expired, false);
    assert.equal(metadata.name, image.artifactName);
    const archive = join(imageDir, "original-artifact.zip");
    download(image, "/zip", archive, "artifact-zip");
    assert.deepEqual(fileHash(archive), { bytes: image.archiveBytes, sha256: image.archiveSha256 });
    const members = run("zip-members", ["unzip", "-Z", "-1", archive]);
    successful(members);
    const names = stdoutText(members).split("\n").filter(Boolean);
    assert(names.length > 0 && names.length <= 1000 && new Set(names).size === names.length);
    assert(
      names.every(
        (name) => !name.startsWith("/") && !name.includes("\\") && !name.split("/").includes(".."),
      ),
    );
    const extracted = join(process.env.TMPDIR ?? "/tmp", `jsx-replay-${process.pid}-${image.id}`);
    mkdirSync(extracted);
    const extraction = run("extract-original", ["unzip", "-q", archive, "-d", extracted], 60_000);
    successful(extraction);
    for (const file of [
      "build-receipt.json",
      "formatter-observe.node",
      "cargo.stdout.bin",
      "cargo.stderr.bin",
    ])
      assert(lstatSync(join(extracted, file)).isFile());
    const admission = admit(image, extracted),
      admissionFile = join(imageDir, "admission.json");
    save(admissionFile, admission);
    save(join(imageDir, "recovery.json"), {
      archive,
      archiveSha256: image.archiveSha256,
      addonMember: "formatter-observe.node",
      addonSha256: admission.imageSha256,
      addonBytes: admission.imageBytes,
      statMode: lstatSync(admission.addon).mode,
      extractedPath: admission.addon,
      note: "Original ZIP is retained losslessly; extracted addon remains on this runner but is not duplicated in upload. Inode/birthtime are not recoverable claims.",
    });
    for (const row of plan.cases) {
      const key = `${image.id}--${row.id}`,
        packetFile = join(imageDir, `${row.id}.packet.json`);
      const actor = run(
        key,
        [
          process.execPath,
          join(scripts, "actor.ts"),
          "--plan",
          planFile,
          "--plan-sha256",
          sha(planBytes),
          "--admission",
          admissionFile,
          "--admission-sha256",
          fileHash(admissionFile).sha256,
          "--image",
          admission.addon,
          "--image-id",
          image.id,
          "--case-id",
          row.id,
          "--output",
          packetFile,
        ],
        15_000,
      );
      const receipt: unknown = existsSync(packetFile)
        ? JSON.parse(utf8(readFileSync(packetFile)))
        : null;
      let syntax: unknown = null;
      if (receipt !== null) {
        record(receipt);
        const code = receipt.packet ? packetCode(receipt.packet) : undefined;
        if (code !== undefined) {
          const codeFile = join(imageDir, `${row.id}.mjs`);
          writeFileSync(codeFile, code, { flag: "wx" });
          syntax = run(key + "-syntax", [process.execPath, "--check", codeFile], 10_000);
        }
        if (
          receipt.phase !== "complete" ||
          receipt.compileCalls !== 1 ||
          !receipt.identity?.physicalExportsVerified
        )
          failures.push(key + ": incomplete actor");
      } else failures.push(key + ": no packet");
      if (actor.signal !== null || actor.error !== null || ![0, 1].includes(actor.status ?? -1))
        failures.push(key + ": child transport");
      rows.push({
        imageId: image.id,
        caseId: row.id,
        packetFile,
        packet: existsSync(packetFile) ? fileHash(packetFile) : null,
        actor,
        syntax,
      });
      save(join(imageDir, `${row.id}.row.json`), rows.at(-1));
    }
  }
  assert.equal(rows.length, 32);
  assert.equal(new Set(rows.map((row) => `${row.imageId}/${row.caseId}`)).size, 32);
  const sourceAfter = {
    head: git("rev-parse", "HEAD"),
    tree: git("rev-parse", "HEAD^{tree}"),
    status: git("status", "--porcelain=v1"),
  };
  save(join(evidence, "source-after.json"), sourceAfter);
  assert.deepEqual(sourceAfter, sourceBefore);
  save(join(evidence, "result.json"), {
    scope: "Existing-image packet capture, not shipping/performance admission",
    planned: 32,
    captured: rows.length,
    failures,
    rows,
  });
  assert.deepEqual(failures, []);
} catch (error) {
  save(join(evidence, "refusal.json"), {
    error: String(error),
    captured: rows.length,
    failures,
    rows,
  });
  throw error;
}
