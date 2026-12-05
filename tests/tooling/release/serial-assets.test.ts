import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

const script = path.resolve(".github/scripts/workflows/release/upload-release-assets.sh");
const assets = [
  "cli-artifacts/cli.tar.gz",
  "cli-artifacts/cli.zip",
  "cli-artifacts/cli.zip.sha256",
  "editor-extension-artifacts/editors/vscode/dist/vize.vsix",
  "editor-extension-artifacts/platform/linux.vsix.receipt.json",
  "editor-extension-artifacts/platform/linux.vsix.sig",
  "editor-extension-artifacts/editor.tar.gz",
  "vize-v1.2.3-spdx.sbom.json",
  "vize-v1.2.3-spdx.sbom.json.cosign.bundle",
];

function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), "vize-release-serial-assets-"));
  const bin = path.join(root, "bin");
  mkdirSync(bin);
  for (const asset of [...assets, "unselected.txt"]) {
    const file = path.join(root, asset);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, "payload");
  }
  for (const [name, body] of Object.entries({
    node: 'printf "prepare\\n" >> "$TRACE"\nexit "${PREPARE_STATUS:-0}"',
    gh: '[[ "$#" == 7 && "$1 $2" == "release upload" && "$3" == "v1.2.3" && "$5" == "--clobber" && "$6" == "--repo" && "$7" == "owner/repo" ]] || exit 90\nprintf "upload:%s\\n" "$4" >> "$TRACE"\n[[ "$4" != "${FAIL_ASSET:-}" ]]',
    sleep: '[[ "$1" == 1 ]] || exit 91\nprintf "pace\\n" >> "$TRACE"',
  }))
    writeFileSync(path.join(bin, name), `#!/bin/bash\n${body}\n`, { mode: 0o755 });
  const trace = path.join(root, "trace");
  const env = {
    ...process.env,
    PATH: `${bin}:/usr/bin:/bin`,
    TRACE: trace,
    RELEASE_TAG: "v1.2.3",
    VIZE_CI_FILES: root,
    GITHUB_REPOSITORY: "owner/repo",
  };
  const run = (extra = {}) =>
    spawnSync("bash", [script], { cwd: root, env: { ...env, ...extra }, encoding: "utf8" });
  return {
    root,
    trace: () => {
      try {
        return readFileSync(trace, "utf8").trim().split("\n");
      } catch {
        return [];
      }
    },
    run,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

test(
  "release uploads select all payload shapes and pace each single-file upload in order",
  { skip: process.platform !== "linux" },
  () => {
    const f = fixture();
    try {
      const result = f.run();
      assert.equal(result.status, 0, result.stderr);
      const trace = f.trace();
      assert.equal(trace[0], "prepare");
      assert.equal(trace.length, 1 + 2 * assets.length);
      const uploaded = trace.filter((row) => row.startsWith("upload:")).map((row) => row.slice(7));
      assert.deepEqual(uploaded.sort(), [...assets].sort());
      for (let i = 1; i < trace.length; i += 2) {
        assert.match(trace[i], /^upload:/u);
        assert.equal(trace[i + 1], "pace");
      }
    } finally {
      f.cleanup();
    }
  },
);

test(
  "a failed upload or draft preparation stops subsequent release writes",
  { skip: process.platform !== "linux" },
  () => {
    for (const [extra, expected] of [
      [{ PREPARE_STATUS: "7" }, ["prepare"]],
      [{ FAIL_ASSET: "cli-artifacts/cli.tar.gz" }, ["prepare", "upload:cli-artifacts/cli.tar.gz"]],
    ] as const) {
      const f = fixture();
      try {
        assert.notEqual(f.run(extra).status, 0);
        assert.deepEqual(f.trace(), expected);
      } finally {
        f.cleanup();
      }
    }
  },
);

test(
  "ambiguous asset basenames are rejected before preparing or modifying a release",
  { skip: process.platform !== "linux" },
  () => {
    const f = fixture();
    try {
      const duplicate = path.join(f.root, "editor-extension-artifacts/cli.tar.gz");
      writeFileSync(duplicate, "different payload");
      const result = f.run();
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /Duplicate release asset basename: cli\.tar\.gz/u);
      assert.deepEqual(f.trace(), []);
    } finally {
      f.cleanup();
    }
  },
);
