import assert from "node:assert/strict";
import {
  spawnSync,
  type SpawnSyncOptionsWithStringEncoding,
  type SpawnSyncReturns,
} from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { forwardEcosystemVirtualTs } from "./ecosystem-packet-transition.ts";
import { beforeComponentDisplayNames } from "./component-display-names-transition.ts";
import { forwardEcosystemNativeSlots } from "./ecosystem-native-slot-successor.ts";

const manifestPath = "tests/_fixtures/ecosystem-current-packet-463bb/manifest.json";
const manifestSha256 = "f4d0de04a177bc28064dc555c99f65e4fda5de62c64e260b907bf1c060c712ec";
/**
 * The display-name successor of the forwarded packet: the SFC sources name
 * their instance, component, slots and Options API receiver after what the
 * user wrote, plus the reviewed generated hunks that landed alongside. Every
 * successor source restores to its forwarded predecessor exactly.
 */
const displayNamesPath = "tests/_fixtures/ecosystem-current-packet-463bb/display-names.json";
const displayNamesSha256 = "868971114aec56cdd8eb6aa893ee96863e136e421af8eb3dda930eceec1a6ea7";
type DisplayNames = {
  schema: string;
  qualificationCredit: boolean;
  files: Array<{
    file: string;
    virtualTs: string;
    edits: Array<{ before: string; after: string }>;
  }>;
};
const schema = Buffer.from("vize-canon-project-key:v1\0");
const appPrefix = "tests/_fixtures/_projects/ecosystem-products/";
const slots = [
  "src/ComposablesAndRouting.vue",
  "src/GraphAnd3D.vue",
  "src/NaiveUiOptionsApi.vue",
  "src/PrimeVueOptionsApi.vue",
  "src/UiLibraries.vue",
];
type Row = { path: string; bytes: number; sha256: string };
type Receipt = { emitHelperFiles: readonly string[]; snapshotSha256: string };
type Packet = {
  files: Array<{ file: string; virtualTs?: string; diagnostics: string[] }>;
  errorCount: number;
  warningCount: number;
  fileCount: number;
};
type Manifest = {
  schema: string;
  version: number;
  source: string;
  previous: { path: string; sha256: string; receipt: Receipt };
  current: { path: string; sha256: string; emitHelperFiles: string[] };
  inputs: Row[];
  causes: Array<{ originalPath: string; frozenPath: string; bytes: number; sha256: string }>;
  cache: { environment: string; schemaByteHex: string; literalTarget: string; files: string[] };
  unchanged: {
    diagnosticSha256: string;
    fileCount: number;
    errorCount: number;
    warningCount: number;
  };
};
type Identity = {
  path: string;
  physical: string;
  dev: number;
  ino: number;
  size: number;
  sha256?: string;
};
type Providers = { cli: string; corsa: string };
type Spawn = (
  command: string,
  args: readonly string[],
  options: SpawnSyncOptionsWithStringEncoding,
) => SpawnSyncReturns<string>;

const sha256 = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const inside = (root: string, candidate: string) =>
  candidate === root || candidate.startsWith(`${root}${path.sep}`);

/** Exact Unix OsStr bytes, including the reviewed schema's terminating NUL. */
export function ecosystemProjectKey(canonicalRootBytes: Uint8Array): string {
  return createHash("sha256").update(schema).update(canonicalRootBytes).digest("hex");
}

function identity(file: string, directory = false): Identity {
  const absolute = path.resolve(file);
  assert.equal(fs.lstatSync(absolute).isSymbolicLink(), false, "identity cannot be a symlink");
  const physical = fs.realpathSync(absolute);
  const stat = fs.statSync(physical);
  assert.equal(directory ? stat.isDirectory() : stat.isFile(), true);
  return {
    path: absolute,
    physical,
    dev: stat.dev,
    ino: stat.ino,
    // Directory size changes when the native process materializes its children.
    size: directory ? 0 : stat.size,
    ...(directory ? {} : { sha256: sha256(fs.readFileSync(physical)) }),
  };
}

function pinned(root: string, relative: string, digest: string, bytes?: number): Buffer {
  assert.ok(!path.isAbsolute(relative) && !relative.split(/[\\/]/).includes(".."));
  const value = fs.readFileSync(path.join(root, relative));
  assert.equal(sha256(value), digest, `pinned bytes: ${relative}`);
  if (bytes !== undefined) assert.equal(value.length, bytes, relative);
  return value;
}

