import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { runNativeTargetCli } from "../src/native/cli.ts";
import { discoverNativeTargets, type NativeTargetProbe } from "../src/native/inventory.ts";
import { parseNativeDevices, parseNativeRuntimes } from "../src/native/parse.ts";
import { NativeTargetError } from "../src/native/types.ts";

const runtimeId = "com.apple.CoreSimulator.SimRuntime.iOS-18-5";
const oldRuntimeId = "com.apple.CoreSimulator.SimRuntime.iOS-14-0";
const removedRuntimeId = "com.apple.CoreSimulator.SimRuntime.iOS-15-5";
const udid = "A1B2C3D4-0000-4000-8000-000000000001";
const staleUdid = "A1B2C3D4-0000-4000-8000-000000000002";
const current = { identifier: runtimeId, name: "iOS 18.5", version: "18.5", isAvailable: true };
const legacy = {
  identifier: oldRuntimeId,
  name: "iOS 14.0",
  version: "14.0.1",
  isAvailable: false,
};
const device = { udid, name: "iPhone 16 Pro", state: "Shutdown", isAvailable: true };
const runtimes = JSON.stringify({ runtimes: [legacy, current] });
const devices = JSON.stringify({
  devices: {
    [runtimeId]: [device],
    [removedRuntimeId]: [{ ...device, udid: staleUdid, isAvailable: false }],
  },
});

const expectedCommands = [
  ["xcodebuild", ["-version"]],
  ["xcrun", ["--sdk", "iphonesimulator", "--show-sdk-version"]],
  ["xcrun", ["simctl", "list", "runtimes", "--json"]],
  ["xcrun", ["simctl", "list", "devices", "--json"]],
] as const;

function fixture(
  overrides: {
    readonly toolchain?: string;
    readonly sdk?: string;
    readonly runtimes?: string;
    readonly devices?: string;
    readonly failure?: number;
  } = {},
) {
  const calls: { readonly program: string; readonly args: readonly string[] }[] = [];
  const responses = [
    overrides.toolchain ?? "Xcode 16.4\nBuild version 16F6",
    overrides.sdk ?? "18.5",
    overrides.runtimes ?? runtimes,
    overrides.devices ?? devices,
  ];
  const probe: NativeTargetProbe = (program, args) => {
    const index = calls.length;
    calls.push({ program, args: [...args] });
    assert.deepEqual([program, args], expectedCommands[index]);
    if (index === overrides.failure)
      throw new NativeTargetError("native-target-probe-failed", "fixture unavailable tool");
    const result = responses[index];
    assert.notEqual(result, undefined);
    return result!;
  };
  return { calls, probe, options: { platform: "darwin", architecture: "arm64", probe } };
}

test("discovery preserves installed, patch-version and removed-runtime device metadata", () => {
  const input = fixture();
  const result = discoverNativeTargets(input.options);
  assert.equal(result.available, true);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.host, { platform: "darwin", architecture: "arm64" });
  assert.equal(result.sdkVersion, "18.5");
  assert.deepEqual(
    result.runtimes.map(({ identifier, version, sdkCompatible }) => ({
      identifier,
      version,
      sdkCompatible,
    })),
    [
      { identifier: oldRuntimeId, version: "14.0.1", sdkCompatible: false },
      { identifier: runtimeId, version: "18.5", sdkCompatible: true },
    ],
  );
  assert.deepEqual(result.devices, [
    {
      identifier: udid,
      name: "iPhone 16 Pro",
      state: "Shutdown",
      runtime: runtimeId,
      available: true,
      sdkCompatible: true,
    },
    {
      identifier: staleUdid,
      name: "iPhone 16 Pro",
      state: "Shutdown",
      runtime: removedRuntimeId,
      available: false,
      sdkCompatible: false,
    },
  ]);
  assert.deepEqual(
    input.calls.map(({ program, args }) => [program, args]),
    expectedCommands,
  );
});

test("unsupported hosts fail before invoking any tool", () => {
  for (const platform of ["linux", "win32", "freebsd"]) {
    const input = fixture();
    const result = discoverNativeTargets({ ...input.options, platform });
    assert.equal(result.available, false);
    assert.equal(result.diagnostics[0]?.code, "native-target-host-unsupported");
    assert.deepEqual(input.calls, []);
  }
});

test("every probe failure stops discovery with one explicit diagnostic", () => {
  for (let failure = 0; failure < expectedCommands.length; failure++) {
    const input = fixture({ failure });
    const result = discoverNativeTargets(input.options);
    assert.equal(result.available, false);
    assert.deepEqual(result.devices, []);
    assert.deepEqual(result.runtimes, []);
    assert.equal(result.diagnostics.length, 1);
    assert.equal(result.diagnostics[0]?.code, "native-target-probe-failed");
    assert.equal(input.calls.length, failure + 1);
  }
});

test("missing compatible runtime and device inventories cannot report readiness", () => {
  for (const [changes, code] of [
    [
      { runtimes: JSON.stringify({ runtimes: [legacy] }), devices: '{"devices":{}}' },
      "native-target-runtime-unavailable",
    ],
    [{ devices: '{"devices":{}}' }, "native-target-device-unavailable"],
  ] as const) {
    const input = fixture(changes);
    const result = discoverNativeTargets(input.options);
    assert.equal(result.available, false);
    assert.equal(result.diagnostics[0]?.code, code);
  }
});

