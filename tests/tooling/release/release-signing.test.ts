import { installToolingProgram } from "../support/program-path.ts";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { editorPlatformAssets } from "../../../.x/support/release/editor-platforms.ts";

const command = fileURLToPath(
  new URL("../../../.x/support/release/sign_release_artifacts.ts", import.meta.url),
);
const tag = "v0.461.0";
const assets = [
  ...[
    "aarch64-apple-darwin",
    "aarch64-pc-windows-msvc",
    "aarch64-unknown-linux-gnu",
    "aarch64-unknown-linux-musl",
    "x86_64-apple-darwin",
    "x86_64-pc-windows-msvc",
    "x86_64-unknown-linux-gnu",
    "x86_64-unknown-linux-musl",
  ].map(
    (target) => `cli-artifacts/vize-${target}.${target.includes("windows") ? "zip" : "tar.gz"}`,
  ),
  "editor-extension-artifacts/language_tools/editors/vscode/dist/vize.vsix",
  ...["emacs", "helix", "nvim", "vim", "zed"].map(
    (editor) => `editor-extension-artifacts/${editor}-vize-extension.tar.gz`,
  ),
  `vize-${tag}-cyclonedx.sbom.json`,
  `vize-${tag}-spdx.sbom.json`,
].sort();
const suffixes = [".cosign.bundle", ".pem", ".sig"];
const hash = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

// The executable records real process boundaries. Its release-file barrier makes
// overlap deterministic, and append-only events avoid a shared counter race.

