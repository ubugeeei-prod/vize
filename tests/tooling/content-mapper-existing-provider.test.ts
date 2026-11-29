import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  extractProviderZip,
  hash,
  validateAuthority,
  validateProducer,
} from "../../tools/benchmarks/scripts/content-mapper-provider-custody.ts";
import {
  nativeChunks,
  refusalSource,
  requireNativeInverse,
} from "../../tools/benchmarks/scripts/content-mapper-native-packet.ts";
import { rawFrames } from "../../tools/benchmarks/scripts/content-mapper-packet-proxy.ts";
import {
  cleanEnvironment,
  installedCheckerHosts,
  checkerCountArguments,
  type Consumer,
} from "../../tools/benchmarks/scripts/content-mapper-provider-runtime.ts";

import {
  CHECKER_COUNT_PLAN,
  requireCheckerCountConsumers,
  validateCheckerCountPlan,
} from "../../tools/benchmarks/scripts/content-mapper-checker-count.ts";

const ts = (await import(process.env.VIZE_OBSERVER_TS6 ?? "typescript")).default;
assert.equal(ts.version, "6.0.3");

test("checker custody selects GNU tsrs and refuses legacy or musl-only layouts", (t) => {
  const root = mkdtempSync(join(tmpdir(), "mapper-provider-checker-layout-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const elf = Buffer.from("7f454c4602010100", "hex");
  const put = (name: string, bytes = elf) => {
    const directory = join(root, "node_modules", name);
    mkdirSync(directory, { recursive: true });
    const file = join(directory, name.startsWith("@tsrs/") ? "tsrs" : "tsc");
    writeFileSync(file, bytes);
    return file;
  };
  const official = put("@typescript/typescript-linux-x64/lib");
  put("@tsrs/linux-x64");
  put("@tsrs/linux-x64-musl");
  assert.throws(() => installedCheckerHosts(root), /ENOENT/u);
  const fast = put("@tsrs/linux-x64-gnu");
  const hosts = installedCheckerHosts(root);
  assert.equal(hosts["tsrs-fast"].executable, realpathSync(fast));
  assert.equal(hosts["ts7-default"].executable, realpathSync(official));
  assert.equal(hosts["tsrs-fast"].sha256, hash(elf));
  assert.equal(hosts["tsrs-fast"].bytes, elf.length);
  put("@tsrs/linux-x64-gnu", Buffer.from("MZnot-an-ELF"));
  assert.throws(() => installedCheckerHosts(root), /actual checker ELF required/u);
});

function authority(): any {
  const revision = "a".repeat(40),
    sha256 = "b".repeat(64);
  return {
    schema: "vize.existing-mapper-provider.v1",
    ready: true,
    repository: "ubugeeei-prod/vize",
    sourceHead: revision,
    source: revision,
    tree: revision,
    releaseSource: revision,
    runId: 1,
    attempt: 1,
    artifact: { id: 1, name: `source-child-props-${revision}-1-1`, digest: `sha256:${sha256}` },
    members: Object.fromEntries(
      ["source", "producer", "archive-platform", "archive-native", "archive-cli"].map((key) => [
        key,
        { path: `${key}.json`, sha256 },
      ]),
    ),
    packs: Object.fromEntries(
      ["platform", "native", "cli"].map((key) => [
        key,
        { filename: `${key}.tgz`, sha256, integrity: "sha512-YQ==" },
      ]),
    ),
    image: { filename: "vize-vitrine.linux-x64-gnu.node", bytes: 1, sha256, token: "c".repeat(32) },
    emitterSources: Object.fromEntries(
      ["isolation.rs", "../native_prop_names.rs"].map((file) => [
        `crates/vize_canon/src/virtual_ts/scope/native_prop_names/${file}`.replace(
          "native_prop_names/../",
          "",
        ),
        sha256,
      ]),
    ),
    buildProfile: "ci-opt, distinct from published release",
  };
}

test("a dispatch requires complete frozen artifact, source and image authority", () => {
  const original = authority();
  validateAuthority(original);
  for (const mutate of [
    (value: any) => {
      value.ready = false;
    },
    (value: any) => {
      value.artifact.name = "source-child-props-wrong-source";
    },
    (value: any) => {
      delete value.members["archive-cli"];
    },
    (value: any) => {
      value.members.producer.path = "../producer.json";
    },
    (value: any) => {
      value.image.token = "source-is-not-a-build-token";
    },
    (value: any) => {
      value.packs.platform.filename = "../platform.tgz";
    },
  ]) {
    const value = structuredClone(original);
    mutate(value);
    assert.throws(() => validateAuthority(value));
  }
  const source = { source: original.source, tree: original.tree, workingDiff: hash("") };
  const producer = {
    schema: "vize.native-image-build-token.v1",
    source: original.source,
    runId: "1",
    runAttempt: "1",
    platform: "linux",
    arch: "x64",
    node: "v24.14.0",
    identity: { kind: "native", token: original.image.token },
    binary: { filename: original.image.filename, bytes: 1, sha256: original.image.sha256 },
  };
  validateProducer(original, source, producer);
  assert.throws(() =>
    validateProducer(original, { ...source, workingDiff: hash("changed") }, producer),
  );
  assert.throws(() => validateProducer(original, source, { ...producer, source: "d".repeat(40) }));
  assert.throws(() =>
    validateProducer(original, source, {
      ...producer,
      identity: { kind: "native", token: "e".repeat(32) },
    }),
  );
  assert.throws(() =>
    validateProducer(original, source, {
      ...producer,
      binary: { ...producer.binary, sha256: "f".repeat(64) },
    }),
  );
});

test("real ZIP extraction refuses traversal, duplicate and symlink members before writing a selected receipt", (t) => {
  const root = mkdtempSync(join(tmpdir(), "mapper-provider-zip-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const kind of ["valid", "traversal", "duplicate", "symlink"]) {
    const archive = join(root, `${kind}.zip`),
      output = join(root, kind);
    execFileSync(
      "python3",
      [
        "-c",
        `
import sys, zipfile
with zipfile.ZipFile(sys.argv[1], 'w') as z:
    z.writestr('receipt.json', '{}')
    if sys.argv[2] == 'traversal': z.writestr('../escape', 'bad')
    if sys.argv[2] == 'duplicate': z.writestr('receipt.json', 'bad')
    if sys.argv[2] == 'symlink':
        info = zipfile.ZipInfo('link'); info.external_attr = 0o120777 << 16
        z.writestr(info, '../escape')
`,
        archive,
        kind,
      ],
      { stdio: "pipe" },
    );
    if (kind === "valid") {
      extractProviderZip(archive, output, { "receipt.json": "selected.json" });
      assert.equal(readFileSync(join(output, "selected.json"), "utf8"), "{}");
    } else {
      assert.throws(() => extractProviderZip(archive, output, { "receipt.json": "selected.json" }));
      assert.equal(existsSync(join(output, "selected.json")), false);
    }
  }
  assert.equal(existsSync(join(root, "escape")), false);
});

// A synthetic packet exercises the inverse algorithm only. It is never a native-product receipt.
export function syntheticPacket(): { original: string; admitted: any; refused: any } {
  const original = "<template><div /></template>\n<script setup>const later = 1;</script>";
  const prefix = ";(function __template() {\n",
    suffix = "})();\n";
  const lines = Array.from(
    { length: 5002 },
    (_, index) =>
      `const __vize_native_key_${index}: Partial<$NativeElement<\"div\">> = { \"class\": undefined as never };\nvoid __vize_native_key_${index};\n`,
  );
  const flat = prefix + lines.join("") + suffix;
  const split =
    prefix +
    Array.from(
      { length: 20 },
      (_, index) => `void (() => {\n${lines.slice(index * 256, (index + 1) * 256).join("")}});\n`,
    ).join("") +
    suffix;
  const insertion = refusalSource(original),
    sourceStart = original.indexOf("later");
  const packet = (text: string, offset: number) => ({
    text,
    extension: ".tsx",
    diagnostics: [{ start: sourceStart + offset, length: 5, code: 1, messageText: "fixed" }],
    mappings: [...text.matchAll(/"class"/gu)].map((match) => [
      match.index,
      7,
      sourceStart + offset,
      5,
      0,
      127,
    ]),
    diagnosticDirectives: {
      unusedExpectDirectiveDiagnostics: [],
      directives: [[sourceStart + offset, 5, 0, text.length, 0, 0]],
    },
  });
  return { original, admitted: packet(split, 0), refused: packet(flat, insertion.bytes) };
}

test("native admission requires actual pure 5002/20 shape and composes generated/source inverses", () => {
  const { original, admitted, refused } = syntheticPacket();
  assert.deepEqual(nativeChunks(ts, admitted.text, 20).length, 40);
  assert.deepEqual(requireNativeInverse(ts, original, admitted, refused), {
    sourceInsertion: refusalSource(original),
    chunks: 20,
    nativePairs: 5002,
    generatedEdits: nativeChunks(ts, admitted.text, 20),
    wholePacketInverseExact: true,
  });
  assert.throws(() => nativeChunks(ts, refused.text, 20), /unsplit fallback/u);
  assert.throws(() =>
    nativeChunks(ts, admitted.text.replace("undefined as never", "1 as never"), 20),
  );
  assert.throws(() => nativeChunks(ts, `${admitted.text}\nvoid __vize_native_key_0;\n`, 20));
  const lost = structuredClone(admitted);
  lost.mappings.pop();
  assert.throws(() => requireNativeInverse(ts, original, lost, refused), /complete native/u);
  const changed = structuredClone(refused);
  changed.diagnostics[0].messageText = "different";
  assert.throws(() => requireNativeInverse(ts, original, admitted, changed), /complete native/u);
  assert.throws(() => refusalSource("<template>🧪</template>"), /ASCII/u);
});

test("the untimed observer preserves split UTF-8 frames and persists before exposing a final reply", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "mapper-packet-lifecycle-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const request = {
    id: "giant",
    method: "transform",
    params: { content: "<template>🧪</template>" },
  };
  const reply = {
    id: "giant",
    jsonrpc: "2.0",
    result: { text: "const giant = 1;\n", extension: ".tsx", mappings: [] },
  };
  const frame = (value: unknown) => {
    const body = Buffer.from(JSON.stringify(value));
    return Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`), body]);
  };
  const observed: Buffer[] = [];
  const push = rawFrames((bytes) => observed.push(bytes));
  const input = frame(request);
  for (const byte of input) push(Buffer.from([byte]));
  assert.deepEqual(observed, [input]);
  const proxyFile = new URL(
    "../../tools/benchmarks/scripts/content-mapper-packet-proxy.ts",
    import.meta.url,
  );
  const child = `process.stdin.resume();process.stdin.on('end',()=>process.stdout.write(Buffer.from(${JSON.stringify(frame(reply).toString("base64"))},'base64')))`;
  const directory = join(root, "packet");
  const proxy = spawn(
    process.execPath,
    [proxyFile.pathname, directory, process.execPath, "-e", child],
    { env: cleanEnvironment(), stdio: ["pipe", "pipe", "pipe"] },
  );
  const closed = once(proxy, "close"),
    delivered = once(proxy.stdout, "data");
  let stderr = "";
  proxy.stderr.on("data", (bytes) => {
    stderr += bytes;
  });
  proxy.stdin.end(input);
  const [bytes] = await delivered;
  assert.deepEqual(bytes, frame(reply));
  // Emulate tsrs tearing the observer down immediately after its final response.
  proxy.kill("SIGKILL");
  await closed;
  assert.equal(stderr, "");
  assert.deepEqual(JSON.parse(readFileSync(join(directory, "result.json"), "utf8")), reply.result);
  assert.deepEqual(readFileSync(join(directory, "requests.bin")), input);
  assert.deepEqual(readFileSync(join(directory, "replies.bin")), frame(reply));
  assert.equal(JSON.parse(readFileSync(join(directory, "packet.json"), "utf8")).transforms, 1);
});

test("measured child environments remove provider, host-width and credential overrides", (t) => {
  const keys = [
    "NAPI_RS_NATIVE_LIBRARY_PATH",
    "VIZE_CONTENT_MAPPER_MODE",
    "RAYON_NUM_THREADS",
    "GOMAXPROCS",
    "NODE_OPTIONS",
    "NODE_COMPILE_CACHE",
    "GITHUB_TOKEN",
  ];
  const original = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  t.after(() => {
    for (const key of keys) {
      if (original[key] === undefined) delete process.env[key];
      else process.env[key] = original[key];
    }
  });
  for (const key of keys) process.env[key] = "must-not-reach-child";
  const env = cleanEnvironment();
  for (const key of keys) assert.equal(env[key], undefined);
  assert.equal(env.NODE_DISABLE_COMPILE_CACHE, "1");
  assert.equal(env.VIZE_CONFIG_CACHE, "0");
});

test("actual invalid and unknown-option reruns remove both successful summary formats and preserve raw evidence", (t) => {
  const output = mkdtempSync(join(tmpdir(), "mapper-observer-stale-"));
  t.after(() => rmSync(output, { recursive: true, force: true }));
  writeFileSync(join(output, "raw-observations.json"), "retained original evidence");
  const driver = new URL(
    "../../tools/benchmarks/scripts/content-mapper-existing-provider.ts",
    import.meta.url,
  );
  for (const extra of [[], ["--unsupported"], ["--cohort", "ts7-checkers8"]]) {
    writeFileSync(join(output, "summary.json"), '{"oldSuccessfulTiming":true}');
    writeFileSync(join(output, "summary.md"), "# Old successful timing table\n");
    const result = spawnSync(
      process.execPath,
      [driver.pathname, "--authority", "not-used.json", "--out", output, ...extra],
      { encoding: "utf8", env: cleanEnvironment() },
    );
    assert.notEqual(result.status, 0);
    assert.equal(existsSync(join(output, "summary.json")), false);
    assert.equal(existsSync(join(output, "summary.md")), false);
    assert.equal(
      readFileSync(join(output, "raw-observations.json"), "utf8"),
      "retained original evidence",
    );
    assert.equal(
      JSON.parse(readFileSync(join(output, "failure.json"), "utf8")).timingSummaryWithheld,
      true,
    );
  }
});

test("checker-count cohort refuses unreviewed plans, changed inputs and extra options", () => {
  const plan = { ...CHECKER_COUNT_PLAN, ready: true };
  validateCheckerCountPlan(plan, CHECKER_COUNT_PLAN.providerAuthoritySha256);
  assert.throws(() =>
    validateCheckerCountPlan(CHECKER_COUNT_PLAN, CHECKER_COUNT_PLAN.providerAuthoritySha256),
  );
  for (const mutate of [
    (value: any) => {
      value.extra = true;
    },
    (value: any) => {
      value.consumerCheckers.A = 16;
    },
    (value: any) => {
      value.consumerCheckers.B = 8;
    },
    (value: any) => {
      value.source = "a".repeat(40);
    },
    (value: any) => {
      value.artifactId += 1;
    },
    (value: any) => {
      value.officialCheckerSha256 = "a".repeat(64);
    },
    (value: any) => {
      value.totalSamples = 20;
    },
  ]) {
    const changed = structuredClone(plan);
    mutate(changed);
    assert.throws(() =>
      validateCheckerCountPlan(changed, CHECKER_COUNT_PLAN.providerAuthoritySha256),
    );
  }
  assert.throws(() => validateCheckerCountPlan(plan, "a".repeat(64)));
});

test("checker-count cohort requires source images, shared SDK and exact official checker for all variants", () => {
  const consumers = (["A", "B", "C"] as const).map((id, i) => ({
    id,
    root: `/receivers/${id}`,
    image: {
      path: `/receivers/${id}/image.node`,
      sha256: CHECKER_COUNT_PLAN.imageSha256,
      bytes: CHECKER_COUNT_PLAN.imageBytes,
      dev: 1,
      ino: i + 1,
    },
    expectedToken: CHECKER_COUNT_PLAN.token,
    packages: { vize: { version: "0.474.0", manifestSha256: "b".repeat(64) } },
    hosts: {
      "ts7-default": {
        executable: `/receivers/${id}/tsc`,
        sha256: CHECKER_COUNT_PLAN.officialCheckerSha256,
        bytes: CHECKER_COUNT_PLAN.officialCheckerBytes,
      },
    },
    immutable: {
      [`/receivers/${id}/node_modules/vize/virtual-ts-globals.d.ts`]:
        CHECKER_COUNT_PLAN.sharedGlobalsSha256,
    },
  })) as Consumer[];
  requireCheckerCountConsumers(consumers);
  for (const mutate of [
    (items: Consumer[]) => {
      items[0]!.image.sha256 = "a".repeat(64);
    },
    (items: Consumer[]) => {
      items[2]!.image.bytes += 1;
    },
    (items: Consumer[]) => {
      items[1]!.expectedToken = "a".repeat(32);
    },
    (items: Consumer[]) => {
      items[2]!.hosts["ts7-default"].sha256 = "a".repeat(64);
    },
    (items: Consumer[]) => {
      items[1]!.immutable["/receivers/B/node_modules/vize/virtual-ts-globals.d.ts"] = "a".repeat(
        64,
      );
    },
    (items: Consumer[]) => {
      items[2]!.packages.vize!.version = "0.815.0";
    },
    (items: Consumer[]) => {
      items[2]!.image.ino = items[0]!.image.ino;
    },
  ]) {
    const changed = structuredClone(consumers);
    mutate(changed);
    assert.throws(() => requireCheckerCountConsumers(changed));
  }
});

test("only the official TS7 count16 override is admitted; ordinary and fast commands stay exact", () => {
  assert.deepEqual(checkerCountArguments("ts7-default"), []);
  assert.deepEqual(checkerCountArguments("tsrs-fast"), []);
  assert.deepEqual(checkerCountArguments("ts7-default", 16), ["--checkers", "16"]);
  assert.throws(() => checkerCountArguments("tsrs-fast", 16));
  for (const count of [0, 4, 8, 32, "16", null])
    assert.throws(() => checkerCountArguments("ts7-default", count as 16));
});