function inputIdentities(root: string, appRoot: string, manifest: Manifest): Identity[] {
  return manifest.inputs.map((input) => {
    assert.ok(input.path.startsWith(appPrefix));
    pinned(root, input.path, input.sha256, input.bytes);
    const local = path.join(appRoot, input.path.slice(appPrefix.length));
    const observed = identity(local);
    assert.ok(inside(appRoot, observed.physical), "input must belong to the authored project");
    assert.equal(observed.sha256, input.sha256, input.path);
    assert.equal(observed.size, input.bytes, input.path);
    return observed;
  });
}

/** Build a complete expectation from pinned bytes and independent filesystem context.
 * No actual output is an input. Five complete import statements move to the
 * context cache, and the SFC virtual sources follow the reviewed generated
 * transitions of `ecosystem-packet-transition.ts`; diagnostics never change.
 */
/** The recorded successor of a forwarded SFC source; other files pass through. */
function forwardDisplayNames(record: DisplayNames, file: string, forwarded: string): string {
  const row = record.files.find((row) => row.file === file);
  if (!row) return forwarded;
  let restored = beforeComponentDisplayNames(row.virtualTs);
  for (const edit of row.edits) {
    assert.equal(restored.split(edit.after).length, 2, `${file}: one owner per hunk`);
    restored = restored.replace(edit.after, () => edit.before);
  }
  assert.equal(restored, forwarded, `${file}: only display names and recorded hunks changed`);
  return row.virtualTs;
}

