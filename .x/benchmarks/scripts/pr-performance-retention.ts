/** Retain actual stock-observer producer output before qualifying its metadata. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  constants,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parse as parseToml } from "@iarna/toml";
import { flags, verifyPrPerformanceBuildPair } from "./pr-performance-build.ts";
import { verifyObservationBindings } from "./pr-performance-observation-binding.ts";
import {
  producerDependencyPackage,
  verifyProducerDependencyLinks,
} from "./pr-performance-retention-links.ts";
import { sourcePath } from "./role-move-consumer.ts";
import type { RetainedSymlink } from "./pr-performance-retention-links.ts";

const roles = ["base", "head"] as const;
type Role = (typeof roles)[number];
type Row = Record<string, unknown>;
const object = (value: unknown): Row => {
  assert(value !== null && typeof value === "object" && !Array.isArray(value));
  return value as Row;
};
const json = (file: string) => object(JSON.parse(readFileSync(file, "utf8")));
const hash = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");
const gitRaw = (root: string, ...args: string[]) =>
  execFileSync("git", ["-C", root, ...args], { encoding: "utf8" });
const git = (root: string, ...args: string[]) => gitRaw(root, ...args).trim();
function write(file: string, value: unknown) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
}

export function retainOriginalFile(original: string, retained: string) {
  assert(lstatSync(original).isFile() && !lstatSync(original).isSymbolicLink());
  assert.equal(realpathSync(original), original, "producer path must not traverse a symlink");
  mkdirSync(dirname(retained), { recursive: true });
  copyFileSync(original, retained, constants.COPYFILE_EXCL);
  assert(readFileSync(original).equals(readFileSync(retained)), "retained bytes changed");
  return { original, retained, bytes: lstatSync(retained).size, sha256: hash(retained) };
}
type RetainedFile = ReturnType<typeof retainOriginalFile>;

function identity(root: string, expected: string) {
  assert.match(expected, /^[a-f0-9]{40}$/u);
  assert.equal(realpathSync(root), root, "checkout must be physical");
  assert.equal(git(root, "rev-parse", "HEAD"), expected);
  assert.equal(git(root, "status", "--porcelain", "--untracked-files=all"), "");
  return { sourceSha: expected, treeSha: git(root, "rev-parse", "HEAD^{tree}") };
}

/** Every lock comes from the exact source tree, never a new controller allowlist. */
export function sourceIdentity(root: string, expected: string) {
  const current = identity(root, expected);
  assert.equal(
    gitRaw(
      root,
      "ls-files",
      "--others",
      "--ignored",
      "--exclude-standard",
      "-z",
      "--",
      "Cargo.lock",
      "**/Cargo.lock",
    ),
    "",
    "ignored foreign Cargo locks are not committed source inputs",
  );
  // A source from before the role-folder move keeps the CLI at its recorded path.
  const cliRoot = relative(root, sourcePath(root, "cli/vize"));
  const cliManifest = `${cliRoot}/Cargo.toml`;
  const cliEntrypoint = `${cliRoot}/src/main.rs`;
  const manifests = [
    "Cargo.toml",
    "Cargo.lock",
    ".cargo/config.toml",
    ".cargo/config",
    cliManifest,
    cliEntrypoint,
  ];
  // identity() already proved a clean HEAD/index. Ask Git for every tracked lock
  // and the exact build inputs instead of buffering every unrelated source path.
  const tracked = gitRaw(
    root,
    "ls-files",
    "--cached",
    "-z",
    "--",
    "Cargo.lock",
    ":(glob)**/Cargo.lock",
    ...manifests,
  )
    .split("\0")
    .filter(Boolean);
  const locks = tracked.filter((file) => basename(file) === "Cargo.lock").sort();
  for (const file of [cliManifest, cliEntrypoint])
    assert(tracked.includes(file), `CLI owner must be committed: ${file}`);
  const files = Object.fromEntries(
    [...new Set([...locks, ...manifests])].sort().map((file) => {
      const location = join(root, file);
      if (!tracked.includes(file)) {
        assert(!existsSync(location), `${file}: uncommitted build input`);
        return [file, null];
      }
      assert(lstatSync(location).isFile() && !lstatSync(location).isSymbolicLink());
      assert.equal(realpathSync(location), location);
      const committed = execFileSync("git", ["-C", root, "show", `HEAD:${file}`]);
      assert(readFileSync(location).equals(committed), `${file}: physical bytes differ from Git`);
      return [file, { blob: git(root, "rev-parse", `HEAD:${file}`), sha256: hash(location) }];
    }),
  );
  const manifest = object(parseToml(readFileSync(join(root, cliManifest), "utf8")));
  const owner = object(manifest.package);
  assert.equal(owner.name, "vize", "committed CLI package must be vize");
  const version =
    typeof owner.version === "string"
      ? owner.version
      : (() => {
          assert.deepEqual(
            owner.version,
            { workspace: true },
            "CLI version must be explicit or inherited from its own workspace",
          );
          const workspace = object(parseToml(readFileSync(join(root, "Cargo.toml"), "utf8")));
          return object(object(workspace.workspace).package).version;
        })();
  assert(typeof version === "string", "committed CLI version is required");
  assert.match(version, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u);
  assert(Array.isArray(manifest.bin), "committed CLI must declare its binary target");
  const bins = manifest.bin.map(object).filter((target) => target.name === "vize");
  assert.equal(bins.length, 1, "committed CLI must declare one vize binary");
  assert.equal(bins[0]!.path, "src/main.rs", "committed CLI entrypoint must be src/main.rs");
  const manifestPath = join(root, cliManifest);
  const cli = {
    manifestPath,
    entrypointPath: join(root, cliEntrypoint),
    packageName: "vize",
    version,
    packageId: `path+${pathToFileURL(dirname(manifestPath)).href}#${version}`,
  };
  return { ...current, locks, files, cli };
}

