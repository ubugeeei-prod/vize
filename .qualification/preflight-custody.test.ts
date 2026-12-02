/** Typed archive fixtures only: no ELF-shaped image below is executed. */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { verifyPreflightCustody } from "./verify-preflight-custody.ts";
import {
  RetentionStore,
  retainWitnessManifest,
  type RetainedBinary,
} from "./cache-campaign-retention.ts";
import { encoded, parseCampaignPlan, sha, type CampaignPlan } from "./cache-campaign-schema.ts";
import {
  writeSyntheticGuardian,
  type SyntheticGuardianRow,
} from "./cache-campaign-guardian-fixture.ts";
import { PAYLOAD_CLOCK_ID } from "./owned-process-group.ts";

test("untimed preflight audit replays all sixty complete records and refuses byte control and owner drift", () => {
  const evidence = realpathSync(mkdtempSync(join(tmpdir(), "canon-preflight-audit-")));
  const priorDeadline = process.env.CANON_KEY_WORK_DEADLINE_MS;
  process.env.CANON_KEY_WORK_DEADLINE_MS = String(Date.now() + 80 * 60_000);
  const save = (path: string, value: unknown): void => {
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, JSON.stringify(value));
  };
  try {
    const root = join(evidence, "preflight-native");
    mkdirSync(root);
    const store = new RetentionStore(root),
      elf = Buffer.alloc(64);
    elf.write("7f454c46020101", 0, "hex");
    elf.writeUInt16LE(2, 16);
    elf.writeUInt16LE(62, 18);
    elf.writeUInt32LE(1, 20);
    elf.writeUInt16LE(64, 52);
    const image = store.put(elf);
    const binaries: RetainedBinary[] = ["base", "head", "corsa"].map((label) => {
      assert(label === "base" || label === "head" || label === "corsa");
      return {
        ...image,
        label,
        path: `/not-executed/${label}`,
        mtimeNs: "1",
        mode: 0o755,
        format: "ELF",
      };
    });
    save(join(root, "normal-binaries.json"), binaries);
    const baseline = {
      files: [{ file: "A.vue", diagnostics: ["error:fixture"] }],
      errorCount: 1,
      warningCount: 0,
      fileCount: 1,
      programs: [
        {
          root: ".",
          tsconfig: "tsconfig.json",
          files: ["A.vue"],
          compilerOptions: { strict: true },
        },
      ],
    };
    const frozen = parseCampaignPlan(
      JSON.parse(
        readFileSync(new URL("./cache-campaign.json", import.meta.url), "utf8"),
      ) as unknown,
    );
    const plan: CampaignPlan = {
      ...frozen,
      corpus: {
        ...frozen.corpus,
        packetSha256: sha(encoded(baseline)),
        fileCount: 1,
        errorCount: 1,
        warningCount: 0,
      },
      runtime: { ...frozen.runtime, corsaSha256: sha(elf) },
    };
    const ids = [
      "baseline-full",
      "script-invalid",
      "script-repaired",
      "templateProp-invalid",
      "templateProp-repaired",
      "templateEvent-invalid",
      "templateEvent-repaired",
      "componentProp-invalid",
      "componentProp-repaired",
      "full-corpus-invalid",
    ];
    let firstReceipt = "",
      firstQualification = "";
    for (const lane of plan.lanes)
      for (const role of ["base", "head"] as const) {
        const outer = join(evidence, "preflight", lane, role);
        const { programs: _programs, ...diagnostics } = baseline;
        save(join(outer, "qualification.json"), {
          qualified: true,
          reason: null,
          baseline: diagnostics,
          witnesses: {
            script: true,
            templateProp: true,
            templateEvent: true,
            componentProp: true,
            fullCorpus: true,
          },
        });
        firstQualification ||= join(outer, "qualification.json");
        for (const id of ids) {
          const raw = join(root, "raw", `${lane}-${role}-${id}`),
            cwd = join(evidence, "workspaces", lane, role, id);
          mkdirSync(raw, { recursive: true });
          mkdirSync(cwd, { recursive: true });
          const native = binaries.find((item) => item.label === role)!,
            identity = {
              path: native.path,
              bytes: native.bytes,
              mtimeNs: native.mtimeNs,
              sha256: native.sha256,
            };
          const cacheRoot = `/disposed/${lane}/${role}/${id}`,
            env = {
              VIZE_CANON_CACHE_ROOT: `${cacheRoot}/canon`,
              PATH: process.env.PATH ?? "/bin",
              HOME: process.env.HOME ?? "/home/test",
            };
          const before = { receipts: [], buildInfo: [] };
          const after = {
            receipts: [
              {
                path: "canon/p.receipt.tsbuildinfo",
                key: "fixture",
                ...store.put(Buffer.from('{"key":"fixture"}')),
              },
            ],
            buildInfo: [
              { path: "canon/p.tsbuildinfo", ...store.put(Buffer.from('{"version":"7.0.2"}')) },
            ],
          };
          const beforeManifest = retainWitnessManifest(store, raw, "before", cacheRoot, before),
            afterManifest = retainWitnessManifest(store, raw, "after", cacheRoot, after);
          const full = id.endsWith("-repaired")
            ? { ...baseline, errorCount: 0, files: [{ file: "A.vue", diagnostics: [] }] }
            : baseline;
          const stdout = Buffer.from(JSON.stringify(full)),
            stderr = Buffer.alloc(0),
            status = full.errorCount ? 1 : 0;
          const args = ["check", ".", "--format", "json"];
          const actualCommand = { executable: native.path, args, cwd, env };
          const innerDirect = {
            status,
            signal: null,
            error: null,
            nativeError: null,
            directClosed: true,
            pid: 111,
            elapsedNs: 1000,
            clockId: PAYLOAD_CLOCK_ID,
            residualAtClose: false,
          };
          const group = {
            ...innerDirect,
            timeoutMs: 115000,
            executionTimeoutMs: 113000,
            cleanupReserveMs: 2000,
            finalization: {
              residualAtClose: false,
              killAttempted: false,
              confirmed: true,
              error: null,
            },
            hookErrors: { onSpawn: null, onDirectClose: null },
          };
          const supervisor = {
            executable: "/usr/bin/timeout",
            args: [
              "--foreground",
              "--signal=TERM",
              "--kill-after=2s",
              "110s",
              native.path,
              ...args,
            ],
            scope: "dedicated-child-process-group; wrapper excluded",
            productionCompatible: true,
            testTimeoutOverride: false,
            innerTimeoutMs: 110_000,
            killAfterMs: 2_000,
            observerTimeoutMs: 115_000,
            processGroupId: 111,
            status,
            signal: null,
            observerExpired: false,
            error: null,
            groupCleanupError: null,
            group,
          };
          save(join(raw, "preflight-group-finalization.json"), group);
          save(join(raw, "preflight-group-started.json"), { processGroupId: group.pid });
          save(join(raw, "preflight-direct-outcome.json"), {
            command: [supervisor.executable, ...supervisor.args],
            cwd,
            env,
            ...innerDirect,
          });
          writeFileSync(join(raw, "stdout.json"), stdout);
          writeFileSync(join(raw, "stderr.txt"), stderr);
          const receiptPath = join(raw, "invocation.json");
          firstReceipt ||= receiptPath;
          save(receiptPath, {
            schema: 1,
            scope: "untimed-native-preflight-integrity-only",
            role,
            lane,
            actualCommand,
            binaryBefore: identity,
            binaryAfter: identity,
            supervisor,
            cacheRoot,
            before,
            after,
            beforeManifest,
            afterManifest,
            stdout: { path: join(raw, "stdout.json"), bytes: stdout.length, sha256: sha(stdout) },
            stderr: { path: join(raw, "stderr.txt"), bytes: 0, sha256: sha(stderr) },
            nativeStatus: status,
            nativeSignal: null,
            nativeError: null,
            exitCode: status,
            refusal: null,
            fullPacket: { fileCount: 1, errorCount: full.errorCount, warningCount: 0, programs: 1 },
          });
          save(join(raw, "native-transport.json"), {
            actualCommand,
            binaryBefore: identity,
            supervisor,
            stdout: { path: join(raw, "stdout.json"), bytes: stdout.length, sha256: sha(stdout) },
            stderr: { path: join(raw, "stderr.txt"), bytes: 0, sha256: sha(stderr) },
          });
          const outerRaw = join(outer, "raw", id);
          const wrapper = "/validation/.qualification/preflight-native.ts";
          const outerEnv = {
            ...env,
            VIZE_PREFLIGHT_BINARY: native.path,
            VIZE_PREFLIGHT_RETENTION: root,
            VIZE_PREFLIGHT_ROLE: role,
            VIZE_PREFLIGHT_LANE: lane,
          };
          save(join(outerRaw, "invocation.json"), {
            error: null,
            signal: null,
            maxRssBytes: null,
            status,
            elapsedNs: 1000000,
            wallMs: 1,
            rawDir: outerRaw,
            command: {
              executable: wrapper,
              args,
              cwd,
              env: outerEnv,
            },
            cache: { emptyBefore: true, root: cacheRoot },
          });
          writeFileSync(join(outerRaw, "stdout.txt"), stdout);
          writeFileSync(join(outerRaw, "stderr.txt"), "");
          const guardianRow: SyntheticGuardianRow = {
            rawDir: outerRaw,
            kind: "primary",
            phase: "prime",
            command: [wrapper, ...args],
            supervisor: [
              "/usr/bin/timeout",
              "--foreground",
              "--signal=TERM",
              "--kill-after=2s",
              "120s",
              wrapper,
              ...args,
            ],
            cwdPhysical: cwd,
            environment: outerEnv,
            stdoutFile: join(outerRaw, "stdout.txt"),
            exitCode: status,
            signal: null,
            error: null,
            elapsedNs: 1000000,
          };
          writeSyntheticGuardian(guardianRow, ids.indexOf(id), {
            payloadKind: "preflight-wrapper",
            phase: "untimed-preflight",
          });
        }
      }
    const versionPath = join(root, "backend-version.process.json"),
      versionOut = join(root, "backend-version.stdout"),
      versionErr = join(root, "backend-version.stderr"),
      versionBytes = Buffer.from(plan.runtime.corsaVersion),
      versionCommand = [binaries.find((image) => image.label === "corsa")!.path, "--version"];
    const versionMetadata = {
      command: versionCommand,
      cwd: realpathSync(process.cwd()),
      environment: {},
      startedAt: "2026-12-03T00:00:00.000Z",
      workDeadlineMs: Number(process.env.CANON_KEY_WORK_DEADLINE_MS),
      timeoutMs: 10000,
      stdout: versionOut,
      stderr: versionErr,
    };
    const versionDirect = {
      status: 0,
      signal: null,
      error: null,
      nativeError: null,
      directClosed: true,
      pid: 112,
      elapsedNs: 1000,
      clockId: PAYLOAD_CLOCK_ID,
      residualAtClose: false,
    };
    writeFileSync(versionOut, versionBytes);
    writeFileSync(versionErr, "");
    const versionStreams = {
      stdout: { path: versionOut, bytes: versionBytes.length, sha256: sha(versionBytes) },
      stderr: { path: versionErr, bytes: 0, sha256: sha(Buffer.alloc(0)) },
    };
    save(versionPath, {
      ...versionMetadata,
      finishedAt: "2026-12-03T00:00:00.001Z",
      ...versionDirect,
    });
    save(`${versionPath}.group-started.json`, {
      ...versionMetadata,
      processGroupId: versionDirect.pid,
    });
    save(`${versionPath}.group-finalization.json`, {
      ...versionDirect,
      timeoutMs: 10000,
      executionTimeoutMs: 8000,
      cleanupReserveMs: 2000,
      finalization: { residualAtClose: false, killAttempted: false, confirmed: true, error: null },
      hookErrors: { onSpawn: null, onDirectClose: null },
    });
    save(`${versionPath}.streams.json`, versionStreams);
    save(join(root, "backend-version.json"), {
      command: versionCommand,
      cwd: realpathSync(process.cwd()),
      status: 0,
      signal: null,
      error: null,
      stdout: plan.runtime.corsaVersion,
      stderr: "",
      rawProcess: { record: versionPath, streams: versionStreams },
    });
    assert.equal(verifyPreflightCustody(evidence, plan).cliCalls, 60);
    writeFileSync(versionOut, "changed version bytes");
    assert.throws(() => verifyPreflightCustody(evidence, plan));
    writeFileSync(versionOut, versionBytes);
    const receiptBytes = readFileSync(firstReceipt),
      changed: unknown = JSON.parse(receiptBytes.toString("utf8"));
    assert(changed !== null && typeof changed === "object");
    writeFileSync(firstReceipt, JSON.stringify({ ...changed, role: "head" }));
    assert.throws(() => verifyPreflightCustody(evidence, plan));
    writeFileSync(firstReceipt, receiptBytes);
    const qualification = readFileSync(firstQualification);
    save(firstQualification, { qualified: false });
    assert.throws(() => verifyPreflightCustody(evidence, plan));
    writeFileSync(firstQualification, qualification);
    rmSync(join(root, image.blob));
    writeFileSync(join(root, image.blob), "corrupt actual archived bytes");
    assert.throws(() => verifyPreflightCustody(evidence, plan), /retained blob/u);
  } finally {
    if (priorDeadline === undefined) delete process.env.CANON_KEY_WORK_DEADLINE_MS;
    else process.env.CANON_KEY_WORK_DEADLINE_MS = priorDeadline;
    rmSync(evidence, { recursive: true, force: true });
  }
});