export function buildCurrentEcosystemExpected<T extends Receipt>(
  repoRoot: string,
  appRoot: string,
  cacheRoot: string,
  previousReceipt: T,
) {
  assert.notEqual(process.platform, "win32", "this packet pins the Unix path-byte schema");
  const manifestBytes = pinned(repoRoot, manifestPath, manifestSha256);
  const manifest = JSON.parse(manifestBytes.toString("utf8")) as Manifest;
  assert.equal(manifest.schema, "vize.ecosystem-independent-cache-postimage");
  assert.equal(manifest.version, 1);
  assert.equal(manifest.source, "463bb1ce6fa9ba3354a14314bfbb88d2404db05c");
  assert.deepEqual(
    previousReceipt,
    manifest.previous.receipt,
    "the historical receipt is immutable",
  );
  assert.equal(manifest.cache.environment, "VIZE_CANON_CACHE_ROOT");
  assert.equal(schema.toString("hex"), manifest.cache.schemaByteHex);
  assert.deepEqual(manifest.cache.files, slots);
  assert.equal(manifest.inputs.length, 12);
  const authored = identity(appRoot, true);
  const cache = identity(cacheRoot, true);
  assert.equal(cache.path, cache.physical, "the child receives an existing canonical cache root");
  assert.equal(inside(authored.physical, cache.physical), false, "cache must be external");
  assert.deepEqual(fs.readdirSync(cache.physical), [], "context cache must be fresh and empty");
  const inputs = inputIdentities(repoRoot, authored.physical, manifest);
  for (const cause of manifest.causes) {
    pinned(repoRoot, cause.frozenPath, cause.sha256, cause.bytes);
  }
  const before = JSON.parse(
    pinned(repoRoot, manifest.previous.path, manifest.previous.sha256).toString("utf8"),
  ) as Packet;
  const templateText = pinned(repoRoot, manifest.current.path, manifest.current.sha256).toString(
    "utf8",
  );
  const template = JSON.parse(templateText) as Packet;
  assert.equal(JSON.stringify(template, null, 2) + "\n", templateText);
  const diagnostics = (packet: Packet) =>
    packet.files.map(({ file, diagnostics }) => ({ file, diagnostics }));
  assert.deepEqual(diagnostics(template), diagnostics(before));
  assert.equal(sha256(JSON.stringify(diagnostics(template))), manifest.unchanged.diagnosticSha256);
  assert.deepEqual(
    [template.fileCount, template.errorCount, template.warningCount, template.files.length],
    [
      manifest.unchanged.fileCount,
      manifest.unchanged.errorCount,
      manifest.unchanged.warningCount,
      9,
    ],
  );
  assert.equal(new Set(template.files.map(({ file }) => file)).size, 9);
  const key = ecosystemProjectKey(fs.realpathSync(authored.physical, { encoding: "buffer" }));
  const virtualRoot = path.join(cache.physical, "canon", "projects", key);
  const target = path.join(virtualRoot, "src", "vue-global-components");
  assert.equal(
    /["\\\r\n]/.test(target),
    false,
    "this native import profile has an ordinary Unix path",
  );
  const oldStatement = `import type {} from "${manifest.cache.literalTarget}";`;
  const newStatement = `import type {} from "${target}";`;
  const displayNames = JSON.parse(
    pinned(repoRoot, displayNamesPath, displayNamesSha256).toString("utf8"),
  ) as DisplayNames;
  assert.equal(displayNames.schema, "vize.ecosystem-display-name-successor");
  assert.equal(displayNames.qualificationCredit, false);
  const expected = structuredClone(template);
  for (const file of expected.files) {
    const count = (file.virtualTs ?? "").split(manifest.cache.literalTarget).length - 1;
    assert.equal(count, slots.includes(file.file) ? 1 : 0, `closed cache slot: ${file.file}`);
    const { virtualTs: _code, ...rest } = file;
    assert.equal(JSON.stringify(rest).includes(manifest.cache.literalTarget), false);
    if (file.virtualTs !== undefined) {
      file.virtualTs = forwardEcosystemNativeSlots(
        file.file,
        forwardDisplayNames(
          displayNames,
          file.file,
          forwardEcosystemVirtualTs(file.file, file.virtualTs),
        ),
      );
    }
    if (slots.includes(file.file)) {
      assert.equal(file.virtualTs!.split(oldStatement).length - 1, 1, file.file);
      file.virtualTs = file.virtualTs!.replace(oldStatement, newStatement);
    }
  }
  const expectedText = JSON.stringify(expected, null, 2) + "\n";
  assert.equal(expectedText.includes(manifest.cache.literalTarget), false);
  const expectedSha = sha256(expectedText);
  const currentReceipt = {
    ...previousReceipt,
    emitHelperFiles: [...manifest.current.emitHelperFiles],
    snapshotSha256: expectedSha,
  } as Omit<T, "emitHelperFiles" | "snapshotSha256"> & Receipt;
  return {
    manifest,
    authored,
    cache,
    inputs,
    key,
    virtualRoot,
    target,
    expectedText,
    expectedSha,
    currentReceipt,
  };
}

export function withCurrentEcosystemPacket<T extends Receipt, R>(
  repoRoot: string,
  appRoot: string,
  previousReceipt: T,
  callback: (context: {
    expectedText: string;
    expectedSha: string;
    currentReceipt: Omit<T, "emitHelperFiles" | "snapshotSha256"> & Receipt;
    spawnSync: Spawn;
    assertSnapshot(actualText: string): void;
  }) => R,
  providers: Providers,
): R {
  const cacheRoot = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "vize-ecosystem-packet-")),
  );
  const context = buildCurrentEcosystemExpected(repoRoot, appRoot, cacheRoot, previousReceipt);
  const cli = identity(providers.cli),
    corsa = identity(providers.corsa);
  const captureBase = path.join(repoRoot, "target/differential/ecosystem-current-packet");
  fs.mkdirSync(captureBase, { recursive: true });
  const capture = fs.mkdtempSync(path.join(captureBase, "context-"));
  const report: Record<string, unknown> = {
    schema: "vize.ecosystem-independent-cache-context",
    version: 1,
    credit: { nativeExecTimeProvider: false, cacheCustodyFeature: false, publicAcceptance: false },
    manifestSha256,
    templateSha256: context.manifest.current.sha256,
    expectedSha256: context.expectedSha,
    expectedText: context.expectedText,
    project: context.authored,
    cache: context.cache,
    key: context.key,
    virtualRoot: context.virtualRoot,
    target: context.target,
    inputs: context.inputs,
    providers: { cli, corsa },
    node: process.version,
    buildReceipt: fs.existsSync(`${cli.path}.differential-build.json`)
      ? JSON.parse(fs.readFileSync(`${cli.path}.differential-build.json`, "utf8"))
      : null,
    process: null,
    assertion: "NOT_EXECUTED",
  };
  const write = () =>
    fs.writeFileSync(path.join(capture, "receipt.json"), JSON.stringify(report, null, 2) + "\n");
  let active = true,
    invocations = 0,
    assertions = 0,
    processValidated = false;
  let mirrorIdentity: Identity | undefined;
  const verify = () => {
    assert.ok(active, "a closed context cannot be reused");
    assert.deepEqual(identity(appRoot, true), context.authored, "project root identity changed");
    assert.deepEqual(identity(cacheRoot, true), context.cache, "cache identity changed");
    assert.deepEqual(identity(providers.cli), cli, "CLI provider changed");
    assert.deepEqual(identity(providers.corsa), corsa, "native provider changed");
    pinned(repoRoot, manifestPath, manifestSha256);
    for (const cause of context.manifest.causes) {
      pinned(repoRoot, cause.frozenPath, cause.sha256, cause.bytes);
    }
    assert.deepEqual(
      inputIdentities(repoRoot, context.authored.physical, context.manifest),
      context.inputs,
    );
    if (mirrorIdentity)
      assert.deepEqual(identity(mirrorIdentity.path), mirrorIdentity, "mirror identity changed");
  };
  const wrapped: Spawn = (command, args, options) => {
    verify();
    assert.equal(invocations++, 0, "one process per fresh context");
    assert.equal(command, cli.path, "unexpected CLI provider");
    assert.deepEqual(args, [
      "check",
      "src/**/*.vue",
      "--format",
      "json",
      "--quiet",
      "--show-virtual-ts",
      "--corsa-path",
      corsa.path,
    ]);
    assert.equal(
      path.resolve(String(options.cwd)),
      context.authored.path,
      "unexpected child project",
    );
    assert.equal(options.encoding, "utf8");
    const environment = { ...(options.env ?? process.env), VIZE_CANON_CACHE_ROOT: cacheRoot };
    const originalEnvironment = options.env && { ...options.env };
    report.request = {
      command,
      args,
      cwd: options.cwd,
      cacheEnvironment: cacheRoot,
      environmentKeys: Object.keys(environment).sort(),
    };
    write();
    const output = spawnSync(command, args, { ...options, env: environment });
    const stdout = output.stdout ?? "",
      stderr = output.stderr ?? "";
    fs.writeFileSync(path.join(capture, "stdout.bin"), stdout);
    fs.writeFileSync(path.join(capture, "stderr.bin"), stderr);
    report.process = {
      status: output.status,
      signal: output.signal,
      error: output.error?.message ?? null,
      stdout,
      stderr,
      stdoutSha256: sha256(stdout),
      stderrSha256: sha256(stderr),
    };
    try {
      report.wholeParsedPacket = JSON.parse(String(stdout));
    } catch (error) {
      report.parseError = String(error);
    }
    write(); // Always retain the producing packet before any comparison or identity assertion.
    const environmentDigest = (env: NodeJS.ProcessEnv | undefined) =>
      sha256(
        JSON.stringify(
          Object.entries(env ?? {}).sort(([left], [right]) =>
            left < right ? -1 : left > right ? 1 : 0,
          ),
        ),
      );
    assert.equal(
      environmentDigest(options.env),
      environmentDigest(originalEnvironment),
      "original child options were mutated",
    );
    verify();
    assert.equal(output.error, undefined);
    assert.equal(output.signal, null);
    assert.ok(output.status === 0 || output.status === 1, "normal diagnostic exit required");
    const parsed = report.wholeParsedPacket as {
      programs?: Array<{ root: string; tsconfig?: string }>;
    };
    assert.ok(
      Array.isArray(parsed?.programs) && parsed.programs.length > 0,
      "complete program context required",
    );
    for (const program of parsed.programs) {
      assert.equal(
        fs.realpathSync(path.resolve(context.authored.path, program.root)),
        context.authored.physical,
        "wrong native program root",
      );
      if (program.tsconfig)
        assert.equal(
          fs.realpathSync(path.resolve(context.authored.path, program.tsconfig)),
          path.join(context.authored.physical, "tsconfig.json"),
        );
    }
    const mirror = path.join(context.virtualRoot, "src/vue-global-components.d.ts");
    mirrorIdentity = identity(mirror);
    report.mirror = mirrorIdentity;
    report.completeMirrorBytesBase64 = fs.readFileSync(mirror).toString("base64");
    assert.equal(mirrorIdentity.physical, mirror, "mirror escaped its exact expected namespace");
    const declaration = context.inputs.find(
      (input) => input.path === path.join(context.authored.path, "src/vue-global-components.d.ts"),
    );
    assert.ok(declaration);
    assert.equal(
      mirrorIdentity.sha256,
      declaration.sha256,
      "the mirrored SDK declaration must retain every input byte",
    );
    processValidated = true;
    write();
    return output;
  };
  write();
  try {
    const result = callback({
      expectedText: context.expectedText,
      expectedSha: context.expectedSha,
      currentReceipt: context.currentReceipt,
      spawnSync: wrapped,
      assertSnapshot(actualText) {
        verify();
        assert.ok(processValidated, "producing process must complete its guards");
        report.actualText = actualText;
        report.actualSha256 = sha256(actualText);
        write();
        assert.equal(invocations, 1);
        assert.equal(assertions++, 0, "one whole comparison per context");
        assert.equal(actualText, context.expectedText, "complete ecosystem packet changed");
        report.assertion = "WHOLE_PACKET_PASSED";
        write();
      },
    });
    assert.equal(result instanceof Promise, false, "the process context is synchronous");
    assert.equal(assertions, 1, "whole packet comparison must execute");
    assert.equal(
      report.assertion,
      "WHOLE_PACKET_PASSED",
      "a swallowed comparison failure is not a pass",
    );
    verify();
    return result;
  } catch (error) {
    report.failure = String(error);
    throw error;
  } finally {
    active = false;
    report.closed = true;
    write();
  }
}
