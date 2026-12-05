import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath, pathToFileURL } from "node:url";
import { test } from "node:test";
import { recordedCommand } from "./commands.mjs";
import { assertPhysicalFileDigest, sha } from "./contract.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const helper = path.join(here, "physical-custody.py");
const controlOut = process.env.ROOT_MATCH_CONTROL_OUT;
if (controlOut) {
  assert(path.isAbsolute(controlOut));
  assert(!fs.existsSync(controlOut), "fresh custody-control evidence directory required");
  fs.mkdirSync(controlOut, { recursive: true });
}
let captureOrdinal = 0;
function save(name, value) {
  if (controlOut)
    fs.writeFileSync(path.join(controlOut, name), JSON.stringify(value, null, 2) + "\n");
}
function retain(name, directory) {
  if (controlOut) fs.cpSync(directory, path.join(controlOut, name), { recursive: true });
}
function git(root, ...args) {
  const r = spawnSync("git", ["-C", root, ...args], { encoding: "utf8", timeout: 10_000 });
  assert.equal(r.error, undefined);
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
}
function fixture(run) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "root-match-physical-control-"));
  const root = path.join(temp, "source");
  fs.mkdirSync(root);
  fs.mkdirSync(path.join(root, "lexer"));
  try {
    git(root, "init", "-q");
    git(root, "config", "user.name", "Custody control");
    git(root, "config", "user.email", "custody-control@example.invalid");
    git(root, "config", "commit.gpgsign", "false");
    fs.writeFileSync(path.join(root, "source.rs"), "original root bytes\n");
    fs.writeFileSync(path.join(root, "lexer/source.rs"), "original lexer bytes\n");
    fs.writeFileSync(path.join(root, "driver.mjs"), "original driver bytes\n");
    fs.writeFileSync(path.join(root, ".gitignore"), "ignored.tmp\n");
    fs.symlinkSync("source.rs", path.join(root, "source-link"));
    git(root, "add", ".");
    git(root, "commit", "-qm", "physical control source");
    const original = git(root, "rev-parse", "HEAD");
    git(root, "update-index", "--add", "--cacheinfo", `160000,${original},gitlink`);
    git(root, "commit", "-qm", "typed gitlink control");
    fs.mkdirSync(path.join(root, "gitlink"));
    run({ root, temp, commit: git(root, "rev-parse", "HEAD") });
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
function capture(
  f,
  { overlays = {}, selected = ["source.rs", "lexer/source.rs", "driver.mjs", "missing.rs"] } = {},
) {
  const args = [
    helper,
    "capture",
    f.root,
    f.commit,
    JSON.stringify(overlays),
    JSON.stringify(selected),
  ];
  const r = spawnSync("python3", args, {
    encoding: "utf8",
    timeout: 10_000,
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" },
  });
  save(`${String(++captureOrdinal).padStart(3, "0")}-physical.json`, {
    program: "python3",
    args,
    status: r.status,
    signal: r.signal,
    stdout: r.stdout,
    stderr: r.stderr,
  });
  assert.equal(r.error, undefined);
  return r;
}
function pass(f, options) {
  const r = capture(f, options);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, "");
  return JSON.parse(r.stdout);
}
function refuse(f, options) {
  const r = capture(f, options);
  assert.notEqual(r.status, 0, "changed physical source was admitted");
  return r;
}

test("actual full Git tree binds all physical regular bytes, modes, symlinks, gitlinks and selected absence", () => {
  fixture((f) => {
    const r = pass(f);
    assert.equal(r.trackedFilesRead, 5);
    assert.equal(r.unpopulatedGitlinks, 1);
    assert.equal(r.canonicalSha256, r.observedSha256);
    assert.equal(r.sparseAbsent, 0);
    assert.deepEqual(
      r.entries.find((x) => x.path === "source-link"),
      {
        path: "source-link",
        mode: "120000",
        kind: "blob",
        expectedBlob: git(f.root, "rev-parse", "HEAD:source-link"),
        actualBlob: git(f.root, "rev-parse", "HEAD:source-link"),
        state: "symlink",
        bytes: 9,
      },
    );
    assert.equal(r.entries.find((x) => x.path === "gitlink").state, "gitlink");
    assert.deepEqual(r.selected.at(-1), {
      path: "missing.rs",
      mode: null,
      kind: null,
      expectedBlob: null,
      actualBlob: null,
      state: "expected-absent",
      bytes: null,
    });
  });
});

test("host actual Git subtree path resolution starts at the repository root", () => {
  fixture((f) => {
    const nested = path.join(f.root, "lexer/deeper");
    fs.mkdirSync(nested);
    assert.equal(git(nested, "ls-tree", "-r", "--name-only", f.commit, "--", "source.rs"), "");
    const script =
      "import runpy,subprocess,sys; m=runpy.run_path(sys.argv[1]); sys.stdout.buffer.write(subprocess.check_output(m['root_tree_args'](sys.argv[2],sys.argv[3],'source.rs')))";
    const r = spawnSync("python3", ["-c", script, helper, nested, f.commit], {
      encoding: "utf8",
      timeout: 10_000,
    });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, "source.rs\n");
    // A partial subtree must not be mislabeled as a complete physical receipt.
    assert.notEqual(capture({ ...f, root: nested }).status, 0);
    save("subtree-resolution.json", {
      nested,
      rawRelativePath: "",
      rootResolvedPath: r.stdout.trim(),
    });
  });
});

