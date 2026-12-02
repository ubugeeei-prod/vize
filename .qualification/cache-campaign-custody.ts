/** Independent fixed-sequence/context admission; it does not reuse the writer scheduler. */
import assert from "node:assert/strict";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { Observation } from "./cache-campaign-invocation.ts";
import { stableReceipts, type CacheWitness } from "./cache-campaign-cache.ts";
import {
  object,
  strings,
  type CampaignPlan,
  type CaseName,
  type Lane,
  type Mode,
  type Phase,
  type Side,
} from "./cache-campaign-schema.ts";
import type { RetainedBinary } from "./cache-campaign-retention.ts";

interface Expected {
  kind: Observation["kind"];
  lane: Lane;
  mode: Mode | "probe";
  case: CaseName;
  side: Side;
  phase: Phase;
  index: number;
}
function contains(parent: string, child: string): boolean {
  const distance = relative(parent, child);
  return (
    distance === "" ||
    (!isAbsolute(distance) && distance !== ".." && !distance.startsWith(`..${sep}`))
  );
}
function prescribed(plan: CampaignPlan): Expected[] {
  assert.equal(plan.pairs, 24);
  assert.equal(plan.rssPairs, 12);
  assert.equal(plan.primeRunsPerSide, 2);
  assert.deepEqual(plan.lanes, ["check-1", "check-max", "check-1-advisory"]);
  assert.deepEqual(plan.modes, ["fresh", "primed"]);
  const result: Expected[] = [];
  const primary = (row: Omit<Expected, "kind">): void => {
    result.push({ ...row, kind: "primary" });
    if (row.lane === "check-1-advisory") result.push({ ...row, kind: "format-authentication" });
  };
  for (let index = 0; index < 4; index++)
    primary({
      lane: "check-1",
      mode: "probe",
      case: "base-control",
      side: 0,
      phase: "probe",
      index,
    });
  const forward: CaseName[] = ["candidate", "base-control", "head-control"];
  for (const lane of plan.lanes)
    for (const mode of plan.modes) {
      for (const caseName of forward)
        for (const side of [0, 1] as const)
          for (let index = 0; index < 2; index++)
            primary({ lane, mode, case: caseName, side, phase: "prime", index });
      for (const [phase, count] of [
        ["timing", 24],
        ["rss", 12],
      ] as const)
        for (let index = 0; index < count; index++)
          for (const caseName of index % 2
            ? (["head-control", "base-control", "candidate"] as const)
            : forward)
            for (const side of index % 2 ? ([1, 0] as const) : ([0, 1] as const))
              primary({ lane, mode, case: caseName, side, phase, index });
    }
  return result;
}

