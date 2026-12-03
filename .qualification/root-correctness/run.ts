import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  BASE,
  HEAD,
  ROOT,
  EVIDENCE,
  type Json,
  json,
  record,
  save,
  sha,
  captured,
  sourceRoot,
  clean,
} from "./common.ts";
import {
  LAYOUTS,
  PHASES,
  SOURCE,
  RANGE,
  materialize,
  policy,
  expectedAction,
  type Layout,
  type PhaseName,
} from "./layouts.ts";
import {
  openSession,
  Journal,
  captureDirectories,
  closeAndRetain,
  diagnostic,
  decode,
  reconcile,
  type Message,
  type Session,
} from "./packets.ts";
import { ownedCache } from "./cache.ts";
import { lifetime } from "./deadline.ts";
import { sessionMirror } from "./session-mirror.ts";
import { CausalJournal, type Evidence } from "./causal-journal.ts";
import { compareCausal } from "./causal-order.ts";

type Result = {
  client: Buffer;
  server: Message[];
  serverBytes: Buffer;
  phases: Json[];
  causal: Evidence;
  plan: { documents: string[]; target: string };
};
const fixtureRoot = path.join(process.env.RUNNER_TEMP ?? ROOT, "project-root-correctness-fixtures");
const uncaughtErrors: Error[] = [];
// The unchanged client may throw asynchronously on corrupt transport. Flush its
// actual process-close capture during failure cleanup; never qualify that exit.
process.on("uncaughtException", (error) => {
  uncaughtErrors.push(error);
  save(path.join(EVIDENCE, "uncaught-failure.json"), {
    error: `${error.name}: ${error.message}`,
    success: false,
  });
  void lifetime().terminate(`uncaught controller error: ${error.message}`);
});
const versions = new Map<string, number>();
async function barrier(
  client: Session,
  uri: string,
  causal: CausalJournal,
  phase: string,
  role: string,
): Promise<unknown> {
  return causal.request(
    client,
    "textDocument/documentSymbol",
    { textDocument: { uri } },
    phase,
    role,
  );
}
async function collect(
  client: Session,
  journal: Journal,
  layout: Layout,
  lane: string,
  phase: PhaseName,
  causal: CausalJournal,
  mutate?: () => void,
): Promise<Json> {
  const target = layout.target;
  const before = await barrier(client, target.uri, causal, phase, "before");
  // This cursor is from the passive observer after an actual completed request.
  // The client's notification backlog never participates in the oracle.
  const cursor = journal.cursor();
  causal.begin(phase, target.uri, (versions.get(target.uri) ?? 1) + 1, cursor);
  mutate?.();
  const version = (versions.get(target.uri) ?? 1) + 1;
  versions.set(target.uri, version);
  causal.notify(
    client,
    "textDocument/didChange",
    {
      textDocument: { uri: target.uri, version },
      contentChanges: [{ text: SOURCE }],
    },
    phase,
    "change",
  );
  const following = await barrier(client, target.uri, causal, phase, "following");
  const published = await journal.publication(cursor, target.uri, version);
  causal.selected(phase, journal.notifications.indexOf(published));
  const phasePath = path.join(EVIDENCE, "packets", `${lane}-${layout.name}-${phase}.json`);
  save(phasePath, {
    phase,
    cursor,
    version,
    beforeBarrier: before,
    followingBarrier: following,
    published,
  });
  const original = diagnostic(published, target.uri, version);
  assert.deepEqual(original.range, RANGE);
  const response = await causal.request(
    client,
    "textDocument/codeAction",
    {
      textDocument: { uri: target.uri },
      range: RANGE,
      context: { diagnostics: [original] },
    },
    phase,
    "action",
  );
  save(phasePath, {
    phase,
    cursor,
    version,
    beforeBarrier: before,
    followingBarrier: following,
    published,
    response,
  });
  const expected =
    phase === "marker-changed" || phase === "policy-flipped" ? !target.actions : target.actions;
  if (expected)
    assert.deepEqual(
      response,
      expectedAction(target.uri),
      `${layout.name}/${phase} complete independent original action anchor`,
    );
  else assert.equal(response, null, `${layout.name}/${phase} opposing owner policy`);
  const siblings: Json[] = [];
  for (const sibling of layout.documents.filter((document) => document.uri !== target.uri)) {
    const initial = journal.notifications.find((packet) => {
      const params = packet.params;
      return (
        packet.method === "textDocument/publishDiagnostics" &&
        params !== null &&
        typeof params === "object" &&
        !Array.isArray(params) &&
        params.uri === sibling.uri &&
        params.version === 1
      );
    });
    assert.ok(initial);
    const originalSiblingDiagnostic = diagnostic(initial, sibling.uri, 1);
    const siblingResponse = await causal.request(
      client,
      "textDocument/codeAction",
      {
        textDocument: { uri: sibling.uri },
        range: RANGE,
        context: { diagnostics: [originalSiblingDiagnostic] },
      },
      phase,
      "sibling",
    );
    if (sibling.actions) assert.deepEqual(siblingResponse, expectedAction(sibling.uri));
    else assert.equal(siblingResponse, null);
    for (const notification of journal.notifications.slice(cursor)) {
      const params = notification.params;
      if (
        notification.method === "textDocument/publishDiagnostics" &&
        params !== null &&
        typeof params === "object" &&
        !Array.isArray(params) &&
        params.uri === sibling.uri
      )
        assert.deepEqual(
          notification,
          initial,
          "unaffected sibling publication remains complete and unchanged",
        );
    }
    const siblingPacket: unknown = {
      uri: sibling.uri,
      originalPublication: initial,
      response: siblingResponse,
    };
    json(siblingPacket);
    siblings.push(siblingPacket);
  }
  for (const document of layout.documents)
    assert.equal(
      fs.readFileSync(document.path, "utf8"),
      SOURCE,
      "original source bytes stay unchanged",
    );
  const packet: unknown = {
    phase,
    cursor,
    version,
    beforeBarrier: before,
    followingBarrier: following,
    published,
    response,
    siblings,
  };
  json(packet);
  causal.end(phase);
  return packet;
}
async function runLayout(
  role: "base" | "head",
  lane: string,
  name: (typeof LAYOUTS)[number],
): Promise<Result> {
  const source = sourceRoot(role);
  const revision = role === "base" ? BASE : HEAD;
  const layout = materialize(name, fixtureRoot);
  const previous = captureDirectories(source);
  const owner = lifetime();
  owner.assertOpen();
  const ownerPath = path.join(EVIDENCE, "native-mirrors", `${lane}-${name}`);
  save(path.join(ownerPath, "launch-attempt.json"), {
    lane,
    name,
    source,
    revision,
    stage: "original unchanged launch/version probe",
    workDeadlineMs: owner.budget.workDeadlineMs,
  });
  const client = await openSession(source);
  let causalObservation: CausalJournal | undefined;
  let mirror: ReturnType<typeof sessionMirror>;
  try {
    const created = new CausalJournal(path.join(ownerPath, "causal"));
    causalObservation = created;
    mirror = sessionMirror(client, ownerPath, owner, undefined, (chunk) => created.receive(chunk));
  } catch (error) {
    const failures: unknown[] = [error];
    try {
      await client.kill();
      await client.waitForClosed();
    } catch (cleanup) {
      failures.push(cleanup);
    }
    for (const directory of captureDirectories(source).filter((entry) => !previous.includes(entry)))
      try {
        fs.cpSync(
          directory,
          path.join(ownerPath, "original-on-setup-failure", path.basename(directory)),
          { recursive: true },
        );
      } catch (capture) {
        failures.push(capture);
      }
    try {
      causalObservation?.finish(
        fs.existsSync(path.join(ownerPath, "stdout.bin"))
          ? fs.readFileSync(path.join(ownerPath, "stdout.bin"))
          : Buffer.alloc(0),
      );
    } catch (cleanup) {
      failures.push(cleanup);
    }
    throw new AggregateError(failures, "native observer setup failed", { cause: error });
  }
  const causal = causalObservation;
  assert.ok(causal);
  let forcedReason: string | null = null;
  const unregister = owner.register(
    `native-lsp-${lane}-${name}`,
    { pid: mirror.pid, source, revision, captureDirectory: ownerPath },
    async (reason) => {
      forcedReason = reason;
      const failures: unknown[] = [];
      try {
        save(path.join(ownerPath, "forced-cleanup-started.json"), {
          reason,
          pid: mirror.pid,
          forcedCleanup: true,
          qualifies: false,
        });
      } catch (error) {
        failures.push(error);
      }
      try {
        await client.kill();
      } catch (error) {
        failures.push(error);
      }
      try {
        await client.waitForClosed();
      } catch (error) {
        failures.push(error);
      }
      try {
        await mirror.finish();
      } catch (error) {
        failures.push(error);
      }
      if (failures.length) throw new AggregateError(failures, "forced native retention incomplete");
    },
  );
  const journal = new Journal(
    client,
    path.join(EVIDENCE, "packets", `${lane}-${name}-passive-raw.json`),
  );
  const phases: Json[] = [];
  const errors: unknown[] = [];
  let result:
    | { client: Buffer; server: Message[]; serverBytes: Buffer; stderrBytes: Buffer }
    | undefined;
  let causalEvidence: Evidence | undefined;
  try {
    // Deliberately omit editor/codeActions: retained initialization options are
    // applied after per-owner Vite configuration. The original anchor below is
    // executed separately with its exact historical initialization unchanged.
    const initialized = await client.initialize(layout.roots, { lint: true, typecheck: false });
    json(initialized);
    save(path.join(EVIDENCE, "packets", `${lane}-${name}-initialize.json`), initialized);
    for (const document of layout.documents) {
      const cursor = journal.cursor();
      const openingPhase = `open-${phases.length}`;
      causal.begin(openingPhase, document.uri, 1, cursor);
      versions.set(document.uri, 1);
      causal.notify(
        client,
        "textDocument/didOpen",
        {
          textDocument: { uri: document.uri, languageId: "vue", version: 1, text: SOURCE },
        },
        openingPhase,
        "open",
      );
      const published = await journal.publication(cursor, document.uri, 1);
      causal.selected(openingPhase, journal.notifications.indexOf(published));
      const openedPath = path.join(
        EVIDENCE,
        "packets",
        `${lane}-${name}-opened-${phases.length}.json`,
      );
      save(openedPath, { uri: document.uri, published });
      const original = diagnostic(published, document.uri, 1);
      assert.deepEqual(original.range, RANGE);
      const response = await causal.request(
        client,
        "textDocument/codeAction",
        {
          textDocument: { uri: document.uri },
          range: RANGE,
          context: { diagnostics: [original] },
        },
        openingPhase,
        "action",
      );
      save(openedPath, { uri: document.uri, published, response });
      if (document.actions)
        assert.deepEqual(
          response,
          expectedAction(document.uri),
          "complete independent original action anchor",
        );
      else assert.equal(response, null);
      const packet: unknown = { phase: "didOpen", uri: document.uri, published, response };
      json(packet);
      phases.push(packet);
      causal.end(openingPhase);
    }
    for (const phase of PHASES) {
      let mutate: (() => void) | undefined;
      if (phase === "marker-changed" || phase === "marker-repaired")
        mutate = () => {
          const changes = layout.mutateMarker(phase === "marker-repaired");
          causal.notify(client, "workspace/didChangeWatchedFiles", { changes }, phase, "watch");
        };
      if (phase === "policy-flipped" || phase === "policy-repaired")
        mutate = () => {
          policy(
            layout.ownerConfig,
            phase === "policy-repaired" ? layout.target.actions : !layout.target.actions,
          );
          causal.notify(
            client,
            "workspace/didChangeWatchedFiles",
            {
              changes: [{ uri: pathToFileURL(layout.ownerConfig).href, type: 2 }],
            },
            phase,
            "watch",
          );
        };
      phases.push(await collect(client, journal, layout, lane, phase, causal, mutate));
      // Complete phase packets are durable before a later phase can fail.
      save(path.join(EVIDENCE, "packets", `${lane}-${name}.json`), phases);
    }
  } catch (error) {
    errors.push(error);
  } finally {
    await owner.settled();
    if (owner.reason !== null || forcedReason !== null)
      errors.push(new Error(owner.reason ?? forcedReason ?? "forced native cleanup"));
    const retentionErrors: unknown[] = [];
    try {
      result = await closeAndRetain(
        client,
        journal,
        source,
        previous,
        `${lane}-${name}`,
        revision,
        errors,
      );
    } catch (error) {
      retentionErrors.push(error);
    }
    try {
      const mirrored = await mirror.finish();
      if (result) {
        assert.deepEqual(
          mirrored.stdout,
          result.serverBytes,
          "durable passive native bytes equal complete original capture",
        );
        assert.deepEqual(mirrored.stderr, result.stderrBytes);
      }
    } catch (error) {
      retentionErrors.push(error);
    } finally {
      try {
        causalEvidence = causal.finish(fs.readFileSync(path.join(ownerPath, "stdout.bin")));
      } catch (error) {
        retentionErrors.push(error);
      }
      unregister();
    }
    save(path.join(ownerPath, "controller-terminal.json"), {
      forcedReason,
      jobTermination: owner.reason,
      errors: retentionErrors.map(String),
      sourceCaptureRetained: result !== undefined,
    });
    if (retentionErrors.length)
      throw new AggregateError(retentionErrors, "native session retention failed", {
        cause: retentionErrors[0],
      });
  }
  assert.ok(result);
  assert.ok(causalEvidence);
  return {
    ...result,
    phases,
    causal: causalEvidence,
    plan: { documents: layout.documents.map((doc) => doc.uri), target: layout.target.uri },
  };
}

