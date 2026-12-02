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

test("untimed preflight audit replays all sixty complete records and refuses byte control and owner drift", () => {
  const evidence = realpathSync(mkdtempSync(join(tmpdir(), "canon-preflight-audit-")));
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
            env = { VIZE_CANON_CACHE_ROOT: `${cacheRoot}/canon` };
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
          const supervisor = {
            executable: "/usr/bin/timeout",
            args: ["--signal=TERM", "--kill-after=2s", "110s", native.path, ...args],
            scope: "dedicated-child-process-group; wrapper excluded",
            productionCompatible: true,
            testTimeoutOverride: false,
            innerTimeoutMs: 110_000,
            killAfterMs: 2_000,
            observerTimeoutMs: 115_000,
            processGroupId: 1,
            status,
            signal: null,
            observerExpired: false,
            error: null,
            groupCleanupError: null,
          };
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
          save(join(outerRaw, "invocation.json"), {
            error: null,
            signal: null,
            maxRssBytes: null,
            status,
            command: {
              args,
              cwd,
              env: {
                ...env,
                VIZE_PREFLIGHT_BINARY: native.path,
                VIZE_PREFLIGHT_RETENTION: root,
                VIZE_PREFLIGHT_ROLE: role,
                VIZE_PREFLIGHT_LANE: lane,
              },
            },
            cache: { emptyBefore: true, root: cacheRoot },
          });
          writeFileSync(join(outerRaw, "stdout.txt"), stdout);
          writeFileSync(join(outerRaw, "stderr.txt"), "");
        }
      }
    save(join(root, "backend-version.json"), {
      status: 0,
      signal: null,
      error: null,
      stdout: plan.runtime.corsaVersion,
      stderr: "",
    });
    assert.equal(verifyPreflightCustody(evidence, plan).cliCalls, 60);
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
    rmSync(evidence, { recursive: true, force: true });
  }
});