interface Event {
  type: string;
  input: string;
  pid: number;
  args: string[];
  yes: string;
  tufRoot: string;
  cacheExists: boolean;
  cacheMode: number;
}
function fixture(includePlatforms = false) {
  const root = mkdtempSync(path.join(tmpdir(), "vize-release-signing-"));
  const bin = path.join(root, "bin");
  mkdirSync(bin);
  const temporary = path.join(root, "temporary"),
    ambient = path.join(root, "ambient-tuf");
  mkdirSync(temporary);
  mkdirSync(ambient);
  writeFileSync(path.join(ambient, "trusted-marker"), "ambient must remain unchanged\n");
  const fixtureAssets = [...assets, ...(includePlatforms ? editorPlatformAssets() : [])].sort();
  for (const file of fixtureAssets) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    const contents = `original bytes ${file}\n`;
    writeFileSync(path.join(root, file), contents);
    if (!file.endsWith(".sbom.json"))
      writeFileSync(
        path.join(root, `${file}.sha256`),
        `${hash(contents)}  ${path.basename(file)}\n`,
      );
  }
  const signer = path.join(bin, "cosign");
  installToolingProgram(signer, "release/sign-with-local-barrier.js");
  chmodSync(signer, 0o755);
  const events = path.join(root, "events.jsonl");
  const release = path.join(root, "release");
  const late = path.join(root, "late");
  const childReady = path.join(root, "child-ready");
  function rows(): Event[] {
    return existsSync(events)
      ? readFileSync(events, "utf8")
          .trim()
          .split("\n")
          .filter(Boolean)
          .map((row) => JSON.parse(row) as Event)
      : [];
  }
  function start(mode = "success", barrier = false, actualTag = tag) {
    if (!barrier) writeFileSync(release, "go");
    const child = spawn(process.execPath, [command, actualTag], {
      cwd: root,
      env: {
        ...process.env,
        PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`,
        COSIGN_YES: "true",
        TMPDIR: temporary,
        TUF_ROOT: ambient,
        FAKE_MODE: mode,
        VIZE_EDITOR_PLATFORM_ARTIFACTS: includePlatforms ? "1" : "0",
        FAKE_TARGET: "cli-artifacts/vize-x86_64-apple-darwin.tar.gz",
        FAKE_EVENTS: events,
        FAKE_RELEASE: release,
        FAKE_LATE: late,
        FAKE_CHILD_READY: childReady,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "",
      stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      stderr += chunk;
    });
    const closed = new Promise<{
      code: number | null;
      signal: NodeJS.Signals | null;
      stdout: string;
      stderr: string;
    }>((resolve, reject) => {
      child.once("error", reject);
      child.once("close", (code, signal) => resolve({ code, signal, stdout, stderr }));
    });
    return { child, closed };
  }
  return {
    signer,
    assets: fixtureAssets,
    root,
    rows,
    start,
    release,
    late,
    childReady,
    temporary,
    ambient,
    clean: () => {
      assert.deepEqual(readdirSync(temporary), [], "private TUF caches remain after child reaping");
      assert.deepEqual(readdirSync(ambient), ["trusted-marker"]);
      assert.equal(
        readFileSync(path.join(ambient, "trusted-marker"), "utf8"),
        "ambient must remain unchanged\n",
      );
      rmSync(root, { recursive: true, force: true });
    },
  };
}

async function until(predicate: () => boolean): Promise<void> {
  const deadline = Date.now() + 10_000;
  while (!predicate()) {
    assert.ok(Date.now() < deadline, "bounded process fixture condition timed out");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

function notAlive(pid: number) {
  assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
}

test("four actual signers overlap, all sixteen original protocols and forty-eight outputs remain exact", async () => {
  const f = fixture();
  try {
    const before = new Map(
      assets.map((file) => [file, hash(readFileSync(path.join(f.root, file)))]),
    );
    const run = f.start("tuf-lock", true);
    await until(() => f.rows().filter((event) => event.type === "start").length === 4);
    assert.equal(f.rows().filter((event) => event.type === "finish").length, 0);
    writeFileSync(f.release, "go");
    const result = await run.closed;
    assert.equal(result.code, 0, result.stderr);
    const events = f.rows();
    let active = 0,
      peak = 0;
    for (const event of events) {
      active += event.type === "start" ? 1 : -1;
      peak = Math.max(peak, active);
    }
    assert.equal(active, 0);
    assert.equal(peak, 4);
    const starts = events.filter((event) => event.type === "start");
    assert.deepEqual(starts.map((event) => event.input).sort(), assets);
    assert.equal(new Set(starts.map((row) => row.tufRoot)).size, 4);
    for (const row of events) {
      assert.notEqual(row.tufRoot, f.ambient);
      assert.equal(path.dirname(row.tufRoot), f.temporary);
      assert.equal(row.cacheExists, true, "cache removed before a signer finished");
      assert.equal(row.cacheMode, 0o700);
      assert.equal(existsSync(row.tufRoot), false, "owned cache remains after return");
    }
    for (const row of starts) {
      assert.deepEqual(row.args, [
        "sign-blob",
        "--yes",
        "--bundle",
        row.input + ".cosign.bundle",
        "--output-certificate",
        row.input + ".pem",
        "--output-signature",
        row.input + ".sig",
        row.input,
      ]);
      assert.equal(row.yes, "true");
      notAlive(row.pid);
      for (const [index, suffix] of suffixes.entries()) {
        const option = ["--bundle", "--output-certificate", "--output-signature"][index];
        assert.equal(
          readFileSync(path.join(f.root, row.input + suffix), "utf8"),
          `${option} ${row.input} original bytes ${row.input}\n`,
        );
      }
    }
    const receipt = JSON.parse(result.stdout.trim().split("\n").at(-1)!) as {
      inputs: Record<string, string>;
      outputs: Record<string, string>;
    };
    assert.deepEqual(receipt.inputs, Object.fromEntries(before));
    assert.equal(Object.keys(receipt.outputs).length, 48);
    for (const [file, digest] of Object.entries(receipt.outputs))
      assert.equal(digest, hash(readFileSync(path.join(f.root, file))));
  } finally {
    f.clean();
  }
});

test("platform signing includes every exact VSIX and provider receipt and refuses a missing target", async () => {
  const f = fixture(true);
  try {
    const result = await f.start().closed;
    assert.equal(result.code, 0, result.stderr);
    const receipt = JSON.parse(result.stdout.trim().split("\n").at(-1)!);
    assert.equal(f.assets.length, 32);
    assert.deepEqual(Object.keys(receipt.inputs).sort(), f.assets);
    assert.equal(Object.keys(receipt.outputs).length, 96);
  } finally {
    f.clean();
  }
  const missing = fixture(true);
  try {
    rmSync(path.join(missing.root, editorPlatformAssets()[0]));
    const result = await missing.start().closed;
    assert.notEqual(result.code, 0);
    assert.equal(missing.rows().length, 0, "missing platform bytes must fail before any signer");
  } finally {
    missing.clean();
  }
});

test("a signer failure stops queued work and reaps every overlapping child before returning", async () => {
  const f = fixture();
  try {
    const run = f.start("fail", true);
    const result = await run.closed;
    assert.equal(result.code, 1);
    assert.match(result.stderr, /Signer failed/);
    assert.ok(f.rows().length <= 4, "failed cohort must not start queued assets");
    for (const row of f.rows()) notAlive(row.pid);
    const snapshot = readFileSync(path.join(f.root, "events.jsonl"), "utf8");
    writeFileSync(f.release, "go");
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(readFileSync(path.join(f.root, "events.jsonl"), "utf8"), snapshot);
    assert.doesNotMatch(result.stdout, /vize-release-signing-v1/);
  } finally {
    f.clean();
  }
});

test("a signer spawn failure removes every private cache without touching ambient trust", async () => {
  const f = fixture();
  try {
    writeFileSync(f.signer, "#!/vize-missing-signer-interpreter\n");
    const result = await f.start().closed;
    assert.equal(result.code, 1);
    assert.match(result.stderr, /ENOENT/);
    assert.deepEqual(f.rows(), []);
    assert.doesNotMatch(result.stdout, /vize-release-signing-v1/);
  } finally {
    f.clean();
  }
});

test("SIGTERM abort waits for all four owned children and never leaves late outputs", async () => {
  const f = fixture();
  try {
    const run = f.start("success", true);
    await until(() => f.rows().filter((row) => row.type === "start").length === 4);
    run.child.kill("SIGTERM");
    const result = await run.closed;
    assert.equal(result.code, 143);
    assert.equal(result.signal, null);
    assert.match(result.stderr, /aborted|Signer failed/);
    for (const row of f.rows()) notAlive(row.pid);
    writeFileSync(f.release, "go");
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(f.rows().length, 4);
  } finally {
    f.clean();
  }
});

test("a successful leader with a live descendant is refused and its late writer is killed", async () => {
  const f = fixture();
  try {
    const run = f.start("descendant", true);
    await until(() => existsSync(f.childReady));
    const pid = Number(readFileSync(f.childReady, "utf8"));
    const result = await run.closed;
    assert.equal(result.code, 1);
    assert.match(result.stderr, /descendants|process group remains/);
    writeFileSync(f.release, "go");
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(existsSync(f.late), false);
    notAlive(pid);
    for (const row of f.rows()) notAlive(row.pid);
  } finally {
    f.clean();
  }
});

test("the same uncontained descendant really writes after its successful leader exits", async () => {
  const f = fixture();
  try {
    const control = spawn(f.signer, ["cli-artifacts/vize-x86_64-apple-darwin.tar.gz"], {
      cwd: f.root,
      detached: true,
      stdio: "ignore",
      env: {
        ...process.env,
        TUF_ROOT: f.ambient,
        FAKE_MODE: "descendant",
        FAKE_TARGET: "cli-artifacts/vize-x86_64-apple-darwin.tar.gz",
        FAKE_EVENTS: path.join(f.root, "events.jsonl"),
        FAKE_RELEASE: f.release,
        FAKE_CHILD_READY: f.childReady,
        FAKE_LATE: f.late,
      },
    });
    const closed = new Promise<number | null>((resolve, reject) => {
      control.once("error", reject);
      control.once("close", resolve);
    });
    assert.equal(await closed, 0);
    const pid = Number(readFileSync(f.childReady, "utf8"));
    assert.equal(existsSync(f.late), false);
    writeFileSync(f.release, "go");
    // Creating the file and completing its write are separate filesystem events.
    await until(() => existsSync(f.late) && readFileSync(f.late, "utf8") === "late child wrote");
    assert.equal(readFileSync(f.late, "utf8"), "late child wrote");
    await until(() => {
      try {
        process.kill(pid, 0);
        return false;
      } catch (error) {
        assert.equal((error as NodeJS.ErrnoException).code, "ESRCH");
        return true;
      }
    });
  } finally {
    f.clean();
  }
});

for (const mode of ["mutate", "missing", "empty", "symlink", "extra"]) {
  test(`successful child exits cannot hide ${mode} output/input corruption`, async () => {
    const f = fixture();
    try {
      const result = await f.start(mode).closed;
      assert.equal(result.code, 1, result.stdout);
      assert.match(
        result.stderr,
        /changed during signing|closure differs|nonempty regular file|non-regular release entry/,
      );
      assert.equal(f.rows().filter((row) => row.type === "finish").length, 16);
      assert.doesNotMatch(result.stdout, /vize-release-signing-v1/);
      for (const row of f.rows()) notAlive(row.pid);
    } finally {
      f.clean();
    }
  });
}

test("missing assets, stale signatures, wrong checksums and linked inputs fail before any signer", async () => {
  for (const mode of ["missing", "stale", "checksum", "symlink"]) {
    const f = fixture();
    try {
      const first = path.join(f.root, assets[0]);
      if (mode === "missing") rmSync(first);
      if (mode === "stale") writeFileSync(first + ".sig", "old");
      if (mode === "checksum") writeFileSync(first + ".sha256", "wrong");
      if (mode === "symlink") {
        rmSync(first);
        symlinkSync(path.join(f.root, assets[1]), first);
      }
      const result = await f.start().closed;
      assert.equal(result.code, 1);
      assert.equal(f.rows().length, 0);
    } finally {
      f.clean();
    }
  }
});

test("invalid tag paths cannot select a different input/output set", async () => {
  const f = fixture();
  try {
    const result = await f.start("success", false, "v0.461.0/../../outside").closed;
    assert.equal(result.code, 1);
    assert.equal(f.rows().length, 0);
  } finally {
    f.clean();
  }
});
