import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { nativeCounters, normalizedReport, sha256 } from "./invariants.ts";
import type { Plan, ProcessPacket } from "./model.ts";
import { commandFor, configFor } from "./packets.ts";
import { SPEC } from "./design.ts";

export interface Preflight {
  readonly schema: "vize.oxlint.balanced-preflight.v1";
  readonly planSha256: string;
  readonly designSha256: string;
  readonly fullNativeInputGuard: true;
  readonly expectedNativeFilenamesSha256: string;
  readonly functionalProcessSha256: string;
  readonly functionalPacketsSha256: string;
  readonly recordIds: readonly ["preflight-A", "preflight-B"];
  readonly records: Readonly<
    Record<
      "A" | "B",
      { readonly packet: string; readonly counter: string; readonly binding: string }
    >
  >;
  readonly report: unknown;
  readonly passed: true;
}
export function validateClaim(value: unknown, planSha256: string, designSha256: string): Preflight {
  assert.ok(value !== null && typeof value === "object");
  const claim = value as Preflight;
  assert.equal(claim.schema, "vize.oxlint.balanced-preflight.v1");
  assert.equal(claim.planSha256, planSha256);
  assert.equal(claim.designSha256, designSha256);
  assert.equal(claim.passed, true);
  assert.equal(claim.fullNativeInputGuard, true);
  assert.deepEqual(claim.recordIds, ["preflight-A", "preflight-B"]);
  for (const variant of ["A", "B"] as const) {
    assert.ok(claim.records?.[variant]);
    for (const kind of ["packet", "counter", "binding"] as const)
      assert.match(claim.records[variant][kind], /^[a-f0-9]{64}$/);
  }
  for (const hash of [
    claim.expectedNativeFilenamesSha256,
    claim.functionalProcessSha256,
    claim.functionalPacketsSha256,
  ])
    assert.match(hash, /^[a-f0-9]{64}$/);
  assert.ok(claim.report !== undefined);
  return claim;
}
export function verifyPreflight(plan: Plan): Preflight {
  const claim = validateClaim(
    JSON.parse(readFileSync(path.join(plan.out, "preflight.json"), "utf8")) as unknown,
    sha256(readFileSync(path.join(plan.out, "plan.json"))),
    plan.designSha256,
  );
  assert.equal(
    sha256(readFileSync(plan.expectedNativeFilenames)),
    claim.expectedNativeFilenamesSha256,
  );
  const processBytes = readFileSync(path.join(plan.out, "functional-process.json"));
  assert.equal(sha256(processBytes), claim.functionalProcessSha256);
  const functional = JSON.parse(processBytes.toString("utf8")) as {
    status: unknown;
    signal: unknown;
    error: unknown;
  };
  assert.equal(functional.status, 0);
  assert.equal(functional.signal, null);
  assert.equal(functional.error, null);
  const captureBytes = readFileSync(path.join(plan.out, "functional-packets.json"));
  assert.equal(sha256(captureBytes), claim.functionalPacketsSha256);
  const captures: unknown = JSON.parse(captureBytes.toString("utf8"));
  assert.ok(Array.isArray(captures));
  assert.ok(
    captures.some(
      (entry: unknown) =>
        entry !== null &&
        typeof entry === "object" &&
        "terminal" in entry &&
        entry.terminal ===
          "complete native/host packets, parser errors, help, locations, ignore selection, refusal and unchanged normal-file controls passed",
    ),
  );
  for (const variant of ["A", "B"] as const) {
    const id = `preflight-${variant}`;
    const packetBytes = readFileSync(path.join(plan.out, "processes", `${id}.json`));
    assert.equal(sha256(packetBytes), claim.records[variant].packet);
    assert.equal(
      sha256(readFileSync(path.join(plan.out, "processes", `${id}-native.jsonl`))),
      claim.records[variant].counter,
    );
    assert.equal(
      sha256(readFileSync(path.join(plan.out, "processes", `${id}-binding.jsonl`))),
      claim.records[variant].binding,
    );
    const record = JSON.parse(packetBytes.toString("utf8")) as ProcessPacket;
    assert.equal(record.id, id);
    assert.equal(record.phase, "preflight");
    assert.equal(record.variant, variant);
    assert.equal(record.predecessorVariant, null);
    assert.equal(record.status, 0);
    assert.equal(record.signal, null);
    assert.equal(record.error, null);
    assert.equal(record.resources, null);
    assert.equal(record.observation, null);
    assert.equal(record.stderr, "");
    assert.deepEqual(record.command, commandFor(plan, variant, "preflight"));
    assert.equal(record.config, configFor(plan, variant));
    assert.equal(record.cwd, plan.corpus);
    assert.equal(
      record.nativeRaw,
      readFileSync(path.join(plan.out, "processes", `${id}-native.jsonl`), "utf8"),
    );
    const counters = nativeCounters(record.nativeRaw);
    const identities = readFileSync(path.join(plan.out, "processes", `${id}-binding.jsonl`), "utf8")
      .trim()
      .split("\n")
      .map(
        (line) =>
          JSON.parse(line) as {
            pid: number;
            image: string;
            token: string;
            platform: string;
            arch: string;
            node: string;
            wrapper: string;
          },
      );
    assert.equal(new Set(identities.map((entry) => entry.pid)).size, identities.length);
    for (const entry of identities) {
      assert.equal(entry.image, plan.image);
      assert.equal(entry.token, SPEC.native.token);
      assert.equal(entry.platform, SPEC.platform);
      assert.equal(entry.arch, SPEC.arch);
      assert.equal(entry.node, SPEC.node);
      assert.equal(entry.wrapper, path.join(plan.sources[variant], "npm/native/index.js"));
    }
    for (const counter of counters)
      assert.ok(
        identities.some((entry) => entry.pid === counter.pid),
        "native work counter has no actual loaded image/token witness",
      );
    assert.deepEqual(normalizedReport(record.stdout), claim.report);
  }
  return claim;
}
