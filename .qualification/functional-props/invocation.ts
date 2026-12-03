/** One complete normal-CLI invocation and its cache/packet witnesses. */
import assert from "node:assert/strict";
import type { SpawnSyncReturns } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { ROOT, fatalUtf8, object, packet, save, sha, stable, verifyInputs } from "./protocol.ts";
import type { Comparison, Lane, Mode } from "./protocol.ts";
import type { Campaign, Phase, Row } from "./campaign.ts";
import { SDK_CASE, installSdkProvider, verifySdkProvider } from "./sdk-provider.ts";
import { verifySdkResolution } from "./sdk-resolution.ts";
import { observeSdkDependencies, observeNoSdkDependencies } from "./sdk-dependencies.ts";
import { inspectSdkIsolation } from "./sdk-isolation.ts";
import { verifySdkDiagnosticLaw } from "./sdk-oracle.ts";
import { retainNativeCache, validateNativeCache } from "./cache-evidence.ts";
import { retainInvocationFiles } from "./invocation-retention.ts";
import { captureNativeCommand, observerBudget } from "./observer.ts";
import { nativeSupervisor } from "./invocation-supervisor.ts";
import { requireTransport } from "../../.github/actions/qualify-normal-observer/command.ts";
import type { CommandCapture } from "../../.github/actions/qualify-normal-observer/command.ts";
type ProcessResult = Pick<
  SpawnSyncReturns<Buffer>,
  "status" | "signal" | "error" | "stdout" | "stderr"
