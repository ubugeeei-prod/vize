/** Source-only controller controls. Synthetic ratios and historical replay are never new product samples. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { makeSchedule, readFrozenSchedule, validateSchedule } from "./schedule.ts";
import { METRICS, binomialUpperNumerator, compareRatios, decide, type Sample } from "./decision.ts";
import {
  RELEASE_ARGV,
  verifyBuildEnvironment,
  verifyNormalElf,
  verifyReleaseArtifact,
} from "./release-build-contract.ts";
import {
  assertCompleteClientGraph,
  decodeFrames,
  rpcNanoseconds,
  selectEndpoints,
  selectSuccessfulEndpoints,
  successfulResponse,
  timedFrames,
  type ProjectContract,
} from "./wire-contract.ts";

const root = dirname(fileURLToPath(import.meta.url));
const object = (value: unknown): Record<string, unknown> => {
  assert(value !== null && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
};
function samples(candidateNumerator = "90", denominator = "100"): Sample[] {
  return makeSchedule().map((row) => ({
    id: row.id,
    originalPassed: true,
    custodyPassed: true,
    values: Object.fromEntries(
      METRICS.map((metric) => [
        metric,
        row.side === "numerator" && row.comparison === "candidate"
          ? candidateNumerator
          : denominator,
      ]),
    ) as Record<(typeof METRICS)[number], string>,
  }));
}
function cargo(change: Record<string, unknown> = {}): Buffer {
  return Buffer.from(
    JSON.stringify({
      reason: "compiler-artifact",
      target: { name: "vize", kind: ["bin"] },
      executable: "/fresh/base/x86_64-unknown-linux-gnu/release/vize",
      fresh: false,
      features: ["default", "glyph", "maestro"],
      profile: { test: false, opt_level: "3", debug_assertions: false, overflow_checks: false },
      ...change,
    }) + "\n",
  );
}
function contract(project: "hoppscotch" | "primevue-showcase"): ProjectContract {
  const registry = object(JSON.parse(readFileSync(join(root, "project-contracts.json"), "utf8")));
  assert(Array.isArray(registry.entireOriginalProjectRows));
  const row = object(
      registry.entireOriginalProjectRows.find((value: unknown) => object(value).id === project),
    ),
    oracle = object(row.lspAuthoredOracle),
    boundary = object(oracle.componentBoundary),
    lifecycle = object(oracle.fileLifecycle);
  const dependencyEdit = object(boundary.dependencyEdit);
  const text = (value: unknown): string => {
    assert(typeof value === "string");
    return value;
  };
  return {
    project,
    workspaceUri: new URL(text(row.fixturePath), "file:///home/runner/_work/vize/vize/").href,
    importerSuffix: text(boundary.importerFile),
    dependencySuffix: text(boundary.componentFile),
    copiedSuffix: text(lifecycle.copiedFile),
    renamedSuffix: text(lifecycle.renamedFile),
    copiedImportSpecifier: text(lifecycle.copiedImportSpecifier),
    originalImportSpecifier: text(lifecycle.originalImportSpecifier),
    renamedImportSpecifier: text(lifecycle.renamedImportSpecifier),
    dependencyEditAnchor: text(dependencyEdit.anchor),
    dependencyEditReplacement: text(dependencyEdit.replacement),
    marker: text(lifecycle.markerSymbol),
    tagAnchor: text(boundary.tagAnchor),
  };
}
function historical(path: string): Buffer {
  const proof = object(JSON.parse(readFileSync(join(root, "historical-wire-proof.json"), "utf8")));
  assert(Array.isArray(proof.files));
  const row = object(proof.files.find((value: unknown) => object(value).path === path)),
    bytes = readFileSync(path);
  assert.equal(bytes.length, row.bytes);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), row.sha256);
  return bytes;
}
const oldHopps =
  "/tmp/vize-lsp-trace32-46902246316/wire/differential/lsp-sessions/28491-1-IWXtug/client.bin";
const oldPrime = "/tmp/vize-lsp-primevue-wire-46777307163/client.bin",
  oldPrimeServer = "/tmp/vize-lsp-primevue-wire-46777307163/server.bin";

test("all144prospective rows preserve12chunks×6 and two of each permutation with period-balancedABBA", () =>
  validateSchedule(makeSchedule()));
test("the first saved assignment equals the deterministic schedule literally", () => {
  const saved = object(JSON.parse(readFileSync(join(root, "assignment.json"), "utf8")));
  assert.deepEqual(saved.rows, makeSchedule());
  assert.deepEqual(readFrozenSchedule(), makeSchedule());
});
test("missing duplicate and changed-image assignments cannot satisfy the fixed shape", () => {
  assert.throws(() => validateSchedule(makeSchedule().slice(1)));
  const duplicate = makeSchedule();
  duplicate[1] = duplicate[0]!;
  assert.throws(() => validateSchedule(duplicate));
  const wrong = makeSchedule();
  wrong[0] = { ...wrong[0]!, image: wrong[0]!.image === "base" ? "head" : "base" };
  assert.throws(() => validateSchedule(wrong));
  const interleaved = makeSchedule(),
    original = interleaved.slice(0, 6);
  for (const [index, from] of [0, 2, 3, 4, 5, 1].entries())
    interleaved[index] = {
      ...original[from]!,
      globalOrdinal: index + 1,
      projectOrdinal: index + 1,
      positionInChunk: index + 1,
    };
  assert.throws(() => validateSchedule(interleaved));
});
test("exact upper rank11 tail13/4096 meets ten-endpoint one-sided family only", () => {
  assert.equal(binomialUpperNumerator(12, 11), 13n);
  assert(13n * 200n < 4096n);
  assert(130n * 20n < 4096n);
  assert(260n * 20n > 4096n, "same-rank two-directional family would overclaim");
});
test("ratio sorting preserves integer distinctions beyond IEEE safe integers", () => {
  assert.equal(
    compareRatios(
      { numerator: 100000000000000000001n, denominator: 100000000000000000000n },
      { numerator: 1n, denominator: 1n },
    ),
    1,
  );
});
test("all bounds met never grants performance or merge authority", () => {
  const result = decide(samples(), true);
  assert.equal(result.numericalState, "BOUNDS_MET_PENDING_ROOT_REVIEW");
  assert.equal(result.performanceQualified, false);
  assert.equal(result.mergeEligible, false);
  assert.equal(result.rootReviewRequired, true);
  assert.equal(result.endpoints.length, 10);
  assert.equal(result.controls.length, 20);
});
test("uncertainty and external-gate failure remainHOLD with noConfirmedRegression unknown", () => {
  assert.equal(decide(samples("101"), true).numericalState, "HOLD");
  assert.equal(decide(samples("101"), true).noConfirmedRegression, null);
  assert.equal(decide(samples(), false).noConfirmedRegression, null);
});
test("AAHH winners never offset a candidate cell above one", () => {
  const input = samples("101");
  const schedule = makeSchedule();
  for (const sample of input)
    if (schedule.find((row) => row.id === sample.id)?.comparison !== "candidate")
      for (const metric of METRICS)
        sample.values[metric] = sample.id.endsWith("numerator") ? "1" : "1000";
  assert.equal(decide(input, true).allUpperBoundsMet, false);
});
test("rank11 can allow one worse pair and makes no every-run claim", () => {
  const input = samples();
  const row = makeSchedule().find(
    (row) =>
      row.project === "hoppscotch" && row.comparison === "candidate" && row.side === "numerator",
  );
  assert(row);
  const changed = input.find((sample) => sample.id === row.id);
  assert(changed);
  for (const metric of METRICS) changed.values[metric] = "999999999999999999999";
  assert.equal(decide(input, true).allUpperBoundsMet, true);
});
test("missing duplicate failed zero negative and extra metrics refuse subset statistics", () => {
  assert.throws(() => decide(samples().slice(1), true));
  const duplicate = samples();
  duplicate[1] = duplicate[0]!;
  assert.throws(() => decide(duplicate, true));
  assert.throws(() => decide(samples().reverse(), true));
  const failed = samples();
  failed[0]!.originalPassed = false;
  assert.throws(() => decide(failed, true));
  const extra = samples();
  Object.assign(extra[0]!.values, { extraMetric: "1" });
  assert.throws(() => decide(extra, true));
  for (const value of ["0", "-1", "NaN", "1.5", "01"]) {
    const input = samples();
    input[0]!.values.criticalRpcNs = value;
    assert.throws(() => decide(input, true));
  }
});
test("normal release recipe keeps shipped target/profile with only locked admission", () => {
  assert.deepEqual(
    [...RELEASE_ARGV],
    [
      "cargo",
      "build",
      "--locked",
      "--release",
      "-p",
      "vize",
      "--target",
      "x86_64-unknown-linux-gnu",
      "--message-format=json-render-diagnostics",
    ],
  );
  assert.equal(verifyReleaseArtifact(cargo(), "/fresh/base").fresh, false);
});
test("fresh test wrong-profile observer and multiple artifacts are inadmissible", () => {
  for (const change of [
    { fresh: true },
    { features: ["default", "glyph", "maestro", "cache-custody"] },
    { profile: { test: true, opt_level: "3", debug_assertions: false, overflow_checks: false } },
    { executable: "/fresh/head/x86_64-unknown-linux-gnu/release/vize" },
  ])
    assert.throws(() => verifyReleaseArtifact(cargo(change), "/fresh/base"));
  assert.throws(() => verifyReleaseArtifact(Buffer.concat([cargo(), cargo()]), "/fresh/base"));
  assert.throws(() => verifyReleaseArtifact(Buffer.from([255]), "/fresh/base"));
});
test("actualELF class architecture and compiler override guards reject substitutions", () => {
  const elf = Buffer.alloc(64);
  elf.set([0x7f, 0x45, 0x4c, 0x46, 2, 1]);
  elf.writeUInt16LE(62, 18);
  verifyNormalElf(elf);
  elf.writeUInt16LE(183, 18);
  assert.throws(() => verifyNormalElf(elf));
  const environment = {
    CARGO_BUILD_JOBS: "2",
    RUSTUP_TOOLCHAIN: "1.100.0",
    CARGO_TARGET_DIR: "/fresh/base",
  };
  verifyBuildEnvironment(environment, "/fresh/base");
  for (const name of [
    "RUSTFLAGS",
    "RUSTC_WRAPPER",
    "CARGO_PROFILE_RELEASE_LTO",
    "VIZE_CACHE_OBSERVER_SOURCE_SHA",
    "VIZE_CACHE_OBSERVER",
    "VIZE_CACHE_CUSTODY_CAPTURE",
    "VIZE_ROUTE_PROFILE",
    "CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_RUSTFLAGS",
    "CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_LINKER",
    "CARGO_INCREMENTAL",
    "LD_PRELOAD",
  ])
    assert.throws(() =>
      verifyBuildEnvironment({ ...environment, [name]: "unexpected" }, "/fresh/base"),
    );
});
test("genuine old successful Hopps wire confirms25requests52messages and critical10/created16", () => {
  const client = decodeFrames(historical(oldHopps));
  assertCompleteClientGraph(client);
  const chosen = selectEndpoints(client, contract("hoppscotch"));
  assert.equal(chosen.critical.message.id, 10);
  assert.equal(chosen.created?.message.id, 16);
});
test("genuine old Prime failure binds repaired completion14 rather than successful initial8", () => {
  const client = decodeFrames(historical(oldPrime)),
    server = decodeFrames(historical(oldPrimeServer));
  const chosen = selectEndpoints(client, contract("primevue-showcase"));
  assert.equal(chosen.critical.message.id, 14);
  assert.equal(chosen.created, null);
  const initial = client.find((frame) => frame.message.id === 8);
  assert(initial);
  successfulResponse(initial, server);
  assert.throws(() => successfulResponse(chosen.critical, server));
  assert.throws(() => selectSuccessfulEndpoints(client, server, contract("primevue-showcase")));
});
test("wrong phase revision position and substituted early method cannot become endpoints", () => {
  for (const field of ["position", "id"]) {
    const client = decodeFrames(historical(oldHopps)),
      critical = client.find((frame) => frame.message.id === 10);
    assert(critical);
    if (field === "id") critical.message.id = 7;
    else object(critical.message.params).position = { line: 0, character: 0 };
    assert.throws(() => selectEndpoints(client, contract("hoppscotch")));
  }
  const client = decodeFrames(historical(oldHopps));
  for (const frame of client)
    if (frame.message.method === "textDocument/didChange") {
      const doc = object(object(frame.message.params).textDocument);
      if (String(doc.uri).endsWith("Directives.vue") && doc.version === 3) doc.version = 2;
    }
  assert.throws(() => selectEndpoints(client, contract("hoppscotch")));
});
test("unrelated deletion foreign path suffix and unchanged dirty source cannot substitute phases", () => {
  const prime = decodeFrames(historical(oldPrime));
  const deletion = prime.find((frame) => frame.message.method === "workspace/didDeleteFiles");
  assert(deletion);
  const files = object(deletion.message.params).files;
  assert(Array.isArray(files));
  object(files[0]).uri = "file:///unrelated.vue";
  assert.throws(() => selectEndpoints(prime, contract("primevue-showcase")));
  const foreign = decodeFrames(historical(oldHopps));
  const creation = foreign.find((frame) => frame.message.method === "workspace/didCreateFiles");
  assert(creation);
  const createdFiles = object(creation.message.params).files;
  assert(Array.isArray(createdFiles));
  object(createdFiles[0]).uri = `file:///foreign/${contract("hoppscotch").copiedSuffix}`;
  assert.throws(() => selectEndpoints(foreign, contract("hoppscotch")));
  const unchanged = decodeFrames(historical(oldHopps));
  const opened = unchanged.find(
    (frame) =>
      frame.message.method === "textDocument/didOpen" &&
      String(object(object(frame.message.params).textDocument).uri).endsWith("ExplorerSection.vue"),
  );
  assert(opened);
  const source = object(object(opened.message.params).textDocument).text;
  for (const frame of unchanged)
    if (frame.message.method === "textDocument/didChange") {
      const params = object(frame.message.params),
        document = object(params.textDocument);
      if (String(document.uri).endsWith("ExplorerSection.vue") && document.version === 3) {
        assert(Array.isArray(params.contentChanges));
        object(params.contentChanges[0]).text = source;
      }
    }
  assert.throws(() => selectEndpoints(unchanged, contract("hoppscotch")));
});
test("original four null-oracle polling blocks may add requests without changing the measured phases", () => {
  const original = decodeFrames(historical(oldHopps)).map((frame) =>
    structuredClone(frame.message),
  );
  for (const id of [23, 22, 21, 20]) {
    const index = original.findIndex((message) => message.id === id);
    assert(index >= 0);
    original.splice(index, 0, structuredClone(original[index]!));
  }
  let id = 0;
  for (const message of original) if (Object.hasOwn(message, "id")) message.id = ++id;
  const bytes = Buffer.concat(
    original.map((message) => {
      const body = Buffer.from(JSON.stringify(message));
      return Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`), body]);
    }),
  );
  const polled = decodeFrames(bytes);
  assert.deepEqual(assertCompleteClientGraph(polled), {
    requests: 29,
    notifications: 27,
    pollExtraRequests: 4,
  });
  const chosen = selectEndpoints(polled, contract("hoppscotch"));
  assert.equal(chosen.critical.message.id, 10);
  assert.equal(chosen.created?.message.id, 16);
  const repeated = polled.find((frame) => frame.message.id === 20);
  assert(repeated);
  object(repeated.message.params).extra = "not-an-original-identical-poll";
  assert.throws(() => assertCompleteClientGraph(polled));
});
test("incremental edit keys and extra selected RPC params cannot masquerade as the original full messages", () => {
  for (const key of ["range", "rangeLength"]) {
    const client = decodeFrames(historical(oldHopps));
    const changed = client.find(
      (frame) =>
        frame.message.method === "textDocument/didChange" &&
        object(object(frame.message.params).textDocument).version === 3,
    );
    assert(changed);
    const edits = object(changed.message.params).contentChanges;
    assert(Array.isArray(edits));
    object(edits[0])[key] =
      key === "range" ? { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } } : 0;
    assert.throws(() => selectEndpoints(client, contract("hoppscotch")));
  }
  const client = decodeFrames(historical(oldHopps)),
    selected = client.find((frame) => frame.message.id === 10);
  assert(selected);
  object(selected.message.params).context = { invented: true };
  assert.throws(() => selectEndpoints(client, contract("hoppscotch")));
});
test("split rawframe clocks retain completion-chunk time and reject truncation gaps badUTF8", () => {
  const body = Buffer.from(JSON.stringify({ jsonrpc: "2.0", id: 1, result: null })),
    wire = Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`), body]);
  const frames = timedFrames(wire, [
    { start: 0, end: 5, ns: "10" },
    { start: 5, end: wire.length, ns: "20" },
  ]);
  assert.equal(frames[0]?.ns, 20n);
  assert.throws(() => decodeFrames(wire.subarray(0, wire.length - 1)));
  assert.throws(() => timedFrames(wire, [{ start: 1, end: wire.length, ns: "20" }]));
  assert.throws(() =>
    decodeFrames(Buffer.concat([Buffer.from("Content-Length: 1\r\n\r\n"), Buffer.from([255])])),
  );
});
test("failed duplicate omitted-result or zero-clock RPC is never a fast timing sample", () => {
  const request = {
    message: { id: 1, method: "textDocument/definition" },
    start: 0,
    end: 1,
    ns: 10n,
  };
  const response = { message: { id: 1, result: null }, start: 0, end: 1, ns: 20n };
  assert.equal(rpcNanoseconds(request, [response]), 10n);
  assert.throws(() => rpcNanoseconds(request, [response, response]));
  assert.throws(() => rpcNanoseconds(request, [{ ...response, ns: 10n }]));
  assert.throws(() =>
    rpcNanoseconds(request, [{ ...response, message: { id: 1, error: { code: -32801 } } }]),
  );
  assert.throws(() => rpcNanoseconds(request, [{ ...response, message: { id: 1 } }]));
});
test("outer job arithmetic preserves original624000 lifecycle separately from observer scopes", () => {
  const protocol = object(JSON.parse(readFileSync(join(root, "protocol.json"), "utf8"))),
    capacity = object(protocol.capacity),
    per = object(capacity.perSessionMs);
  assert.equal(per.originalAuditPlusCleanup, 624000);
  assert.equal(per.outerExecution, 684000);
  assert.equal(per.outerHelperTotal, 686000);
  assert.equal(
    6 * (Number(per.outerHelperTotal) + Number(per.rawCaptureAdmissionReserve)),
    4176000,
  );
  assert.equal(110 * 60000 - 4176000 - 34 * 60000, 384000);
  assert.equal(protocol.finalBuildSourcePair, null);
  assert.equal(protocol.rootGO, false);
});