for (const flag of ["assume-unchanged", "skip-worktree"])
  for (const file of ["lexer/source.rs", "driver.mjs"])
    test(`actual ${flag} cannot hide changed ${file} bytes from full custody`, () => {
      fixture((f) => {
        git(f.root, "update-index", `--${flag}`, file);
        fs.writeFileSync(path.join(f.root, file), "changed hidden bytes\n");
        assert.equal(git(f.root, "diff", "--name-only", "HEAD"), "");
        assert.match(refuse(f).stderr, /changed tracked bytes/u);
      });
    });

test("missing, changed executable mode, ignored input and index drift refuse actual physical source", () => {
  fixture((f) => {
    const file = path.join(f.root, "lexer/source.rs");
    const original = fs.readFileSync(file);
    git(f.root, "update-index", "--skip-worktree", "lexer/source.rs");
    fs.unlinkSync(file);
    refuse(f);
    fs.writeFileSync(file, original);
    git(f.root, "update-index", "--no-skip-worktree", "lexer/source.rs");
    fs.chmodSync(file, 0o755);
    refuse(f);
    fs.chmodSync(file, 0o644);
    fs.writeFileSync(path.join(f.root, "ignored.tmp"), "unexpected ignored bytes");
    refuse(f);
    fs.unlinkSync(path.join(f.root, "ignored.tmp"));
    fs.writeFileSync(file, "staged replacement\n");
    git(f.root, "add", "lexer/source.rs");
    refuse(f);
  });
});

test("byte-identical file and parent-directory symlink substitutions cannot bypass actual custody", () => {
  fixture((f) => {
    const file = path.join(f.root, "lexer/source.rs"),
      original = fs.readFileSync(file);
    const outside = path.join(f.temp, "identical.rs");
    fs.writeFileSync(outside, original);
    git(f.root, "update-index", "--assume-unchanged", "lexer/source.rs");
    fs.unlinkSync(file);
    fs.symlinkSync(outside, file);
    assert.match(refuse(f).stderr, /changed regular mode/u);
    fs.unlinkSync(file);
    fs.writeFileSync(file, original);
    const originalDir = path.join(f.temp, "identical-directory");
    fs.renameSync(path.join(f.root, "lexer"), originalDir);
    fs.symlinkSync(originalDir, path.join(f.root, "lexer"));
    assert.match(refuse(f).stderr, /physical parent directory/u);
  });
});

test("tracked symlink targets and gitlink physical types remain bound to expected tree", () => {
  fixture((f) => {
    const link = path.join(f.root, "source-link");
    fs.unlinkSync(link);
    fs.symlinkSync("lexer/source.rs", link);
    refuse(f);
    fs.unlinkSync(link);
    fs.symlinkSync("source.rs", link);
    const gitlink = path.join(f.root, "gitlink");
    fs.rmdirSync(gitlink);
    const outside = path.join(f.temp, "empty-directory");
    fs.mkdirSync(outside);
    fs.symlinkSync(outside, gitlink);
    refuse(f);
    fs.unlinkSync(gitlink);
    fs.mkdirSync(gitlink);
    fs.writeFileSync(path.join(gitlink, "unexpected"), "populated");
    refuse(f);
  });
});

test("only exact known physical overlay bytes and modes are permitted", () => {
  fixture((f) => {
    const example = path.join(f.root, "examples/observer.rs"),
      frozen = path.join(f.temp, "observer.rs");
    fs.mkdirSync(path.dirname(example));
    fs.writeFileSync(frozen, "fn main() {}\n");
    fs.copyFileSync(frozen, example);
    const options = { overlays: { "examples/observer.rs": frozen } };
    assert.equal(
      pass(f, options).overlaySha256["examples/observer.rs"],
      sha(fs.readFileSync(frozen)),
    );
    fs.writeFileSync(example, "fn wrong() {}\n");
    refuse(f, options);
    fs.copyFileSync(frozen, example);
    fs.chmodSync(example, 0o755);
    refuse(f, options);
  });
});