function settings(env: NodeJS.ProcessEnv) {
  const workspace = realpathSync(env.GITHUB_WORKSPACE ?? "");
  const temporary = realpathSync(env.RUNNER_TEMP ?? "");
  assert.match(env.GITHUB_RUN_ID ?? "", /^\d+$/u);
  assert.match(env.GITHUB_RUN_ATTEMPT ?? "", /^\d+$/u);
  return {
    workspace,
    directory: join(workspace, "performance-observation/stock-custody"),
    binary: (role: Role) =>
      join(
        temporary,
        `pr-performance-${role}-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}`,
        "ci-opt/vize",
      ),
  };
}

function sourcesAndDriver(env: NodeJS.ProcessEnv, workspace: string) {
  assert.equal(env.DRIVER_SHA, env.GITHUB_WORKFLOW_SHA, "driver must own this workflow");
  const sources = { base: env.BASE_SHA!, head: env.HEAD_SHA! };
  const driver = identity(join(workspace, "driver"), env.DRIVER_SHA!);
  const sourcePairPath = join(workspace, "performance-observation/source-pair.json");
  const pair = json(sourcePairPath);
  assert.equal(pair.schema, 1);
  assert.equal(pair.event, env.GITHUB_EVENT_NAME);
  assert.equal(pair.base, sources.base);
  assert.equal(pair.head, sources.head);
  assert.equal(pair.driver, driver.sourceSha);
  assert.equal(pair.driverTree, driver.treeSha);
  return {
    driver,
    sources: Object.fromEntries(
      roles.map((role) => [role, sourceIdentity(join(workspace, role), sources[role])]),
    ),
    sourcePair: { sha256: hash(sourcePairPath), contents: pair },
  };
}

function retainTree(
  original: string,
  retained: string,
  files: RetainedFile[],
  links: RetainedSymlink[],
  metadataRoot: string,
  failures: string[],
) {
  try {
    const info = lstatSync(original, { throwIfNoEntry: false });
    if (!info) return;
    if (info.isSymbolicLink()) {
      const key = createHash("sha256").update(original).digest("hex");
      const metadata = join(metadataRoot, key + ".json");
      const target = readlinkSync(original);
      const link: RetainedSymlink = {
        original,
        retained: metadata,
        target,
        traversed: false,
        sha256: null,
        disposition: "diagnostic",
      };
      // Even a refused exclusive metadata write must keep the rejected path in the admission guard.
      links.push(link);
      write(metadata, { original, target, traversed: false });
      link.sha256 = hash(metadata);
      return;
    }
    if (info.isDirectory()) {
      for (const name of readdirSync(original).sort())
        retainTree(
          join(original, name),
          join(retained, name),
          files,
          links,
          metadataRoot,
          failures,
        );
    } else files.push(retainOriginalFile(original, retained));
  } catch (error) {
    failures.push(`raw retention: ${String(error)}`);
  }
}

