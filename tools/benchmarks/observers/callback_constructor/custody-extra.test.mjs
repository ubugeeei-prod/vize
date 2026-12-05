import assert from "node:assert/strict";
import { test } from "node:test";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { spawnSync, spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { executor, sourceCustody, SOURCE_OWNERS, F308_CHANGED_OWNERS } from "./custody.mjs";
import { census, receipt } from "./files.mjs";
import { guardJournal } from "./journal.mjs";
import { validateReturned } from "./retention.mjs";
const temp = () => realpathSync(mkdtempSync(path.join(os.tmpdir(), "callback-f308-control-")));
function fixture() {
  const dir = temp(),
    root = path.join(dir, "repo"),
    out = path.join(dir, "evidence");
  mkdirSync(root);
  mkdirSync(out);
  const git = (...args) => {
    const row = spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
    assert.equal(row.status, 0, row.stderr);
    return row.stdout.trim();
  };
  git("init", "-q");
  git("config", "user.email", "control@example.invalid");
  git("config", "user.name", "Control");
  git("config", "core.trustctime", "false");
  git("config", "core.checkstat", "minimal");
  for (const file of SOURCE_OWNERS.head) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), `source-owner:${file}\n`);
  }
  const extra = path.join(root, "unlisted.rs");
  writeFileSync(extra, "original");
  utimesSync(extra, 1000000000, 1000000000);
  git("add", ".");
  git("commit", "-qm", "fixture");
  const sha = git("rev-parse", "HEAD"),
    tree = git("rev-parse", "HEAD^{tree}"),
    manifest = { command_count: 0 },
    run = executor(out, manifest, () => {});
  return { dir, root, out, git, sha, tree, manifest, run, extra };
}
test("actual9 f308 changed owners and every other tracked Rust/Cargo body have physical Git-blob authority", () => {
  assert.equal(F308_CHANGED_OWNERS.length, 9);
  for (const file of F308_CHANGED_OWNERS) assert(SOURCE_OWNERS.head.includes(file));
  const f = fixture();
  try {
    const before = sourceCustody(f.run, f.root, f.sha, "before", false, f.tree, "head");
    assert(before.all_rust_cargo.some((row) => row.file === "unlisted.rs"));
    writeFileSync(f.extra, "modified");
    utimesSync(f.extra, 1000000000, 1000000000);
    assert.equal(
      f.git("diff", "HEAD", "--name-only"),
      "",
      "genuine unchanged Git stat cache premise",
    );
    assert.throws(
      () => sourceCustody(f.run, f.root, f.sha, "after", false, f.tree, "head"),
      /physical owning source/u,
    );
  } finally {
    rmSync(f.dir, { recursive: true });
  }
});
test("staged/skip-index/ignored-untracked source changes cannot escape full source custody", () => {
  for (const kind of ["staged", "skip", "ignored"]) {
    const f = fixture();
    try {
      sourceCustody(f.run, f.root, f.sha, "before", false, f.tree, "head");
      if (kind === "staged") {
        writeFileSync(f.extra, "changed!");
        f.git("add", "unlisted.rs");
      }
      if (kind === "skip") f.git("update-index", "--skip-worktree", "unlisted.rs");
      if (kind === "ignored") {
        writeFileSync(path.join(f.root, ".git/info/exclude"), "hidden.rs\n");
        writeFileSync(path.join(f.root, "hidden.rs"), "unexpected ignored Rust source");
      }
      assert.throws(() => sourceCustody(f.run, f.root, f.sha, "after", false, f.tree, "head"));
    } finally {
      rmSync(f.dir, { recursive: true });
    }
  }
});
test("durable start and complete multi-chunk stream hashes preserve real exit7 with no decoded large output", () => {
  const dir = temp();
  try {
    const manifest = { command_count: 0 },
      run = executor(dir, manifest, () => {});
    const raw = run(
      "large",
      process.execPath,
      [
        "-e",
        "process.stdout.write('x'.repeat(2*1024*1024+5));process.stderr.write('y'.repeat(1048581));process.exitCode=7",
      ],
      dir,
      process.env,
      10000,
      [7],
      false,
    );
    assert.equal(raw.stdout, undefined);
    assert.equal(raw.status, 7);
    assert.equal(manifest.last_command.stdout_bytes, 2097157);
    assert.equal(manifest.last_command.stderr_bytes, 1048581);
    guardJournal(dir, 1);
    writeFileSync(path.join(dir, "large.stdout"), "mutated retained raw");
    assert.throws(() => guardJournal(dir, 1));
  } finally {
    rmSync(dir, { recursive: true });
  }
});
test("a killed controller leaves exact command-start evidence without inventing an end", async () => {
  const dir = temp();
  try {
    const helper = new URL("custody.mjs", import.meta.url).href;
    const code = `import{executor}from ${JSON.stringify(helper)};executor(${JSON.stringify(dir)},{command_count:0},()=>{})('pending',process.execPath,['-e','setTimeout(()=>{},500)'],${JSON.stringify(dir)},process.env,1000);`;
    const child = spawn(process.execPath, ["--input-type=module", "-e", code], { stdio: "ignore" });
    let row;
    for (let i = 0; i < 100; i++) {
      try {
        row = JSON.parse(readFileSync(path.join(dir, "commands.jsonl"), "utf8").trim());
        break;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    }
    assert(row);
    child.kill("SIGKILL");
    await new Promise((resolve) => child.once("exit", resolve));
    assert.equal(row.phase, "start");
    assert.deepEqual(row.args, ["-e", "setTimeout(()=>{},500)"]);
    assert.equal(row.cwd, dir);
    assert.throws(() => guardJournal(dir, 1));
    await new Promise((resolve) => setTimeout(resolve, 600));
  } finally {
    rmSync(dir, { recursive: true });
  }
});
test("literal hidden returned registry payloads and observed metadata cannot be backfilled from authentic archive", () => {
  const dir = temp();
  try {
    for (const role of ["base", "head"]) {
      const folder = path.join(dir, `dependencies/smallvec-1.16.3/${role}-smallvec-source`);
      mkdirSync(folder, { recursive: true });
      writeFileSync(path.join(folder, ".cargo_vcs_info.json"), '{"git":{}}\n');
      writeFileSync(path.join(folder, ".cargo-ok"), "opaque observed marker");
    }
    writeFileSync(path.join(dir, "locked.crate"), "separate transport authority");
    writeFileSync(path.join(dir, "physical-file-census.json"), JSON.stringify(census(dir)));
    assert.equal(validateReturned(dir).hidden_source_members_retained, true);
    const marker = path.join(dir, "dependencies/smallvec-1.16.3/head-smallvec-source/.cargo-ok");
    rmSync(marker);
    assert.throws(() => validateReturned(dir));
    writeFileSync(marker, "changed");
    assert.throws(() => validateReturned(dir));
    rmSync(marker);
    symlinkSync(path.join(dir, "locked.crate"), marker);
    assert.throws(() => validateReturned(dir));
    assert.equal(receipt(path.join(dir, "locked.crate")).bytes, 28);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