test("durable recorder records exact argv/cwd before actual success and preserves timeout partial streams", () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "root-match-command-control-"));
  try {
    const args = [
      "-e",
      "process.stdout.write('actual stdout\\n');process.stderr.write('actual stderr\\n')",
      "a b",
      "literal $() `bytes`",
    ];
    const good = recordedCommand(temp, "success", process.execPath, args, {
      cwd: temp,
      env: process.env,
      timeout: 5000,
    });
    assert.equal(good.row.status, 0);
    assert.equal(good.stdout, "actual stdout\n");
    assert.equal(good.stderr, "actual stderr\n");
    const timed = recordedCommand(
      temp,
      "timeout",
      process.execPath,
      [
        "-e",
        "process.stdout.write('partial stdout\\n');process.stderr.write('partial stderr\\n');setInterval(()=>{},1000)",
      ],
      { cwd: temp, env: process.env, timeout: 500 },
    );
    assert.equal(timed.row.status, null);
    assert.equal(timed.row.signal, "SIGTERM");
    assert.match(timed.row.error, /ETIMEDOUT/u);
    assert.equal(timed.stdout, "partial stdout\n");
    assert.equal(timed.stderr, "partial stderr\n");
    const rows = fs
      .readFileSync(path.join(temp, "commands.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map(JSON.parse);
    assert.deepEqual(
      rows.map((x) => [x.label, x.event]),
      [
        ["success", "start"],
        ["success", "end"],
        ["timeout", "start"],
        ["timeout", "end"],
      ],
    );
    assert.deepEqual(rows[0].args, args);
    assert.equal(rows[0].cwd, temp);
    assert.equal(rows[0].executable, process.execPath);
    assert.equal(Object.hasOwn(rows[0], "status"), false);
    assert.equal(Object.hasOwn(rows[0], "ended_at"), false);
  } finally {
    retain("normal-and-timeout-recorder", temp);
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test("actual parent SIGKILL preserves fsynced unfinished start and child partial outputs without invented end", async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "root-match-hardkill-control-"));
  let wrapper, childPid;
  try {
    const args = [
      "-e",
      "process.stderr.write('hardkill partial stderr\\n');process.stdout.write('ready '+process.pid+'\\n');setInterval(()=>{},1000)",
    ];
    const script = `import { recordedCommand } from ${JSON.stringify(pathToFileURL(path.join(here, "commands.mjs")).href)};recordedCommand(${JSON.stringify(temp)},'hardkill',process.execPath,${JSON.stringify(args)},{cwd:${JSON.stringify(temp)},env:process.env,timeout:30000});`;
    wrapper = spawn(process.execPath, ["--input-type=module", "-e", script], { stdio: "ignore" });
    const exit = once(wrapper, "exit"),
      deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const file = path.join(temp, "hardkill.stdout");
      if (fs.existsSync(file)) {
        const match = /^ready (\d+)\n$/u.exec(fs.readFileSync(file, "utf8"));
        if (match) {
          childPid = Number(match[1]);
          break;
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert(
      childPid && childPid !== process.pid && childPid !== wrapper.pid,
      "actual unrelated child must have started",
    );
    wrapper.kill("SIGKILL");
    const [status, signal] = await exit;
    assert.equal(status, null);
    assert.equal(signal, "SIGKILL");
    const journal = fs
      .readFileSync(path.join(temp, "commands.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map(JSON.parse);
    assert.equal(journal.length, 1);
    assert.equal(journal[0].event, "start");
    assert.deepEqual(journal[0].args, args);
    assert.equal(journal[0].cwd, temp);
    assert.equal(Object.hasOwn(journal[0], "ended_at"), false);
    assert.equal(Object.hasOwn(journal[0], "status"), false);
    assert.equal(
      fs.readFileSync(path.join(temp, "hardkill.stderr"), "utf8"),
      "hardkill partial stderr\n",
    );
    save("hardkill-result.json", {
      parent_status: status,
      parent_signal: signal,
      child_pid: childPid,
      journal,
    });
  } finally {
    if (wrapper && wrapper.exitCode === null && wrapper.signalCode === null)
      wrapper.kill("SIGKILL");
    if (childPid) {
      try {
        process.kill(childPid, "SIGKILL");
      } catch (error) {
        if (error.code !== "ESRCH") throw error;
      }
    }
    retain("parent-hardkill-recorder", temp);
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test("executed-path and retained-copy file guards each refuse independent byte or symlink mutation", () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "root-match-binary-custody-control-"));
  try {
    const executed = path.join(temp, "executed.elf"),
      retained = path.join(temp, "retained.elf"),
      bytes = Buffer.from("fixed independent custody control bytes");
    fs.writeFileSync(executed, bytes);
    fs.writeFileSync(retained, bytes);
    const expected = sha(bytes);
    assertPhysicalFileDigest(executed, expected);
    assertPhysicalFileDigest(retained, expected);
    fs.writeFileSync(retained, "changed retained copy");
    assertPhysicalFileDigest(executed, expected);
    assert.throws(() => assertPhysicalFileDigest(retained, expected));
    fs.writeFileSync(retained, bytes);
    fs.writeFileSync(executed, "changed executed source");
    assertPhysicalFileDigest(retained, expected);
    assert.throws(() => assertPhysicalFileDigest(executed, expected));
    fs.writeFileSync(executed, bytes);
    fs.unlinkSync(retained);
    fs.symlinkSync(executed, retained);
    assert.throws(() => assertPhysicalFileDigest(retained, expected));
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
