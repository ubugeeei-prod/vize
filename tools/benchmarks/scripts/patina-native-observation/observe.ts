import assert from "node:assert/strict";
import { createReadStream, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { join } from "node:path";
import { type Built } from "./build.ts";
import {
  coordinates,
  counts,
  expectedNames,
  inputKey,
  inputs,
  lanes,
  sampleCount,
  tripletOrder,
  validatePacketCounts,
  type Arm,
} from "./plan-v2.ts";
import { retainHistoricalCoverage } from "./coverage-v2.ts";
import { hash, logged, readJson, text, write } from "./shared.ts";
import { loggedResource } from "./owned-resource.ts";

type Counts = { files: number; errors: number; warnings: number; findings: number };
type Packet = Counts & { path: string; sha256: string };

export async function packetInventory(file: string): Promise<Packet> {
  const counts = { files: 0, errors: 0, warnings: 0, findings: 0 };
  const rows = createInterface({ input: createReadStream(file), crlfDelay: Infinity });
  for await (const line of rows) {
    const row = JSON.parse(line);
    assert.equal(typeof row.packet, "string");
    assert.match(row.packet, /^LintResult \{/u, "not a complete Debug result");
    assert.match(row.packet, /filename: "/u);
    assert.match(row.packet, /diagnostics: \[/u);
    assert.match(row.packet, /error_count: \d+, warning_count: \d+ \}$/u);
    if (row.findings > 0)
      for (const field of [
        "rule_name",
        "severity",
        "message",
        "start",
        "end",
        "help",
        "labels",
        "fix",
      ])
        assert.ok(row.packet.includes(`${field}: `), `complete diagnostic omitted ${field}`);
    assert.doesNotMatch(
      row.packet,
      /rule_name: "parser\//u,
      "operational refusal cannot certify a lint workload",
    );
    for (const key of ["errors", "warnings", "findings"] as const) {
      assert.ok(Number.isSafeInteger(row[key]) && row[key] >= 0, `invalid packet ${key}`);
      counts[key] += row[key];
    }
    assert.equal(row.findings, row.errors + row.warnings);
    counts.files++;
  }
  assert.ok(counts.files > 0);
  return { ...counts, path: file, sha256: await hash(file) };
}

function identity(packet: any, built: Built, instrumented: boolean) {
  assert.equal(packet.schema, "vize.patina.native-observer.v2");
  assert.equal(packet.source, built.source);
  assert.equal(packet.driver_sha256, built.driverHash);
  assert.equal(packet.heap_instrumented, instrumented);
  assert.equal(packet.allocator, "std::alloc::System");
  assert.equal(packet.locale, "en");
  assert.equal(packet.help, "full");
  assert.ok(Number.isSafeInteger(packet.process_id) && packet.process_id > 0);
}

function callbacks(packet: any[], arm: Arm) {
  const names = packet
    .map((callback): string => {
      assert.equal(typeof callback.name, "string");
      return callback.name;
    })
    .sort();
  assert.equal(names.length, new Set(names).size, "duplicate actual callbacks");
  assert.ok(names.length > 0, "empty actual registered workload");
  const expected = expectedNames(arm.family);
  if (expected) assert.deepEqual(names, [...expected].sort());
  if (arm.route.startsWith("native-sfc")) {
    for (const callback of packet) {
      assert.equal(callback.sfc_template_native, true, "missing actual original-SFC callback");
      assert.equal(callback.native, false, "SFC custody must not invent a bare-template callback");
      assert.equal(callback.sfc_attribute_profile, "StaticOnly");
      assert.equal(callback.sfc_text_profile, "LiteralText");
    }
  } else if (arm.route.startsWith("native")) {
    for (const callback of packet) {
      assert.equal(callback.native, true, "native entry cannot borrow a compatibility callback");
      assert.ok(["StaticOnly", "Bindings", "Events"].includes(callback.attribute_profile));
      assert.ok(
        ["Strict", "ClosedSelect", "ClosedSelectAndTextarea"].includes(callback.owner_profile),
      );
    }
  }
}

export async function observe(out: string, base: Built, head: Built) {
  assert.ok(base.resource, "missing the one external resource observer");
  const resourceObserver = base.resource;
  const builds = { base, head };
  const inputFiles = new Map<string, string>(),
    packets = new Map<string, Packet>(),
    audits = new Map<string, string>();
  const callbackPackets = new Map<string, unknown>();
  const input = (arm: Arm, count: number) => {
    const key = `${inputKey(arm)}-${count}`;
    if (!inputFiles.has(key)) {
      const file = join(out, "inputs", `${key}.jsonl`);
      mkdirSync(join(out, "inputs"), { recursive: true });
      writeFileSync(file, inputs(arm, count), { flag: "wx" });
      inputFiles.set(key, file);
    }
    return inputFiles.get(key)!;
  };
  const key = (arm: Arm, count: number) => `${arm.side}-${arm.family}-${arm.route}-${count}`;
  const getPacket = async (arm: Arm, count: number, heap = false) => {
    const id = `${key(arm, count)}${heap ? "-heap" : ""}`;
    if (!packets.has(id)) {
      const built = builds[arm.side],
        prefix = join(out, "packets", id);
      logged(
        heap ? built.heap : built.normal,
        ["packet", arm.family, arm.route, input(arm, count)],
        prefix,
      );
      const packet = await packetInventory(`${prefix}.stdout`);
      assert.equal(packet.files, count);
      if (arm.family !== "default")
        assert.ok(packet.findings > 0, "positive native/configured witness became empty");
      packets.set(id, packet);
    }
    return packets.get(id)!;
  };

  for (const built of [base, head]) {
    for (const [binary, heap] of [
      [built.normal, false],
      [built.heap, true],
    ] as const)
      identity(JSON.parse(text(binary, ["identity"])), built, heap);
  }
  for (const lane of lanes)
    for (const arm of [lane.base, lane.head]) {
      const id = `${arm.side}-${arm.family}-${arm.route}`,
        prefix = join(out, "callbacks", id);
      if (!existsSync(`${prefix}.stdout`)) {
        logged(builds[arm.side].normal, ["audit", arm.family, arm.route, input(arm, 1)], prefix);
        const audit = readJson(`${prefix}.stdout`);
        identity(audit, builds[arm.side], false);
        callbacks(audit.callbacks, arm);
        const auditKey = `${arm.side}-${arm.family}`;
        assert.equal(typeof audit.callback_digest, "string");
        if (audits.has(auditKey)) assert.equal(audit.callback_digest, audits.get(auditKey));
        audits.set(auditKey, audit.callback_digest);
        if (callbackPackets.has(auditKey))
          assert.deepEqual(audit.callbacks, callbackPackets.get(auditKey));
        callbackPackets.set(auditKey, audit.callbacks);
      }
    }
  for (const family of [
    "default",
    "old-native",
    "old-bare",
    "sfc-slots",
    "attribute-pair",
  ] as const) {
    assert.equal(
      audits.get(`base-${family}`),
      audits.get(`head-${family}`),
      "existing actual registry changed",
    );
    assert.deepEqual(callbackPackets.get(`base-${family}`), callbackPackets.get(`head-${family}`));
  }
  // Baseline's absent new capability is a refusal control, never a timed empty arm.
  const missing: Arm = { side: "base", family: "configured", route: "native" };
  const refused = join(out, "controls/base-configured-native-refusal");
  logged(base.normal, ["refusal", missing.family, missing.route, input(missing, 1)], refused);
  const refusal = readJson(`${refused}.stdout`);
  identity(refusal.identity, base, false);
  assert.match(
    refusal.refusal,
    /^UnprovidedRule \{ rule: "vue\/no-restricted-(?:html-elements|static-attribute)" \}$/u,
  );
  const wrongOwner = [
    {
      family: "old-native",
      route: "native",
      inputFamily: "old-native",
      inputRoute: "template",
      rule: "vue/no-deprecated-slot-attribute",
    },
    {
      family: "old-native",
      route: "native-reused",
      inputFamily: "old-native",
      inputRoute: "template",
      rule: "vue/no-deprecated-slot-attribute",
    },
    {
      family: "sfc-slots",
      route: "native",
      inputFamily: "sfc-slots",
      inputRoute: "sfc",
      rule: "vue/no-deprecated-slot-attribute",
    },
    {
      family: "sfc-slots",
      route: "native-reused",
      inputFamily: "sfc-slots",
      inputRoute: "sfc",
      rule: "vue/no-deprecated-slot-attribute",
    },
    {
      family: "old-bare",
      route: "native-sfc",
      inputFamily: "sfc-slots",
      inputRoute: "sfc",
      rule: "a11y/form-control-has-label",
    },
    {
      family: "old-bare",
      route: "native-sfc-reused",
      inputFamily: "sfc-slots",
      inputRoute: "sfc",
      rule: "a11y/form-control-has-label",
    },
  ] as const;
  for (const built of [base, head]) {
    for (const control of wrongOwner) {
      const prefix = join(out, "controls", `${built.side}-${control.family}-${control.route}`);
      const file = input(
        { side: built.side, family: control.inputFamily, route: control.inputRoute },
        1,
      );
      logged(built.normal, ["refusal", control.family, control.route, file], prefix);
      const packet = readJson(`${prefix}.stdout`);
      identity(packet.identity, built, false);
      assert.equal(packet.refusal, `UnprovidedRule { rule: "${control.rule}" }`);
      assert.equal(packet.files_read, 1);
      assert.equal(packet.files_attempted, 1);
    }
  }

  // Every complete packet and every instrumented packet qualifies before ANY timing.
  for (const lane of lanes)
    for (const count of counts) {
      const a = await getPacket(lane.base, count),
        b = await getPacket(lane.head, count);
      assert.equal(a.sha256, b.sha256, `complete packet mismatch: ${lane.id}/${count}`);
      for (const arm of [lane.base, lane.head])
        assert.equal(
          (await getPacket(arm, count, true)).sha256,
          a.sha256,
          "heap observer changed a complete result",
        );
    }
  for (const side of ["base", "head"] as const)
    for (const family of ["old-bare", "attribute-pair"] as const)
      for (const count of counts)
        for (const route of ["native", "native-reused"] as const)
          assert.equal(
            (await getPacket({ side, family, route }, count)).sha256,
            (await getPacket({ side, family, route: "template" }, count)).sha256,
            "existing native result differs from the original compatibility entry",
          );
  for (const side of ["base", "head"] as const)
    for (const count of counts)
      for (const route of ["native-sfc", "native-sfc-reused"] as const)
        assert.equal(
          (await getPacket({ side, family: "sfc-slots", route }, count)).sha256,
          (await getPacket({ side, family: "sfc-slots", route: "sfc" }, count)).sha256,
          "original-SFC native result differs from its original compatibility entry",
        );
  await retainHistoricalCoverage(out, inputFiles, { base: base.source, head: head.source });
  write(join(out, "qualified-packets.json"), {
    schema: "vize.patina.complete-packets.v1",
    packets: Object.fromEntries(packets),
    inputs: Object.fromEntries(
      await Promise.all(
        [...inputFiles].map(async ([key, file]) => [key, { file, sha256: await hash(file) }]),
      ),
    ),
    default_native_credit: false,
    issue_completion_credit: false,
  });

  const rows: any[] = [];
  for (const coordinate of coordinates) {
    const { lane, count, phase } = coordinate,
      id = `${lane.id}-${phase}-${count}`;
    const expected = await getPacket(lane.base, count);
    const run = async (arm: Arm, label: string, heap = false) => {
      const built = builds[arm.side],
        prefix = join(out, "raw", id, label),
        mode = `${heap ? "heap-" : ""}${phase}`;
      mkdirSync(join(out, "raw", id), { recursive: true });
      const execution = await loggedResource(
        resourceObserver,
        [
          `${prefix}.resource.json`,
          `${prefix}.stdout`,
          `${prefix}.stderr`,
          "observe",
          heap ? built.heap : built.normal,
          mode,
          arm.family,
          arm.route,
          input(arm, count),
        ],
        `${prefix}.observer`,
        { driverHash: built.driverHash, dependencySource: base.source },
        { timeout: 600_000 },
      );
      const resource = readJson(`${prefix}.resource.json`),
        packet = readJson(`${prefix}.stdout`);
      assert.equal(resource.returncode, 0);
      assert.equal(resource.launch_error, null);
      assert.equal(resource.schema, "vize.patina.child-resource.v1");
      assert.equal(resource.signal, null);
      assert.equal(resource.observer, "rust-libc-getrusage");
      assert.equal(resource.observer_pid, execution.pid);
      assert.equal(resource.process_group_id, execution.pid);
      assert.equal(resource.session_id, execution.pid);
      assert.equal(resource.parent_pid, process.pid);
      assert.equal(resource.nonce, execution.nonce);
      assert.equal(resource.driver_sha256, built.driverHash);
      assert.equal(resource.dependency_source, base.source);
      assert.equal(resource.platform, "linux");
      assert.equal(resource.before.ru_maxrss, "0");
      assert.equal(Object.keys(resource.before).length, 16);
      for (const value of Object.values(resource.before))
        assert.equal(Number(value), 0, "resource observer has prior reaped children");
      assert.deepEqual(resource.command, [
        heap ? built.heap : built.normal,
        mode,
        arm.family,
        arm.route,
        input(arm, count),
      ]);
      assert.notEqual(resource.observer_pid, resource.child_pid);
      assert.ok(
        BigInt(resource.cpu_user_us) + BigInt(resource.cpu_system_us) > 0n,
        "zero CPU observation",
      );
      assert.ok(BigInt(resource.cpu_user_us) >= 0n && BigInt(resource.cpu_system_us) >= 0n);
      assert.ok(BigInt(resource.rss_kib) > 0n, "zero RSS observation");
      identity(packet.identity, built, heap);
      assert.equal(packet.identity.process_id, resource.child_pid);
      assert.equal(
        packet.callback_digest,
        audits.get(`${arm.side}-${arm.family}`),
        "actual sample instance changed",
      );
      validatePacketCounts(packet, expected);
      assert.equal(packet.native_successes, arm.route.startsWith("native") ? count : 0);
      assert.equal(packet.compatibility_calls, arm.route.startsWith("native") ? 0 : count);
      assert.equal(packet.warmup_files, phase === "warm" ? 1 : 0);
      if (heap) {
        assert.match(packet.heap, /^AllocationSnapshot \{/u);
        assert.match(packet.heap, /alloc_failures: 0, alloc_zeroed_failures: 0/u);
        assert.match(packet.heap, /realloc_failures: 0/u);
        assert.doesNotMatch(
          packet.heap,
          /alloc_calls: 0, alloc_zeroed_calls: 0, alloc_failures: 0, alloc_zeroed_failures: 0, alloc_bytes: 0/u,
          "uninstalled/zero heap observer",
        );
      } else assert.equal(packet.heap, null);
      return { label, arm, prefix, packet, resource };
    };
    const triplets = [];
    for (let sample = 0; sample < sampleCount; sample++) {
      const samples: Record<string, unknown> = {};
      for (const label of tripletOrder(sample))
        samples[label] = await run(label === "head" ? lane.head : lane.base, `${sample}-${label}`);
      triplets.push(samples);
    }
    // Heap has its own process and binary; these durations never enter latency rankings.
    const heap = [
      await run(lane.base, "heap-base1", true),
      await run(lane.head, "heap-head", true),
      await run(lane.base, "heap-base2", true),
    ];
    assert.equal(
      heap[0]!.packet.heap,
      heap[2]!.packet.heap,
      "baseline heap A/A did not repeat exactly",
    );
    rows.push({ id, lane, phase, count, triplets, heap });
    write(join(out, "rows", `${id}.json`), rows.at(-1));
  }
  for (const built of [base, head]) {
    assert.equal(await hash(built.normal), built.normalHash, "timed binary changed");
    assert.equal(await hash(built.heap), built.heapHash, "heap binary changed");
    if (built.resource)
      assert.equal(
        await hash(built.resource),
        readJson(built.receipt).resource.sha256,
        "resource observer changed",
      );
  }
  return rows;
}