>;
export function retainInvocationResult(
  raw: string,
  root: string,
  context: Record<string, unknown>,
  result: ProcessResult,
): { stdout: Buffer; stderr: Buffer; cache: ReturnType<typeof retainNativeCache> } {
  const stdout = result.stdout ?? Buffer.alloc(0),
    stderr = result.stderr ?? Buffer.alloc(0);
  fs.writeFileSync(path.join(raw, "stdout.json"), stdout);
  fs.writeFileSync(path.join(raw, "stderr.txt"), stderr);
  // Persist the process outcome before native collection or validation can fail.
  save(path.join(raw, "invocation-process.json"), {
    ...context,
    exitCode: result.status,
    signal: result.signal,
    spawnError: result.error?.message ?? null,
    stdoutSha256: sha(stdout),
    stderrSha256: sha(stderr),
  });
  return { stdout, stderr, cache: retainNativeCache(root, path.join(raw, "cache-after")) };
}
function prepareContext(
  state: Campaign,
  lane: Lane,
  mode: Mode,
  comparison: Comparison,
  id: string,
  label: 0 | 1,
): { project: string; root: string } {
  const suffix = path.join(lane, mode, comparison, id, String(label));
  const project = path.join(state.out, "projects", suffix),
    root = path.join(state.out, "cache", suffix);
  if (!fs.existsSync(project)) {
    fs.cpSync(path.join(ROOT, "inputs", id), project, { recursive: true });
    fs.mkdirSync(path.join(project, "node_modules"));
    fs.symlinkSync(state.vue, path.join(project, "node_modules/vue"), "dir");
    if (id === SDK_CASE)
      installSdkProvider(project, state.sdkSnapshots[state.plan.comparisons[comparison][label]]);
  }
  if (id !== SDK_CASE)
    assert.ok(
      !fs.existsSync(path.join(project, "node_modules/vize")),
      "SDK provider must not change original eight workloads",
    );
  return { project, root };
}
export async function measureInvocation(
  state: Campaign,
  lane: Lane,
  mode: Mode,
  comparison: Comparison,
  id: string,
  label: 0 | 1,
  phase: Phase,
  index: number,
  memory = false,
): Promise<Row> {
  const role = state.plan.comparisons[comparison][label],
    context = prepareContext(state, lane, mode, comparison, id, label),
    project = context.project;
  let root = context.root;
  const fresh = mode === "fresh";
  if (fresh) root = path.join(root, `${phase}-${index}`);
  const startsEmpty = fresh || (phase === "prime" && index === 0);
  if (startsEmpty) assert.ok(!fs.existsSync(root), "initial cache root already exists");
  if (startsEmpty)
    for (const cache of [".vize", ".vize-cache", "node_modules/.vize"])
      fs.rmSync(path.join(project, cache), { recursive: true, force: true });
  fs.mkdirSync(root, { recursive: true });
  for (const child of ["canon", "xdg", "tmp"])
    fs.mkdirSync(path.join(root, child), { recursive: true });
  const raw = path.join(
    state.out,
    "raw",
    lane,
    mode,
    comparison,
    id,
    String(label),
    `${phase}-${index}`,
  );
  assert.ok(!fs.existsSync(raw));
  fs.mkdirSync(raw, { recursive: true });
  const beforeRetained = retainNativeCache(root, path.join(raw, "cache-before"));
  const beforeContext = state.nativeContexts.get(root);
  const before = validateNativeCache(beforeRetained, startsEmpty, beforeContext).witness;
  if (startsEmpty) {
    assert.deepEqual(before, { receipts: [], buildInfo: [] });
    for (const child of ["canon", "xdg", "tmp"])
      assert.equal(fs.readdirSync(path.join(root, child)).length, 0);
  }
  verifyInputs(state.plan, id, project);
  const childEnv: NodeJS.ProcessEnv = Object.fromEntries(
    ["HOME", "PATH", "LD_LIBRARY_PATH"]
      .filter((key) => process.env[key] !== undefined)
      .map((key) => [key, process.env[key]]),
  );
  Object.assign(childEnv, {
    NO_COLOR: "1",
    LANG: "C",
    LC_ALL: "C",
    GOMAXPROCS: lane === "check-1" ? "1" : String(state.affinity.length),
    RAYON_NUM_THREADS: lane === "check-1" ? "1" : String(state.affinity.length),
    VIZE_CANON_CACHE_ROOT: path.join(root, "canon"),
    XDG_CACHE_HOME: path.join(root, "xdg"),
    TMPDIR: path.join(root, "tmp"),
    TMP: path.join(root, "tmp"),
    TEMP: path.join(root, "tmp"),
  });
  assert.equal(childEnv.HOME, state.home);
  const args = [
    state.binaries[role],
    "check",
    ".",
    "--quiet",
    "--format",
    "json",
    "--no-config",
    "--tsconfig",
    path.join(project, "tsconfig.json"),
    "--corsa-path",
    state.backend,
  ];
  if (lane === "check-1") args.push("--servers", "1");
  const cpus = lane === "check-1" ? [state.affinity[0]!] : state.affinity;
  const supervised = nativeSupervisor(
    ["/usr/bin/taskset", "-c", cpus.join(","), ...args],
    state.plan.timeoutSeconds,
  );
  let supervisor: string[] = supervised.command;
  const isolationBefore = inspectSdkIsolation(
    project,
    state.plan.workloads[id]!.expectedCheckedFiles,
    root,
    id === SDK_CASE ? path.join(project, "node_modules/vize") : undefined,
  );
  const sdkBefore =
    id === SDK_CASE
      ? {
          provider: verifySdkProvider(project, state.sdkSnapshots[role]),
          resolution: verifySdkResolution(
            project,
            state.sdkSnapshots[role],
            state.vue,
            state.sdkTs,
          ),
          dependencies: before.buildInfo.length
            ? observeSdkDependencies(
                root,
                project,
                state.sdkSnapshots[role],
                path.join(raw, "sdk-before"),
                beforeContext,
              )
            : null,
        }
      : null;
  if (memory)
    supervisor = ["/usr/bin/time", "-v", "-o", path.join(raw, "gnu-time.txt"), ...supervisor];
  let guarded: CommandCapture | null = null,
    observerError: unknown;
  try {
    guarded = await captureNativeCommand({
      command: supervisor as [string, ...string[]],
      cwd: project,
      env: childEnv,
      rawDirectory: path.join(raw, "guardian"),
      stdoutFile: path.join(raw, "stdout.json"),
      stderrFile: path.join(raw, "stderr.txt"),
      budget: observerBudget(),
      phase: "work",
      maximumPayloadMs: supervised.envelope.observerMaximumPayloadMs,
    });
  } catch (error: unknown) {
    observerError = error;
  }
  const elapsedNs = guarded?.direct?.elapsedNs ?? 0;
  const retained = retainInvocationFiles(
    raw,
    root,
    {
      campaignMode: state.options.mode,
      profile: state.options.profile,
      lane,
      cacheMode: mode,
      comparison,
      case: id,
      label,
      role,
      phase,
      index,
      elapsedNs,
      command: args,
      supervisor,
      observerTimeoutEnvelope: supervised.envelope,
      environment: childEnv,
      project,
      cacheRoot: root,
    },
    guarded,
    observerError,
  );
  assert.equal(observerError, undefined);
  assert.deepEqual(retained.issues, []);
  assert.ok(guarded, "actual guardian outcome required after native capture");
  requireTransport(guarded);
  const result = {
    status: guarded.direct.status,
    signal: guarded.direct.signal,
    error: guarded.direct.nativeError === null ? undefined : new Error(guarded.direct.nativeError),
  };
  const { stdout, stderr } = retained;
  const spawnError = result.error?.message ?? null;
  assert.equal(result.error, undefined);
  assert.equal(result.signal, null);
  assert.equal(stderr.length, 0, "unexpected stderr; raw evidence retained");
  const workload = state.plan.workloads[id]!,
    actual = packet(fatalUtf8(stdout), workload.expectedCheckedFiles, workload.expectedPrograms);
  assert.equal(result.status, Number(actual.errorCount > 0));
  if (id === SDK_CASE) verifySdkDiagnosticLaw(actual, state.plan.sdkReferenceSha256);
  if (workload.expectedErrorCounts[role] !== null)
    assert.equal(actual.errorCount, workload.expectedErrorCounts[role]);
  if (workload.expectedDiagnosticStrings[role] !== null)
    assert.deepEqual(
      Object.fromEntries(actual.files.map((file) => [file.file, file.diagnostics])),
      workload.expectedDiagnosticStrings[role],
    );
  if (state.options.mode === "preflight") {
    const key = `${id}/${role}`,
      prior = state.preflightPackets.get(key);
    if (prior) assert.deepEqual(actual, prior, "packet drift across preflight states");
    else state.preflightPackets.set(key, actual);
  }
  if (state.lock) {
    const expected = object(
      object(object(object(state.lock.packets)[state.options.profile])[id])[role],
    );
    assert.deepEqual(actual, expected.packet, "entire reviewed JSON packet changed");
    assert.equal(result.status, expected.exitCode);
  }
  save(path.join(raw, "full-packet.json"), actual);
  verifyInputs(state.plan, id, project);
  const nativeContext = { project, packet: actual, workload };
  const after = validateNativeCache(retained.cache, false, nativeContext).witness;
  const row: Row & Record<string, unknown> = {
    campaignMode: state.options.mode,
    profile: state.options.profile,
    lane,
    cacheMode: mode,
    comparison,
    case: id,
    label,
    role,
    phase,
    index,
    elapsedNs,
    command: args,
    supervisor,
    observerTimeoutEnvelope: supervised.envelope,
    environment: childEnv,
    project,
    cacheRoot: root,
    before,
    after,
    exitCode: result.status,
    signal: result.signal,
    spawnError,
    stdoutSha256: sha(stdout),
    stderrSha256: sha(stderr),
    sdkEvidenceBefore: sdkBefore,
    sdkIsolationBefore: isolationBefore,
  };
  state.rows.push(row);
  save(path.join(raw, "invocation.json"), row);
  save(path.join(state.out, "observations.json"), state.rows);
  assert.ok(after.receipts.length && after.buildInfo.length, "actual CLI cache witnesses absent");
  if (mode === "primed" && (phase !== "prime" || index > 0)) stable(before, after);
  if (memory) {
    const match = /Maximum resident set size \(kbytes\):\s*([0-9]+)/u.exec(
      fs.readFileSync(path.join(raw, "gnu-time.txt"), "utf8"),
    );
    assert.ok(match);
    row.maxProcessRssBytes = Number(match[1]) * 1024;
    assert.ok(row.maxProcessRssBytes > 0);
    save(path.join(raw, "invocation.json"), row);
  }
  if (id === SDK_CASE) {
    const sdkAfter = {
      provider: verifySdkProvider(project, state.sdkSnapshots[role]),
      resolution: verifySdkResolution(project, state.sdkSnapshots[role], state.vue, state.sdkTs),
      dependencies: observeSdkDependencies(
        root,
        project,
        state.sdkSnapshots[role],
        path.join(raw, "sdk-after"),
        nativeContext,
      ),
    };
    if (mode === "primed" && (phase !== "prime" || index > 0)) {
      assert.ok(sdkBefore?.dependencies);
      assert.deepEqual(
        object(sdkBefore.dependencies).program,
        object(sdkAfter.dependencies).program,
        "warm SDK content versions changed",
      );
    }
    row.sdkEvidenceAfter = sdkAfter;
    save(path.join(raw, "invocation.json"), row);
  }
  row.sdkIsolationAfter = inspectSdkIsolation(
    project,
    state.plan.workloads[id]!.expectedCheckedFiles,
    root,
    id === SDK_CASE ? path.join(project, "node_modules/vize") : undefined,
  );
  if (id !== SDK_CASE)
    row.noSdkDependencies = observeNoSdkDependencies(
      root,
      state.sdkSnapshots[role].declarations.map((file) => path.basename(file.path)),
      path.join(raw, "no-sdk-after"),
      nativeContext,
    );
  save(path.join(raw, "invocation.json"), row);
  verifyInputs(state.plan, id, project);
  if (!fresh) state.nativeContexts.set(root, nativeContext);
  if (fresh) fs.rmSync(root, { recursive: true });
  return row;
}