export function validateCampaignContext(
  plan: CampaignPlan,
  rows: readonly Observation[],
  binaries: readonly RetainedBinary[],
  relocation: unknown,
): void {
  const expected = prescribed(plan);
  assert.equal(expected.length, 1828);
  assert.equal(rows.length, expected.length, "fixed raw sequence length differs");
  object(relocation, "relocation receipt missing");
  object(relocation.original, "original relocation identity missing");
  object(relocation.copy, "copy relocation identity missing");
  const base = binaries.find((image) => image.label === "base"),
    head = binaries.find((image) => image.label === "head"),
    corsa = binaries.find((image) => image.label === "corsa");
  assert(base && head && corsa);
  assert(typeof relocation.copy.path === "string");
  for (const name of ["path", "bytes", "mtimeNs", "sha256"] as const)
    assert.equal(relocation.original[name], base[name], "relocation original identity differs");
  for (const name of ["bytes", "mtimeNs", "sha256"] as const)
    assert.equal(relocation.copy[name], base[name], "relocation changed executable bytes or mtime");
  assert(Array.isArray(relocation.observedKeys));
  const output = dirname(dirname(rows[0]!.rawDir)),
    corpus = rows[0]!.cwdPhysical;
  assert.equal(relocation.copy.path, join(output, "same-bytes-copy", "vize"));
  const fresh = new Set<string>(),
    primed = new Map<string, string>(),
    lastPrimed = new Map<string, CacheWitness>(),
    allScopes = new Set<string>();
  const home = rows[0]!.environment.HOME,
    path = rows[0]!.environment.PATH;
  assert(typeof home === "string" && typeof path === "string");
  const probeKeys: string[][] = [];
  for (let position = 0; position < rows.length; position++) {
    const row = rows[position]!,
      wanted = expected[position]!;
    for (const field of ["kind", "lane", "mode", "case", "side", "phase", "index"] as const)
      assert.equal(row[field], wanted[field], "raw schedule/order differs");
    const role = plan.cases[row.case][row.side];
    assert.equal(row.role, role, "raw executable role differs");
    const executable: string =
      row.mode === "probe" && (row.index === 1 || row.index === 2)
        ? relocation.copy.path
        : role === "base"
          ? base.path
          : head.path;
    const config = join(corpus, "tsconfig.json");
    const arguments_ =
      row.lane === "check-1-advisory"
        ? [
            "check",
            ".",
            "--quiet",
            "--servers",
            "1",
            "--tsconfig",
            config,
            "--no-config",
            "--corsa-path",
            corsa.path,
          ]
        : [
            "check",
            ".",
            "--quiet",
            "--format",
            "json",
            "--no-config",
            "--tsconfig",
            config,
            "--corsa-path",
            corsa.path,
            ...(row.lane === "check-1" ? ["--servers", "1"] : []),
          ];
    const command: string[] = [
      executable,
      ...arguments_,
      ...(row.kind === "format-authentication" ? ["--format", "json"] : []),
    ];
    assert.deepEqual(row.command, command, "raw command or binary binding differs");
    assert.equal(row.cwdPhysical, corpus, "canonical corpus path differs");
    assert(
      isAbsolute(row.cacheRoot) &&
        resolve(row.cacheRoot) === row.cacheRoot &&
        !contains(corpus, row.cacheRoot),
      "cache scope is not canonical/outside corpus",
    );
    const label = `${row.lane}-${row.mode}-${row.case}-${row.phase}-${String(row.index).padStart(2, "0")}-${row.side}${row.kind === "primary" ? "" : "-format-authentication"}`;
    assert.equal(row.rawDir, join(output, "raw", label), "raw directory differs");
    assert.equal(
      row.stdoutFile,
      join(
        row.rawDir,
        row.kind === "format-authentication" || row.lane !== "check-1-advisory"
          ? "stdout.json"
          : "stdout.txt",
      ),
      "raw stdout binding differs",
    );
    const env: NodeJS.ProcessEnv = {
      PATH: path,
      HOME: home,
      NO_COLOR: "1",
      LC_ALL: "C",
      LANG: "C",
      GOMAXPROCS: row.lane === "check-1" ? "1" : "8",
      VIZE_CANON_CACHE_ROOT: join(row.cacheRoot, "canon"),
      XDG_CACHE_HOME: join(row.cacheRoot, "xdg"),
      TMPDIR: join(row.cacheRoot, "tmp"),
      TMP: join(row.cacheRoot, "tmp"),
      TEMP: join(row.cacheRoot, "tmp"),
    };
    if (row.lane !== "check-max") env.RAYON_NUM_THREADS = "1";
    if (row.lane === "check-1-advisory") env.VIZE_BENCH = "1";
    assert.deepEqual(row.environment, env, "raw thread/cache/ambient environment differs");
    let supervisor = [
      "/usr/bin/timeout",
      "--foreground",
      "--signal=TERM",
      "--kill-after=2s",
      `${plan.timeoutSeconds}s`,
      ...command,
    ];
    if (row.kind === "primary" && row.phase === "rss")
      supervisor = ["/usr/bin/time", "-v", "-o", join(row.rawDir, "gnu-time.txt"), ...supervisor];
    assert.deepEqual(row.supervisor, supervisor, "raw timeout or RSS process scope differs");
    assert(row.after && row.after.receipts.length > 0 && row.after.buildInfo.length > 0);
    if (row.kind === "format-authentication") {
      const primary = rows[position - 1]!;
      assert(primary.kind === "primary" && primary.after);
      assert.equal(row.cacheRoot, primary.cacheRoot);
      assert.equal(row.authenticationFor, primary.rawDir);
      assert.equal(primary.authenticationRawDir, row.rawDir);
      stableReceipts(primary.after, row.before);
      stableReceipts(row.before, row.after);
      continue;
    }
    if (row.mode === "fresh") {
      assert(!fresh.has(row.cacheRoot), "fresh cache scope reused");
      fresh.add(row.cacheRoot);
      assert.deepEqual(row.before, { receipts: [], buildInfo: [] });
    } else if (row.mode === "primed") {
      const key = `${row.lane}/${row.case}/${row.side}`,
        owned = join(output, "cache", row.lane, "primed", row.case, String(row.side));
      assert.equal(row.cacheRoot, owned, "primed ownership differs");
      if (primed.has(key)) assert.equal(primed.get(key), owned);
      else primed.set(key, owned);
      if (row.phase === "prime" && row.index === 0)
        assert.deepEqual(row.before, { receipts: [], buildInfo: [] });
      else {
        const previous = lastPrimed.get(key);
        assert(previous, "primed prior state missing");
        stableReceipts(previous, row.before);
        stableReceipts(row.before, row.after);
      }
      lastPrimed.set(key, row.after);
    } else {
      assert.equal(row.cacheRoot, join(output, "cache", "receipt-switch-probe"));
      probeKeys.push(row.after.receipts.map((receipt) => receipt.key));
    }
    allScopes.add(row.cacheRoot);
  }
  assert.equal(fresh.size, 684);
  assert.equal(primed.size, 18);
  assert.equal(allScopes.size, 703, "cache scopes overlap");
  const scopes = [...allScopes];
  for (let index = 0; index < scopes.length; index++)
    for (let other = index + 1; other < scopes.length; other++)
      assert(
        !contains(scopes[index]!, scopes[other]!) && !contains(scopes[other]!, scopes[index]!),
        "cache scopes have shared ownership",
      );
  assert.deepEqual(relocation.observedKeys, probeKeys);
  assert.notDeepEqual(probeKeys[0], probeKeys[1]);
  assert.deepEqual(probeKeys[1], probeKeys[2]);
  assert.deepEqual(probeKeys[0], probeKeys[3]);
}