export function assertReceiptReport(file: string, receipt: Row, captured: unknown) {
  const row = object(captured);
  assert.equal(row.path, file);
  assert.equal(row.sha256, hash(file));
  assert.deepEqual(row.contents, receipt);
}

function validateRole(
  role: Role,
  workspace: string,
  expectedBinary: string,
  image: RetainedFile | undefined,
  source: ReturnType<typeof sourceIdentity>,
  receipt: Row,
  report: Row,
) {
  assert(image, `${role}: actual producer image missing`);
  assert(
    readFileSync(image.retained)
      .subarray(0, 4)
      .equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46])),
    "not an ELF",
  );
  assert.equal(image.original, expectedBinary);
  assert.equal(receipt.sourceSha, source.sourceSha);
  assert.equal(receipt.treeSha, source.treeSha);
  assert.equal(receipt.sourceRoot, join(workspace, role));
  assert.equal(receipt.targetDir, dirname(dirname(expectedBinary)));
  assert.equal(receipt.binary, expectedBinary);
  assert.deepEqual(
    object(receipt.cargo).args,
    flags,
    `${role}: Cargo recipe must match the stock producer`,
  );
  const owner = object(receipt.cargoArtifact);
  const profile = object(receipt.profile);
  const manifests = object(receipt.manifests);
  assert.equal(owner.executable, expectedBinary);
  assert.equal(receipt.binarySha256, image.sha256);
  assert.equal(receipt.binaryBytes, image.bytes);
  assert.equal(hash(expectedBinary), image.sha256);
  assert.equal(hash(image.retained), image.sha256);
  for (const [file, digest] of Object.entries(manifests))
    assert.equal(digest, source.files[file]?.sha256 ?? null, `${role}: wrong manifest ${file}`);
  assert.deepEqual(Object.keys(manifests).sort(), [
    ".cargo/config",
    ".cargo/config.toml",
    "Cargo.lock",
    "Cargo.toml",
  ]);
  const receiptPath = join(workspace, "performance-observation/build", `${role}.json`);
  const artifacts = readFileSync(receiptPath + ".stdout.jsonl", "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .filter(
      (row) =>
        row.reason === "compiler-artifact" &&
        row.target?.name === "vize" &&
        row.target.kind.includes("bin"),
    );
  assert.equal(artifacts.length, 1, "one actual owning Cargo producer is required");
  const artifact = artifacts[0];
  assert.deepEqual(artifact.target.kind, ["bin"], `${role}: Cargo target must be the CLI binary`);
  assert.deepEqual(artifact.target.crate_types, ["bin"], `${role}: Cargo crate type must be bin`);
  assert.equal(
    artifact.manifest_path,
    source.cli.manifestPath,
    `${role}: Cargo manifest must own this immutable CLI source`,
  );
  assert.equal(
    artifact.target.src_path,
    source.cli.entrypointPath,
    `${role}: Cargo entrypoint must own this immutable CLI source`,
  );
  assert.equal(
    artifact.package_id,
    source.cli.packageId,
    `${role}: Cargo package must match this committed source path/name/version`,
  );
  assert.equal(artifact.executable, expectedBinary);
  assert.equal(artifact.fresh, false);
  assert.equal(artifact.package_id, owner.packageId);
  assert.deepEqual(artifact.features, owner.features);
  assert.deepEqual(artifact.profile, profile.artifact);
  assertReceiptReport(receiptPath, receipt, object(report.sourceBuildReceipts)[`${role}.json`]);
  const observed = object(object(report.binaries)[role]);
  assert.equal(observed.path, expectedBinary);
  assert.equal(observed.sha256, image.sha256);
  assert.equal(observed.bytes, image.bytes);
}

