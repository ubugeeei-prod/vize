import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { loadCases, sha256, type Scenario } from "./lsp-cases.ts";
import { array, object, Session, type Json, type ObjectValue } from "./lsp-session.ts";
import {
  loadRevisions,
  revisionExpected,
  revisionPacketSha256,
  type Revision,
} from "./lsp-revisions.ts";
import { inferenceProtocol, planFor, summarizeEndpoint, type Phase } from "./balanced.ts";

interface Sample {
  scenario: string;
  triplet: number;
  phase: Phase;
  calls: number;
  totalNs: number;
  nsPerAction: number;
  diagnosticsSha256: string;
  diagnosticCounts: Array<{ version: number; full: number; targets: number }>;
}
const [baseArg, headArg, repoArg, outArg] = process.argv.slice(2);
assert.ok(
  baseArg && headArg && repoArg && outArg,
  "base-binary head-binary exact-driver-root output-root",
);
const base = realpathSync(baseArg),
  head = realpathSync(headArg),
  repo = resolve(repoArg),
  out = resolve(outArg);
assert.ok(!existsSync(out));
mkdirSync(out, { recursive: true });
const corpus = loadCases(repo);
const revisionsByScenario = loadRevisions(repo);
const plan = planFor(4);
writeFileSync(
  join(out, "case-provenance.json"),
  JSON.stringify(
    {
      pins: corpus.pins,
      revisionPacketSha256,
      plan,
      inferenceProtocol,
      timing:
        "128 serial warmed codeAction RPCs after16 warmups on original open7 content; excludes process startup/open/change/close/reopen. Normal user caches are not isolated. Complete published diagnostics are exact paired baseline parity; target diagnostic/action envelopes are independently pinned.",
      configuration: corpus.config,
      runtimeEnvironment: Object.fromEntries(
        ["RAYON_NUM_THREADS", "TOKIO_WORKER_THREADS", "GOMAXPROCS"].map((key) => [
          key,
          process.env[key] ?? null,
        ]),
      ),
      cases: corpus.scenarios.map((s) => ({ ...s, sourceSha256: sha256(s.source) })),
    },
    null,
    2,
  ) + "\n",
);
const binaryHashes = new Map<string, string>();
for (const [side, binary] of [
  ["base", base],
  ["head", head],
]) {
  const version = spawnSync(binary, ["--version"], { encoding: "utf8", timeout: 10_000 });
  assert.equal(version.status, 0, version.stderr);
  const hash = sha256(readFileSync(binary));
  binaryHashes.set(binary, hash);
  writeFileSync(
    join(out, `${side}-binary.json`),
    JSON.stringify(
      { binary, sha256: hash, bytes: statSync(binary).size, version: version.stdout },
      null,
      2,
    ) + "\n",
  );
}
function normalized(value: Json, rootUri: string): Json {
  if (typeof value === "string") return value.replaceAll(rootUri, "${workspace}");
  if (Array.isArray(value)) return value.map((item) => normalized(item, rootUri));
  if (value !== null && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key.replaceAll(rootUri, "${workspace}"),
        normalized(item, rootUri),
      ]),
    );
  return value;
}
function rule(scenario: Scenario): string {
  return scenario.kind === "script"
    ? "script/define-macros-order"
    : scenario.kind === "template"
      ? "a11y/alt-text"
      : "vue/no-multi-spaces";
}
async function diagnostic(
  session: Session,
  uri: string,
  version: number,
  scenario: Scenario,
): Promise<ObjectValue> {
  return object(
    await session.waitFor("textDocument/publishDiagnostics", (value) => {
      const message = object(value);
      return (
        message.uri === uri &&
        message.version === version &&
        array(message.diagnostics).some(
          (d) => object(d).source === "vize/lint" && object(d).code === rule(scenario),
        )
      );
    }),
  );
}
async function sample(
  scenario: Scenario,
  triplet: number,
  phase: Phase,
  binary: string,
): Promise<Sample> {
  const prefix = join(out, `${scenario.id}-${triplet.toString().padStart(2, "0")}-${phase}`);
  const workspace = `${prefix}-workspace`;
  mkdirSync(workspace);
  writeFileSync(join(workspace, "vite.config.mjs"), corpus.config);
  const entry = join(workspace, scenario.filename);
  writeFileSync(entry, scenario.source);
  const rootUri = pathToFileURL(workspace).href;
  const uri = pathToFileURL(entry).href;
  const side = phase === "b" ? "head" : "base";
  const session = new Session(binary, workspace, rootUri);
  const revisions = revisionsByScenario.get(scenario.id);
  assert.ok(revisions);
  const [opened, changed, reopened] = revisions;
  assert.equal(opened.source, scenario.source);
  const requestParamsFor = (revision: Revision): ObjectValue[] =>
    revision.requests.map((request) => ({
      ...structuredClone(request.params),
      textDocument: { uri },
    }));
  const verify = (value: Json, requestIndex: number, revision: Revision) =>
    assert.deepEqual(value, revisionExpected(revision.requests[requestIndex], side, rootUri));
  const checkDiagnostics = (actual: ObjectValue, revision: Revision): void => {
    assert.ok(
      array(actual.diagnostics).every((value) => object(value).severity !== 1),
      "unexpected error in the warning-only workload",
    );
    for (const wanted of revision.targetDiagnostics)
      assert.ok(
        array(actual.diagnostics).some((value) => isDeepStrictEqual(value, wanted)),
        JSON.stringify({ actual, wanted }),
      );
    const codes = new Set(revision.targetDiagnostics.map((value) => object(value).code));
    assert.equal(
      array(actual.diagnostics).filter((value) => codes.has(object(value).code)).length,
      revision.targetDiagnostics.length,
      "exact target diagnostic count",
    );
  };
  let stopped = false;
  try {
    const initialized = object(
      await session.request("initialize", {
        processId: process.pid,
        rootUri,
        workspaceFolders: [{ uri: rootUri, name: "fixture" }],
        capabilities: {
          workspace: { workspaceEdit: { documentChanges: scenario.documentChanges } },
        },
        initializationOptions: { editor: true, lint: true, codeActions: true, typecheck: false },
      }),
    );
    assert.ok(object(initialized.capabilities).codeActionProvider);
    session.notify("initialized", {});
    session.notify("textDocument/didOpen", {
      textDocument: {
        uri,
        languageId: scenario.languageId,
        version: opened.version,
        text: opened.source,
      },
    });
    const initial = await diagnostic(session, uri, opened.version, scenario);
    checkDiagnostics(initial, opened);
    const requestParams = requestParamsFor(opened);
    for (let i = 0; i < requestParams.length; i++)
      verify(await session.request("textDocument/codeAction", requestParams[i]), i, opened);
    for (let i = 0; i < 16; i++)
      verify(
        await session.request("textDocument/codeAction", requestParams[i % requestParams.length]),
        i % requestParams.length,
        opened,
      );
    const responses: Json[] = [];
    const calls = 128;
    const started = process.hrtime.bigint();
    for (let i = 0; i < calls; i++)
      responses.push(
        await session.request("textDocument/codeAction", requestParams[i % requestParams.length]),
      );
    const totalNs = Number(process.hrtime.bigint() - started);
    assert.ok(Number.isFinite(totalNs) && totalNs > 0);
    assert.equal(responses.length, 128);
    for (let i = 0; i < responses.length; i++)
      verify(responses[i], i % requestParams.length, opened);
    session.notify("textDocument/didChange", {
      textDocument: { uri, version: changed.version },
      contentChanges: [{ text: changed.source }],
    });
    const changedDiagnostics = await diagnostic(session, uri, changed.version, scenario);
    checkDiagnostics(changedDiagnostics, changed);
    const changedParams = requestParamsFor(changed);
    for (let i = 0; i < changedParams.length; i++)
      verify(await session.request("textDocument/codeAction", changedParams[i]), i, changed);
    // A causal, exact unversioned close acknowledgement precedes distinct reopened content.
    const closeWatermark = session.watermark();
    session.notify("textDocument/didClose", { textDocument: { uri } });
    await session.waitFor(
      "textDocument/publishDiagnostics",
      (value) => isDeepStrictEqual(value, { uri, diagnostics: [] }),
      closeWatermark,
    );
    session.notify("textDocument/didOpen", {
      textDocument: {
        uri,
        languageId: scenario.languageId,
        version: reopened.version,
        text: reopened.source,
      },
    });
    const reopenedDiagnostics = await diagnostic(session, uri, reopened.version, scenario);
    checkDiagnostics(reopenedDiagnostics, reopened);
    const reopenedParams = requestParamsFor(reopened);
    for (let i = 0; i < reopenedParams.length; i++)
      verify(await session.request("textDocument/codeAction", reopenedParams[i]), i, reopened);
    await session.stop();
    stopped = true;
    assert.equal(readFileSync(entry, "utf8"), scenario.source);
    writeFileSync(
      `${prefix}.contract.json`,
      JSON.stringify(
        {
          versions: [7, 8, 1],
          initialization: initialized,
          initialDiagnostics: normalized(initial, rootUri),
          measuredDiagnostics: normalized(initial, rootUri),
          changedDiagnostics: normalized(changedDiagnostics, rootUri),
          reopenedDiagnostics: normalized(reopenedDiagnostics, rootUri),
          revisionSources: revisions.map((revision) => ({
            id: revision.id,
            version: revision.version,
            sha256: revision.sourceSha256,
          })),
          expected: opened.requests.map((request) =>
            revisionExpected(request, side, "${workspace}"),
          ),
          responses: responses.map((response) => normalized(response, rootUri)),
        },
        null,
        2,
      ) + "\n",
    );
    return {
      scenario: scenario.id,
      triplet,
      phase,
      calls,
      totalNs,
      nsPerAction: totalNs / calls,
      diagnosticsSha256: sha256(
        JSON.stringify(
          [initial, changedDiagnostics, reopenedDiagnostics].map((value) =>
            normalized(value, rootUri),
          ),
        ),
      ),
      diagnosticCounts: [initial, changedDiagnostics, reopenedDiagnostics].map((actual, index) => ({
        version: revisions[index].version,
        full: array(actual.diagnostics).length,
        targets: revisions[index].targetDiagnostics.length,
      })),
    };
  } finally {
    if (!stopped) await session.kill();
    session.save(prefix);
    rmSync(workspace, { recursive: true, force: true });
  }
}
const raw: Sample[] = [];
const endpointResults: Array<{ scenario: string; elapsedEligible: boolean }> = [];
for (const scenario of corpus.scenarios) {
  for (const [triplet, order] of plan.entries()) {
    const observed: Sample[] = [];
    for (const phase of order)
      observed.push(await sample(scenario, triplet, phase, phase === "b" ? head : base));
    assert.equal(
      new Set(observed.map((row) => row.diagnosticsSha256)).size,
      1,
      JSON.stringify(observed),
    );
    raw.push(...observed);
    writeFileSync(join(out, "raw.json"), JSON.stringify(raw, null, 2) + "\n");
  }
  const triplets = Array.from({ length: plan.length }, (_, triplet) => {
    const values = new Map(
      raw
        .filter((r) => r.scenario === scenario.id && r.triplet === triplet)
        .map((r) => [r.phase, r.nsPerAction]),
    );
    const value = (phase: Phase): number => {
      const found = values.get(phase);
      assert.ok(found !== undefined);
      return found;
    };
    return {
      triplet,
      order: plan[triplet],
      a1: value("a1"),
      a2: value("a2"),
      b: value("b"),
      headOverBase: value("b") / Math.sqrt(value("a1") * value("a2")),
      controlOverControl: value("a2") / value("a1"),
    };
  });
  const median = (values: number[]): number =>
    values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
  const summary = {
    scenario: scenario.id,
    baseMedianNs: median(triplets.map((p) => Math.sqrt(p.a1 * p.a2))),
    headMedianNs: median(triplets.map((p) => p.b)),
    medianRatio: median(triplets.map((p) => p.headOverBase)),
    controlMedianRatio: median(triplets.map((p) => p.controlOverControl)),
    elapsedInference: summarizeEndpoint(
      triplets.map((p) => ({ a1: p.a1, a2: p.a2, b: p.b })),
      4,
    ),
    triplets,
  };
  writeFileSync(join(out, `summary-${scenario.id}.json`), JSON.stringify(summary, null, 2) + "\n");
  endpointResults.push({
    scenario: scenario.id,
    elapsedEligible: summary.elapsedInference.eligibleForParentReview,
  });
  console.log(JSON.stringify({ ...summary, triplets: undefined }));
}
for (const [binary, hash] of binaryHashes)
  assert.equal(sha256(readFileSync(binary)), hash, "executable changed while observing");
const eligible = endpointResults.every((row) => row.elapsedEligible);
writeFileSync(
  join(out, "qualification.json"),
  JSON.stringify(
    {
      normalWarmedEndpointEligibleForParentReview: eligible,
      knownHelperRegression: "Independent hold remains; stdio aggregates cannot clear it",
      inferenceProtocol,
      endpointResults,
    },
    null,
    2,
  ) + "\n",
);
assert.ok(
  eligible,
  "Warmed LSP endpoint held: at least one scenario upper95 exceeds1; all raw trials retained",
);
