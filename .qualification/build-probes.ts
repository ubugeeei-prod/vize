/** Cargo owns the benchmark-only example graph. Shipping CLI bytes predate the overlay. */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  copyFileSync,
  chmodSync,
  statSync,
  unlinkSync,
} from "node:fs";
import { resolve, join, dirname } from "node:path";
import { readJson, isSourceRecords, isRetainedCli, isBinaryRecords } from "./schema.ts";
import {
  cargoRows,
  coreLibraries,
  procMacros,
  fileHash,
  compilerIdentity,
  normalProfile,
  coreNames,
  target,
} from "./cargo-artifacts.ts";
import { sides, type BinaryRecord, type Side } from "./types.ts";
const sources = readJson("evidence/sources.json", isSourceRecords);
const records = {} as Record<Side, BinaryRecord>;
const example = "project_discovery_qualification";
for (const side of sides) {
  const root = resolve(side),
    normal = readJson(`evidence/${side}-cli-retained.json`, isRetainedCli);
  assert.equal(normal.source, sources[side].head);
  assert.equal(normal.tree, sources[side].tree);
  assert.equal(fileHash(normal.cli.path), normal.cli.sha256);
  assert.equal(fileHash(normal.cli.sourcePath), normal.cli.sha256);
  assert.deepEqual(compilerIdentity(), normal.compiler);
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
  assert.equal(git("status", "--porcelain", "--untracked-files=all"), "");
  const relative = `crates/vize/examples/${example}.rs`,
    overlay = join(root, relative),
    bytes = readFileSync(`evidence/${side}-probe.rs`);
  assert.equal(existsSync(overlay), false);
  mkdirSync(dirname(overlay), { recursive: true });
  writeFileSync(overlay, bytes);
  const floor = execFileSync("node", ["tools/support/github/glibc-floor.ts", "target", target], {
    cwd: root,
    encoding: "utf8",
  }).trim();
  assert.equal(floor, target + ".2.17");
  const args = [
    "zigbuild",
    "--locked",
    "--release",
    "-p",
    "vize",
    "--target",
    floor,
    "--example",
    example,
    "--message-format=json",
  ];
  writeFileSync(
    `evidence/${side}-overlay.json`,
    JSON.stringify(
      {
        source: normal.source,
        tree: normal.tree,
        path: relative,
        sha256: fileHash(overlay),
        sourceProbeSha256: sources[side].probeSha256,
        command: ["cargo", ...args],
        authority:
          "benchmark-only source-bound Cargo example; dev graph recorded; no normal CLI/source authority change",
        normalCliSha256: normal.cli.sha256,
      },
      null,
      2,
    ) + "\n",
  );
  assert.equal(fileHash(overlay), sources[side].probeSha256);
  try {
    assert.equal(git("status", "--porcelain", "--untracked-files=all"), `?? ${relative}`);
    const run = spawnSync("cargo", args, {
      cwd: root,
      maxBuffer: 128 * 1024 * 1024,
      timeout: 1200000,
      killSignal: "SIGKILL",
    });
    const buildJson = `evidence/${side}-example-build.jsonl`;
    writeFileSync(buildJson, run.stdout ?? Buffer.alloc(0));
    writeFileSync(`evidence/${side}-example-build.stderr.bin`, run.stderr ?? Buffer.alloc(0));
    writeFileSync(
      `evidence/${side}-example-verdict.json`,
      JSON.stringify(
        { status: run.status, signal: run.signal, error: run.error?.message ?? null },
        null,
        2,
      ) + "\n",
    );
    assert.equal(run.error, undefined);
    assert.equal(run.signal, null);
    assert.equal(run.status, 0, `${side} Cargo example failed; raw build outputs retained`);
    const rows = cargoRows(buildJson),
      matches = rows.filter(
        (row) =>
          row.reason === "compiler-artifact" &&
          row.target?.name === example &&
          row.target.kind?.length === 1 &&
          row.target.kind[0] === "example",
      );
    assert.equal(matches.length, 1);
    const artifact = matches[0]!;
    assert(normalProfile(artifact));
    assert.deepEqual(artifact.features, ["default", "glyph", "maestro"]);
    assert(artifact.executable && statSync(artifact.executable).isFile());
    const destination = resolve(`evidence/${side}-probe`);
    copyFileSync(artifact.executable, destination);
    chmodSync(destination, statSync(artifact.executable).mode & 0o555);
    const libraries = coreLibraries(rows);
    const graph = Object.fromEntries(
      coreNames.map((name) => {
        const a = normal.libraries[name],
          b = libraries[name];
        assert(a && b);
        return [
          name,
          {
            normal: a,
            observer: b,
            sha256Equal: a.sha256 === b.sha256,
            featuresEqual:
              JSON.stringify(a.artifact.features) === JSON.stringify(b.artifact.features),
            profileEqual: JSON.stringify(a.artifact.profile) === JSON.stringify(b.artifact.profile),
          },
        ];
      }),
    );
    writeFileSync(
      `evidence/${side}-example-graph.json`,
      JSON.stringify(
        {
          authority:
            "diagnostic-only kernel; no shipping equivalence inferred from auxiliary graph",
          compiler: compilerIdentity(),
          artifact,
          core: graph,
          procMacros: procMacros(rows),
        },
        null,
        2,
      ) + "\n",
    );
    records[side] = {
      probe: { path: destination, sha256: fileHash(destination) },
      cli: normal.cli,
      libraries: Object.fromEntries(
        Object.entries(libraries).map(([name, value]) => [
          name,
          { path: value.path, sha256: value.sha256 },
        ]),
      ),
      probeCompileCommand: ["cargo", ...args],
    };
  } finally {
    assert.equal(fileHash(overlay), sources[side].probeSha256, "unexpected observer edit");
    unlinkSync(overlay);
    assert.equal(git("status", "--porcelain", "--untracked-files=all"), "");
    assert.equal(git("rev-parse", "HEAD"), normal.source);
    assert.equal(git("rev-parse", "HEAD^{tree}"), normal.tree);
    assert.equal(fileHash(normal.cli.path), normal.cli.sha256);
    assert.equal(fileHash(normal.cli.sourcePath), normal.cli.sha256);
  }
}
assert(isBinaryRecords(records));
writeFileSync("evidence/binaries.json", JSON.stringify(records, null, 2) + "\n");