export function retainPrPerformanceEvidence(phase: string, env = process.env) {
  assert(phase === "prepare" || phase === "finish");
  const { workspace, directory, binary } = settings(env);
  if (phase === "prepare") {
    assert(!existsSync(directory), "custody output must start empty");
    write(join(directory, "prepare.json"), { schema: 1, ...sourcesAndDriver(env, workspace) });
    return;
  }
  const failures: string[] = [];
  const images: Partial<Record<Role, RetainedFile>> = {};
  const raw: RetainedFile[] = [];
  const links: RetainedSymlink[] = [];
  // No metadata admission occurs before BOTH fixed owner target paths are attempted.
  // Incomplete/non-ELF bytes and partial raw output are diagnostic evidence, never qualified.
  for (const role of roles) {
    try {
      images[role] = retainOriginalFile(binary(role), join(directory, "elfs", `${role}-vize.elf`));
    } catch (error) {
      failures.push(`${role} image retention: ${String(error)}`);
    }
  }
  for (const name of ["source-pair.json", "build", "measurements"])
    retainTree(
      join(workspace, "performance-observation", name),
      join(directory, "raw", name),
      raw,
      links,
      join(directory, "link-metadata"),
      failures,
    );
  // Record every link before admitting metadata, and keep every unrelated link
  // as a failure. Recognized locations still require source/provider validation.
  const dependencies = links.filter((link) => {
    if (producerDependencyPackage(link.original, workspace)) return true;
    failures.push(
      `raw retention: Error: raw symlink was recorded without traversal: ${link.original}`,
    );
    return false;
  });
  const final: Row = { schema: 1, custodyVerified: false, images, raw, links, failures };
  try {
    // All available originals are retained first. Never read metadata through a rejected link.
    assert.equal(
      dependencies.length,
      links.length,
      "metadata admission refused for rejected raw links",
    );
    assert.equal(failures.length, 0, "metadata admission refused after incomplete retention");
    const before = json(join(directory, "prepare.json"));
    for (const captured of raw) {
      assert.equal(
        hash(captured.original),
        captured.sha256,
        "raw producer output changed after retention",
      );
      assert.equal(hash(captured.retained), captured.sha256, "retained raw output changed");
    }
    const after = sourcesAndDriver(env, workspace);
    Object.assign(final, after);
    assert.deepEqual(after, {
      driver: before.driver,
      sources: before.sources,
      sourcePair: before.sourcePair,
    });
    const build = join(workspace, "performance-observation/build");
    const pair = verifyPrPerformanceBuildPair(join(build, "base.json"), join(build, "head.json"));
    const report = json(join(workspace, "performance-observation/measurements/report.json"));
    assert.equal(report.schemaVersion, 2);
    assert.equal(report.identitiesUnchanged, true);
    assert.equal(report.advisory, true);
    assert.equal(report.failOnRegression, false);
    assert.deepEqual(report.source, { base: env.BASE_SHA, head: env.HEAD_SHA });
    assert.deepEqual(
      verifyObservationBindings(
        build,
        { base: env.BASE_SHA!, head: env.HEAD_SHA! },
        report.binaries as Parameters<typeof verifyObservationBindings>[2],
      ),
      { qualified: true, reason: null },
    );
    verifyProducerDependencyLinks(dependencies, workspace, report, raw);
    for (const role of roles) {
      try {
        validateRole(
          role,
          workspace,
          binary(role),
          images[role],
          after.sources[role],
          pair[role],
          report,
        );
      } catch (error) {
        failures.push(`${role} producer/receipt/report binding: ${String(error)}`);
      }
    }
  } catch (error) {
    failures.push(`final source/build/report validation: ${String(error)}`);
  }
  final.custodyVerified = failures.length === 0;
  write(join(directory, "finish.json"), final);
  assert.deepEqual(
    failures,
    [],
    "stock custody failed; retained originals and partial raw are diagnostic evidence",
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  retainPrPerformanceEvidence(process.argv[2] ?? "");