test("malformed toolchain and SDK versions refuse before later probes", () => {
  for (const [changes, calls] of [
    [{ toolchain: "license agreement required" }, 1],
    [{ toolchain: "Xcode 16.4\u0000\nBuild version 16F6" }, 1],
    [{ sdk: "18.5 extra" }, 2],
  ] as const) {
    const input = fixture(changes);
    const result = discoverNativeTargets(input.options);
    assert.equal(result.available, false);
    assert.equal(result.diagnostics[0]?.code, "native-target-response-invalid");
    assert.equal(input.calls.length, calls);
  }
});

test("runtime parsing rejects malformed JSON, fields, identity disagreement and duplicates", () => {
  for (const source of [
    "{",
    "null",
    "[]",
    '{"runtimes":{}}',
    JSON.stringify({ runtimes: [current, current] }),
    JSON.stringify({ runtimes: [{ ...current, isAvailable: "true" }] }),
    JSON.stringify({ runtimes: [{ ...current, version: "18.6" }] }),
    JSON.stringify({ runtimes: [{ ...current, name: "iOS\n18.5" }] }),
    JSON.stringify({ runtimes: [{ ...current, name: "" }] }),
    JSON.stringify({ runtimes: [{ ...current, version: "18.5:other" }] }),
  ])
    assert.throws(() => parseNativeRuntimes(source, "18.5"), NativeTargetError);
  assert.throws(() => parseNativeRuntimes(runtimes, "18.5 extra"), NativeTargetError);
});

test("simulator parsing rejects invalid identities, duplicate ownership and invalid fields", () => {
  const installed = parseNativeRuntimes(runtimes, "18.5");
  const { name: _name, ...missingName } = device;
  const { state: _state, ...missingState } = device;
  for (const source of [
    "{",
    "null",
    '{"devices":[]}',
    JSON.stringify({ devices: { [runtimeId]: {} } }),
    JSON.stringify({ devices: { [runtimeId]: [{ ...device, udid: "not-a-uuid" }] } }),
    JSON.stringify({ devices: { [runtimeId]: [{ ...device, isAvailable: 1 }] } }),
    JSON.stringify({ devices: { [runtimeId]: [{ ...device, state: "Booted\u0000" }] } }),
    JSON.stringify({ devices: { [runtimeId]: [missingName] } }),
    JSON.stringify({ devices: { [runtimeId]: [missingState] } }),
    JSON.stringify({ devices: { [removedRuntimeId]: [device] } }),
    JSON.stringify({
      devices: {
        [runtimeId]: [device],
        [removedRuntimeId]: [{ ...device, udid: udid.toLowerCase(), isAvailable: false }],
      },
    }),
  ])
    assert.throws(() => parseNativeDevices(source, installed), NativeTargetError);
});

test("malformed tool output produces a failed inventory rather than partial success", () => {
  const input = fixture({
    runtimes:
      '{"runtimes":[{"identifier":"com.apple.CoreSimulator.SimRuntime.iOS-18-5","isAvailable":"true"}]}',
  });
  const result = discoverNativeTargets(input.options);
  assert.equal(result.available, false);
  assert.equal(result.diagnostics[0]?.code, "native-target-response-invalid");
  assert.deepEqual(result.runtimes, []);
  assert.deepEqual(result.devices, []);
  assert.equal(input.calls.length, 3);
});

test("CLI JSON is one versioned packet and unsupported hosts return a failing status", () => {
  for (const platform of ["darwin", "linux"]) {
    const input = fixture();
    const stdout: string[] = [];
    const stderr: string[] = [];
    const status = runNativeTargetCli(
      ["devices", "--json"],
      { write: (line) => stdout.push(line), error: (line) => stderr.push(line) },
      { ...input.options, platform },
    );
    assert.equal(status, platform === "darwin" ? 0 : 1);
    assert.equal(stdout.length, 1);
    assert.deepEqual(stderr, []);
    const packet = JSON.parse(stdout[0]!);
    assert.equal(packet.format, "vize.native-target.inventory");
    assert.equal(packet.formatVersion, 1);
    assert.equal(packet.channel, "npm-cli");
    assert.equal(packet.available, platform === "darwin");
  }
});

test("each CLI probe failure retains one diagnostic packet and stops execution", () => {
  for (let failure = 0; failure < expectedCommands.length; failure++) {
    const input = fixture({ failure });
    const stdout: string[] = [];
    const stderr: string[] = [];
    assert.equal(
      runNativeTargetCli(
        ["devices", "--json"],
        { write: (line) => stdout.push(line), error: (line) => stderr.push(line) },
        input.options,
      ),
      1,
    );
    assert.equal(stdout.length, 1);
    assert.equal(JSON.parse(stdout[0]!).diagnostics[0].code, "native-target-probe-failed");
    assert.deepEqual(stderr, []);
    assert.equal(input.calls.length, failure + 1);
  }
});

test("help and invalid CLI arguments never run discovery probes", () => {
  for (const args of [
    [],
    ["--help"],
    ["devices", "--help"],
    ["launch", "--json"],
    ["devices", "--unknown", "--json"],
    ["devices", "--json", "--json"],
  ]) {
    const input = fixture();
    const stdout: string[] = [];
    const stderr: string[] = [];
    const status = runNativeTargetCli(
      args,
      { write: (line) => stdout.push(line), error: (line) => stderr.push(line) },
      input.options,
    );
    assert.equal(status, args.includes("--json") ? 1 : 0);
    assert.deepEqual(input.calls, []);
    if (args.includes("--json")) {
      assert.equal(stdout.length, 1);
      assert.equal(JSON.parse(stdout[0]!).available, false);
      assert.deepEqual(stderr, []);
    } else assert.match(stdout.join("\n"), /vize native devices/);
  }
});
