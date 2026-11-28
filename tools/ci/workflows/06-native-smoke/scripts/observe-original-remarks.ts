/** Original S2 generation only; no product, performance or publication credit. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const source = "646b3a3c4758d1d591d0ca2b9652606359accf94";
const baseline = "tests/_fixtures/davinci-remarks-baseline.folio";
const backlog = "docs/davinci/plan/remarks-backlog.md";
const admitted = [
  "tests/_fixtures/_projects/nuxt-parity/components/ServerProps.server.vue",
  "tests/_fixtures/_projects/nuxt-parity/pages/island-components.vue",
];
assert.equal(process.env.SOURCE_SHA, source);
assert(process.env.VIZE_REMARKS_CAPTURE_DIR);
const capture = resolve(process.env.VIZE_REMARKS_CAPTURE_DIR);
mkdirSync(capture, { recursive: true });
const hash = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
const write = (name: string, value: unknown) =>
  writeFileSync(join(capture, name), JSON.stringify(value, null, 2) + "\n");
const git = (cwd: string, ...args: string[]) => {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
};

if (process.argv[2] === "stage") {
  const repo = resolve(".vize-workflow-tools");
  const driver = git(repo, "rev-parse", "HEAD");
  assert.equal(driver, process.env.DRIVER_SHA);
  const parents = git(repo, "cat-file", "-p", driver)
    .split("\n")
    .filter((line) => line.startsWith("parent "))
    .map((line) => line.slice(7));
  assert.deepEqual(parents, [source]);
  const path = "tools/ci/workflows/06-native-smoke/scripts/observe-original-remarks.ts";
  const staged = readFileSync(fileURLToPath(import.meta.url));
  assert.equal(hash(staged), hash(Buffer.from(git(repo, "show", driver + ":" + path) + "\n")));
  write("driver.json", {
    driver,
    source,
    parents,
    observerSha256: hash(staged),
    nativeQualification: false,
    performanceQualification: false,
    publication: false,
  });
} else {
  const root = process.cwd();
  let complete = false;
  try {
    assert.equal(process.argv[2], "run");
    assert.equal(git(root, "rev-parse", "HEAD"), source);
    assert.equal(git(root, "diff", "--name-only", "HEAD"), "");
    const inputs = admitted.map((path) => {
      const bytes = readFileSync(path);
      const blob = spawnSync("git", ["show", source + ":" + path], { cwd: root });
      assert.equal(blob.status, 0);
      assert.equal(hash(bytes), hash(blob.stdout));
      return { path, sha256: hash(bytes), gitBlob: git(root, "rev-parse", source + ":" + path) };
    });
    write("inputs.json", { source, tree: git(root, "rev-parse", "HEAD^{tree}"), inputs });
    const before = readFileSync(baseline, "utf8");
    const oldBacklog = readFileSync(backlog);
    writeFileSync(join(capture, "before-baseline.folio"), before);
    writeFileSync(join(capture, "before-backlog.md"), oldBacklog);
    const args = [
      "test",
      "--locked",
      "--profile",
      "ci",
      "-p",
      "vize_l1_to_l2",
      "--features",
      "legacy-differential",
      "--test",
      "davinci_remarks_corpus",
      "--",
      "--nocapture",
    ];
    const commands = [];
    for (const bless of [true, false]) {
      const env = { ...process.env };
      delete env.UPDATE_REMARKS_BASELINE;
      if (bless) env.UPDATE_REMARKS_BASELINE = "1";
      const result = spawnSync("cargo", args, {
        encoding: "utf8",
        env,
        timeout: (bless ? 20 : 5) * 60 * 1000,
        maxBuffer: 96 * 1024 * 1024,
      });
      const id = bless ? "guarded-generation" : "plain-replay";
      writeFileSync(join(capture, id + ".stdout"), result.stdout ?? "");
      writeFileSync(join(capture, id + ".stderr"), result.stderr ?? "");
      commands.push({
        command: ["cargo", ...args],
        bless,
        status: result.status,
        signal: result.signal,
        error: result.error?.message,
      });
      write("commands.json", commands);
      assert.equal(result.status, 0, id + ": inspect retained complete output");
    }
    const after = readFileSync(baseline, "utf8");
    const section = (text: string, name: string) =>
      (text.split("[remarks-corpus." + name + "]\n")[1]?.split("\n[")[0] ?? "")
        .split("\n")
        .filter((line) => line.length > 0);
    const oldFiles = section(before, "files").map((line) => JSON.parse(line) as string);
    const newFiles = section(after, "files").map((line) => JSON.parse(line) as string);
    assert.deepEqual(newFiles, [...oldFiles, ...admitted].sort());
    const newOnly = (line: string) =>
      admitted.some((path) => line.startsWith(JSON.stringify(path) + " "));
    assert.deepEqual(
      section(after, "entries").filter((line) => !newOnly(line)),
      section(before, "entries"),
    );
    assert.deepEqual(section(after, "explained"), section(before, "explained"));
    const changed = git(root, "diff", "--name-only", "HEAD").split("\n").filter(Boolean).sort();
    assert.deepEqual(changed, [baseline, backlog].sort());
    write("receipt.json", {
      source,
      tree: git(root, "rev-parse", "HEAD^{tree}"),
      changed,
      baseline: { before: hash(before), after: hash(after) },
      backlog: { before: hash(oldBacklog), after: hash(readFileSync(backlog)) },
      admitted,
      newEntries: section(after, "entries").filter(newOnly),
      originalEntriesUnchanged: true,
      explainedUnchanged: true,
      originalPlainReplay: true,
      commands,
      manualReviewRequired: true,
      baselineHeadersBefore: before.split("\n").filter((line) => /^\[[^\]]+\]$/.test(line)),
      baselineHeadersAfter: after.split("\n").filter((line) => /^\[[^\]]+\]$/.test(line)),
      nativeQualification: false,
      performanceQualification: false,
      publication: false,
    });
    complete = true;
  } catch (error) {
    write("failure.json", {
      source,
      complete: false,
      error: error instanceof Error ? error.stack : String(error),
      nativeQualification: false,
      performanceQualification: false,
      publication: false,
    });
    throw error;
  } finally {
    const retentionErrors = [];
    for (const [from, name] of [
      [baseline, "after-baseline.folio"],
      [backlog, "after-backlog.md"],
    ]) {
      try {
        if (existsSync(from!)) copyFileSync(from!, join(capture, name!));
      } catch (error) {
        retentionErrors.push(String(error));
      }
    }
    if (!complete) rmSync(join(capture, "receipt.json"), { force: true });
    write("observation-status.json", {
      source,
      complete,
      retentionErrors,
      nativeQualification: false,
      performanceQualification: false,
      publication: false,
    });
  }
}
