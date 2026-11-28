import assert from "node:assert/strict";
import path from "node:path";
import { realpathSync } from "node:fs";
import { fileImage } from "../../../../support/release/computed_event_custody.ts";
import { success } from "../../../../support/config/windows_consumer/common.ts";
import type { NativeTargetInventory } from "../../../../../npm/cli/src/native/types.ts";
import {
  command,
  consumerEnvironment,
  output,
  packedFile,
  recorder,
  writeJson,
  type PackedProducts,
} from "./common.ts";
import {
  closureSizes,
  discoveryChunks,
  loadedCliFiles,
  traceConsumer,
  type InstalledConsumer,
  type RuntimeEvent,
} from "./consumer.ts";

function nativeImages(events: readonly RuntimeEvent[]) {
  return events
    .filter((event) => event.event === "dlopen")
    .map((event) => {
      const value = event.value as { readonly filename: string };
      return fileImage(value.filename);
    });
}

/** Preserves actual ordinary outputs, lazy module ownership and the common built native image. */
export function qualifyOrdinary(
  base: InstalledConsumer,
  head: InstalledConsumer,
  products: PackedProducts,
  artifacts: string,
) {
  const hook = packedFile(
    artifacts,
    products.observers.find((entry) => entry.file.endsWith("/runtime-hook.mjs"))!,
  );
  const feature = discoveryChunks(head);
  const reports = [];
  for (const [label, args] of [
    ["version", ["--version"]],
    ["help", ["--help"]],
    ["format-help", ["fmt", "--help"]],
    ["lint-help", ["lint", "--help"]],
    ["check-help", ["check", "--help"]],
  ] as const) {
    const previous = command(
      `ordinary-base-${label}`,
      [process.execPath, base.cli, ...args],
      base.root,
    );
    const current = command(
      `ordinary-head-${label}`,
      [process.execPath, head.cli, ...args],
      head.root,
    );
    assert.equal(current.stdout, previous.stdout);
    assert.equal(current.stderr, previous.stderr);
    const observedBase = traceConsumer(base, `trace-base-${label}`, args, hook);
    const observedHead = traceConsumer(head, `trace-head-${label}`, args, hook);
    for (const observed of [observedBase, observedHead]) success(observed.packet);
    assert.equal(observedBase.packet.stdout, previous.stdout);
    assert.equal(observedHead.packet.stdout, current.stdout);
    const oldFiles = loadedCliFiles(base, observedBase.events);
    const newFiles = loadedCliFiles(head, observedHead.events);
    assert(
      !feature.some((file) => newFiles.includes(file)),
      "ordinary commands cannot load the discovery implementation",
    );
    const closureHashes = (files: readonly string[]) =>
      files
        .filter((file) => path.basename(file) !== "cli.mjs")
        .map((file) => fileImage(file).sha256)
        .sort();
    assert.deepEqual(
      closureHashes(newFiles),
      closureHashes(oldFiles),
      "ordinary dependencies remain byte-identical",
    );
    const oldImages = nativeImages(observedBase.events);
    const newImages = nativeImages(observedHead.events);
    assert(oldImages.some((image) => image.sha256 === products.nativeReceipt.sha256));
    assert(
      newImages.some(
        (image) =>
          image.path === head.nativeImage && image.sha256 === products.nativeReceipt.sha256,
      ),
    );
    assert.deepEqual(
      newImages.map((image) => image.sha256).sort(),
      oldImages.map((image) => image.sha256).sort(),
    );
    reports.push({
      label,
      base: closureSizes(oldFiles),
      head: closureSizes(newFiles),
      oldImages,
      newImages,
    });
  }
  writeJson(path.join(output, "ordinary-cli.json"), {
    base: products.base,
    source: products.source,
    noAdditionalOrdinaryImports: true,
    noAdditionalNativeImages: true,
    reports,
  });
  return hook;
}

interface RawDevice {
  readonly udid: string;
  readonly name: string;
  readonly state: string;
  readonly isAvailable: boolean;
}
interface RawRuntime {
  readonly identifier: string;
  readonly version: string;
  readonly name: string;
  readonly isAvailable: boolean;
}
const signature = (groups: Readonly<Record<string, readonly RawDevice[]>>) =>
  Object.entries(groups)
    .flatMap(([runtime, devices]) =>
      devices.map((device) => [
        runtime,
        device.udid.toUpperCase(),
        device.name,
        device.state,
        device.isAvailable,
      ]),
    )
    .sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)));