const originals = [
  "lsp-code-action-utf16-fix-history",
  "lsp-code-action-diagnostics",
  "lsp-native-code-actions",
  "lsp-editor-feature-routing",
  "lsp-multi-root-workspace",
  "lsp-workspace-tsconfig-inheritance",
  "lsp-watched-refresh",
  "lsp-config-bundle-repair",
];
for (const [role, revision] of [
  ["base", BASE],
  ["head", HEAD],
] as const) {
  const source = sourceRoot(role);
  const env = {
    ...process.env,
    VIZE_LSP_BIN: path.join(source, "target/ci/vize"),
    VIZE_LSP_REQUIRE_SOURCE_BUILD: "1",
    VIZE_TEST_REQUIRE_TSGO: "1",
    VIZE_ROOT_OBSERVER_EVIDENCE: EVIDENCE,
  };
  for (const name of originals) {
    const before = captureDirectories(source);
    await ownedCache(source, `${role}-original-${name}`, async () => {
      await captured(
        process.execPath,
        [
          "--test",
          "--test-concurrency=1",
          "--test-reporter=tap",
          "--import",
          path.join(ROOT, ".qualification/root-correctness/original-preload.ts"),
          `tests/tooling/${name}.test.ts`,
        ],
        source,
        `${role}-original-${name}`,
        {
          ...env,
          VIZE_CANON_CACHE_ROOT: process.env.VIZE_CANON_CACHE_ROOT,
          XDG_CACHE_HOME: process.env.XDG_CACHE_HOME,
          TMPDIR: process.env.TMPDIR,
          TMP: process.env.TMP,
          TEMP: process.env.TEMP,
        },
      );
    });
    const output = fs.readFileSync(
      path.join(EVIDENCE, "commands", `${role}-original-${name}`, "stdout.bin"),
      "utf8",
    );
    assert.match(output, /# fail 0\b/);
    assert.match(output, /# skipped 0\b/);
    assert.ok(/# pass [1-9]\d*\b/.test(output));
    for (const directory of captureDirectories(source).filter((entry) => !before.includes(entry))) {
      const retained = path.join(
        EVIDENCE,
        "original-sessions",
        role,
        name,
        path.basename(directory),
      );
      fs.cpSync(directory, retained, { recursive: true });
      reconcile(retained, revision, sha(fs.readFileSync(path.join(source, "target/ci/vize"))));
    }
  }
  clean(source, revision);
}

const original = new Map<string, Result>();
let actionRequests = 0;
let clientRequests = 0;
let enabledResponses = 0;
let nullResponses = 0;
for (const [lane, role] of [
  ["A1", "base"],
  ["A2", "base"],
  ["B", "head"],
] as const) {
  for (const name of LAYOUTS) {
    const actual = await ownedCache(sourceRoot(role), `${lane}-${name}`, async () =>
      runLayout(role, lane, name),
    );
    const requests = decode(actual.client).filter(
      (packet) => Object.hasOwn(packet, "id") && typeof packet.method === "string",
    );
    clientRequests += requests.length;
    actionRequests += requests.filter(
      (packet) => packet.method === "textDocument/codeAction",
    ).length;
    for (const request of requests.filter(
      (packet) => packet.method === "textDocument/codeAction",
    )) {
      const response = actual.server.find(
        (packet) => packet.id === request.id && packet.method === undefined,
      );
      assert.ok(response);
      if (response.result === null) nullResponses++;
      else {
        assert.ok(Array.isArray(response.result));
        assert.equal(response.result.length, 2);
        enabledResponses++;
      }
    }
    if (lane === "A1") original.set(name, actual);
    else {
      const expected = original.get(name);
      assert.ok(expected);
      // No packet projections or normalizations: same fixture paths and Node
      // process give identical URIs, request ids and initialize processId.
      assert.deepEqual(
        actual.client,
        expected.client,
        `${lane}/${name} complete original client wire`,
      );
      assert.deepEqual(actual.plan, expected.plan);
      compareCausal(actual, expected, expected.plan);
      assert.deepEqual(
        actual.phases,
        expected.phases,
        `${lane}/${name} complete original phase packets`,
      );
    }
    console.log(
      JSON.stringify({
        milestone: "complete original packets retained and compared",
        lane,
        layout: name,
        phases: PHASES.length,
      }),
    );
  }
}
assert.equal(actionRequests, 162);
assert.equal(clientRequests, 414);
assert.equal(enabledResponses, 96);
assert.equal(nullResponses, 66);
assert.equal(uncaughtErrors.length, 0);
lifetime().assertOpen();
save(path.join(EVIDENCE, "correctness-complete.json"), {
  sources: { base: BASE, head: HEAD },
  layouts: LAYOUTS,
  phases: PHASES,
  lanes: ["A1", "A2", "B"],
  layoutSessions: 21,
  actionRequests,
  clientRequests,
  freshSelectedPublications: 132,
  enabledResponses,
  nullResponses,
  originalTestFilesPerSource: 8,
  packetProjections: 0,
  responseNormalizations: 0,
  forcedKillAcceptance: false,
  performanceQualification: false,
});