function qualifyRefusals(head: InstalledConsumer, hook: string) {
  const help = traceConsumer(head, "discovery-help", ["native", "--help"], hook, true);
  success(help.packet);
  assert(help.packet.stdout.includes("native devices"));
  assert.deepEqual(
    help.events.filter((event) => event.event === "command" || event.event === "dlopen"),
    [],
  );
  const failed = traceConsumer(
    head,
    "unavailable-sdk",
    ["native", "devices", "--json"],
    hook,
    true,
    { DEVELOPER_DIR: path.join(output, "nonexistent-developer-directory") },
  );
  assert.equal(failed.packet.status, 1);
  const refusal = JSON.parse(failed.packet.stdout) as NativeTargetInventory;
  assert.equal(refusal.available, false);
  assert.equal(refusal.diagnostics[0]?.code, "native-target-probe-failed");
  assert.deepEqual(nativeImages(failed.events), []);
  const invalid = recorder.run(
    "invalid-argument",
    [process.execPath, head.cli, "native", "devices", "--unknown", "--json"],
    head.root,
    consumerEnvironment(),
  );
  assert.equal(invalid.status, 1);
  assert.equal(JSON.parse(invalid.stdout).diagnostics[0].code, "native-target-option-invalid");
  const unsupported = traceConsumer(
    head,
    "unsupported-native-command",
    ["native", "build", "--json"],
    hook,
    true,
  );
  assert.equal(unsupported.packet.status, 1);
  assert.equal(
    JSON.parse(unsupported.packet.stdout).diagnostics[0].code,
    "native-target-command-unsupported",
  );
  assert.deepEqual(
    unsupported.events.filter((event) => event.event === "command" || event.event === "dlopen"),
    [],
  );
}

/** Cross-checks the real installed command against independent SDK queries and unchanged device state. */
export function qualifyDiscovery(head: InstalledConsumer, hook: string) {
  const toolchain = command("independent-toolchain", ["xcodebuild", "-version"]).stdout.trim();
  const sdk = command("independent-sdk", [
    "xcrun",
    "--sdk",
    "iphonesimulator",
    "--show-sdk-version",
  ]).stdout.trim();
  const rawRuntimes = JSON.parse(
    command("independent-runtimes", ["xcrun", "simctl", "list", "runtimes", "--json"]).stdout,
  ) as { readonly runtimes: readonly RawRuntime[] };
  const before = JSON.parse(
    command("devices-before", ["xcrun", "simctl", "list", "devices", "--json"]).stdout,
  ) as { readonly devices: Readonly<Record<string, readonly RawDevice[]>> };
  const observed = traceConsumer(
    head,
    "actual-discovery",
    ["native", "devices", "--json"],
    hook,
    true,
  );
  success(observed.packet);
  assert.equal(observed.packet.stderr, "");
  const inventory = JSON.parse(observed.packet.stdout) as NativeTargetInventory;
  assert.equal(inventory.format, "vize.native-target.inventory");
  assert.equal(inventory.channel, "npm-cli");
  assert.equal(inventory.available, true);
  assert.equal(inventory.host.platform, process.platform);
  assert.equal(inventory.host.architecture, process.arch);
  assert.equal(inventory.toolchain, toolchain);
  assert.deepEqual(inventory.diagnostics, []);
  assert.equal(inventory.sdkVersion, sdk);
  const ios = rawRuntimes.runtimes.filter((runtime) =>
    runtime.identifier.startsWith("com.apple.CoreSimulator.SimRuntime.iOS-"),
  );
  assert.equal(inventory.runtimes.length, ios.length);
  for (const runtime of inventory.runtimes) {
    const actual = ios.find((row) => row.identifier === runtime.identifier);
    assert(actual);
    assert.equal(runtime.name, actual.name);
    assert.equal(runtime.version, actual.version);
    assert.equal(runtime.available, actual.isAvailable);
    assert.equal(
      runtime.sdkCompatible,
      actual.version.split(".").slice(0, 2).join(".") === sdk.split(".").slice(0, 2).join("."),
    );
  }
  const rawDevices = signature(before.devices).filter((row) =>
    String(row[0]).startsWith("com.apple.CoreSimulator.SimRuntime.iOS-"),
  );
  assert.equal(inventory.devices.length, rawDevices.length);
  for (const device of inventory.devices) {
    const actual = before.devices[device.runtime]?.find(
      (row) => row.udid.toUpperCase() === device.identifier,
    );
    assert(actual);
    assert.equal(device.name, actual.name);
    assert.equal(device.state, actual.state);
    const runtime = inventory.runtimes.find((row) => row.identifier === device.runtime);
    assert.equal(device.available, actual.isAvailable && (runtime?.available ?? false));
    assert.equal(device.sdkCompatible, runtime?.sdkCompatible ?? false);
  }
  assert.deepEqual(
    nativeImages(observed.events),
    [],
    "read-only discovery cannot load a native image",
  );
  assert.equal(observed.events.filter((event) => event.event === "command").length, 4);
  const loaded = loadedCliFiles(head, observed.events);
  assert(discoveryChunks(head).some((file) => loaded.includes(file)));
  qualifyRefusals(head, hook);
  const after = JSON.parse(
    command("devices-after", ["xcrun", "simctl", "list", "devices", "--json"]).stdout,
  ) as { readonly devices: Readonly<Record<string, readonly RawDevice[]>> };
  assert.deepEqual(
    signature(after.devices),
    signature(before.devices),
    "discovery cannot mutate device inventory or state",
  );
  writeJson(path.join(output, "installed-discovery.json"), {
    inventory,
    nativeImagesLoaded: 0,
    readOnlyCommands: 4,
    before: signature(before.devices),
    after: signature(after.devices),
    installedCli: fileImage(realpathSync(head.cli)),
  });
}
