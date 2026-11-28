import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { captureNativeDiagnostics } from "../../../../../npm/native-host-fixture/scripts/native-diagnostics.ts";
import {
  simulatorWebKitOverlay,
  type SimulatorOverlayRuntime,
} from "../../../../../npm/native-host-fixture/scripts/simulator-overlay.ts";
import {
  createNativeRefreshFixture,
  runNativeRefreshInteractions,
  type NativeRefreshFixture,
} from "./refresh.ts";

import { consumer as packageRoot, json, output, source, type Products } from "./common.ts";
import { fileImage } from "../../../../support/release/computed_event_custody.ts";
const ios = path.join(packageRoot, "ios");

const maximumCommandMilliseconds = 10 * 60 * 1000;

function command(
  program: string,
  args: readonly string[],
  log?: string,
  environment?: NodeJS.ProcessEnv,
): string {
  if (log)
    console.log(
      JSON.stringify({ event: "native-qualification-phase", phase: log, state: "started" }),
    );
  const result = spawnSync(program, args, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    timeout: maximumCommandMilliseconds,
    ...(environment === undefined ? {} : { env: environment }),
  });
  const text = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  if (log) writeFileSync(path.join(output, log), text);
  if (result.error || result.status !== 0)
    throw new Error(
      `Native host qualification failed in ${program}: ${result.error?.message ?? text.slice(-12000)}`,
    );
  if (log)
    console.log(
      JSON.stringify({ event: "native-qualification-phase", phase: log, state: "passed" }),
    );
  return result.stdout.trim();
}

interface NativeTestSummary {
  readonly result: string;
  readonly totalTestCount: number;
  readonly passedTests: number;
  readonly failedTests: number;
  readonly skippedTests: number;
  readonly expectedFailures: number;
}

function nativeTestSummary(bundle: string, expected: number, name: string): NativeTestSummary {
  const summary = JSON.parse(
    command("xcrun", [
      "xcresulttool",
      "get",
      "test-results",
      "summary",
      "--path",
      bundle,
      "--compact",
    ]),
  ) as NativeTestSummary;
  writeFileSync(path.join(output, name), `${JSON.stringify(summary, null, 2)}\n`);
  if (
    summary.result !== "Passed" ||
    summary.totalTestCount !== expected ||
    summary.passedTests !== expected ||
    summary.failedTests !== 0 ||
    summary.skippedTests !== 0 ||
    summary.expectedFailures !== 0
  ) {
    throw new Error(`Native qualification requires ${expected} passing UI cases without skips.`);
  }
  return summary;
}

function nativeTestArguments(
  configuration: "Debug" | "Release",
  device: string,
  derived: string,
  resultBundle: string,
): string[] {
  return [
    "test",
    "-project",
    path.join(ios, "VizeNativeRuntimeConsumer.xcodeproj"),
    "-scheme",
    "VizeNativeRuntimeConsumer",
    "-configuration",
    configuration,
    "-destination",
    `platform=iOS Simulator,id=${device}`,
    "-derivedDataPath",
    derived,
    "-resultBundlePath",
    resultBundle,
    "CODE_SIGNING_ALLOWED=NO",
    "-parallel-testing-enabled",
    "NO",
  ];
}

function totalBytes(directory: string): number {
  return readdirSync(directory, { withFileTypes: true }).reduce((sum, entry) => {
    const file = path.join(directory, entry.name);
    return sum + (entry.isDirectory() ? totalBytes(file) : statSync(file).size);
  }, 0);
}

interface ApplicationBuild {
  readonly format: string;
  readonly formatVersion: number;
  readonly source: string;
  readonly trackedSourceClean: boolean;
  readonly compilerSourceVerified: boolean;
  readonly compilerSha256: string;
  readonly compilerBuildToken: string;
  readonly sha256: string;
}

function currentSource(): string {
  return source();
}

function verifiedApplication(): ApplicationBuild {
  const products = json<Products>(path.join(output, "products.json"));
  const application = json<{
    sha256: string;
    compilerBuildToken: string;
    loadedNativeImage: string;
  }>(path.join(packageRoot, "application-build.json"));
  if (
    currentSource() !== products.source ||
    application.compilerBuildToken !== products.native.nativeBuildToken ||
    fileImage(application.loadedNativeImage).sha256 !== products.native.sha256 ||
    fileImage(path.join(ios, "Resources/application.js")).sha256 !== application.sha256
  )
    throw new Error(
      "The installed application must match the exact admitted source compiler and output.",
    );
  return {
    format: "vize.native-runtime.application-build",
    formatVersion: 1,
    source: products.source,
    trackedSourceClean: true,
    compilerSourceVerified: true,
    compilerSha256: products.native.sha256,
    compilerBuildToken: application.compilerBuildToken,
    sha256: application.sha256,
  };
}

const applicationBuild = verifiedApplication();

interface Runtime extends SimulatorOverlayRuntime {
  readonly supportedDeviceTypes?: readonly { readonly identifier: string; readonly name: string }[];
}
interface Device {
  readonly udid: string;
  readonly name: string;
  readonly isAvailable: boolean;
  readonly deviceTypeIdentifier?: string;
}
const sdk = command("xcrun", ["--sdk", "iphonesimulator", "--show-sdk-version"]);
const runtimeList = JSON.parse(command("xcrun", ["simctl", "list", "runtimes", "--json"])) as {
  readonly runtimes: Runtime[];
};
const selectedRuntime = runtimeList.runtimes.find(
  ({ identifier, version, isAvailable }) =>
    isAvailable &&
    identifier.startsWith("com.apple.CoreSimulator.SimRuntime.iOS-") &&
    version.split(".").slice(0, 2).join(".") === sdk.split(".").slice(0, 2).join("."),
);
if (!selectedRuntime)
  throw new Error("The first native host needs a simulator runtime matching the selected SDK.");
const webKitOverlay = simulatorWebKitOverlay(
  selectedRuntime,
  sdk,
  (file) => statSync(file, { throwIfNoEntry: false })?.isFile() === true,
);
writeFileSync(
  path.join(output, "simulator-webkit-overlay.log"),
  `${JSON.stringify({ sdk, runtime: selectedRuntime.identifier, overlay: webKitOverlay }, null, 2)}\n`,
);
const simulatorEnvironment: NodeJS.ProcessEnv = {
  ...process.env,
  TEST_RUNNER_VIZE_NATIVE_WEBKIT_OVERLAY_PATH: webKitOverlay?.directory ?? "",
};
const discovered = JSON.parse(
  command("xcrun", ["simctl", "list", "devices", "available", "--json"]),
) as { readonly devices: Readonly<Record<string, readonly Device[]>> };
const deviceTypes = JSON.parse(command("xcrun", ["simctl", "list", "devicetypes", "--json"])) as {
  readonly devicetypes: readonly { readonly name: string; readonly identifier: string }[];
};
const candidates = new Map<string, string>();
for (const device of discovered.devices[selectedRuntime.identifier] ?? []) {
  if (!device.isAvailable || !device.name.startsWith("iPhone")) continue;
  const type =
    device.deviceTypeIdentifier ??
    deviceTypes.devicetypes.find(({ name }) => name === device.name)?.identifier;
  if (type) candidates.set(type, device.name);
}
for (const type of [...(selectedRuntime.supportedDeviceTypes ?? []), ...deviceTypes.devicetypes]) {
  if (type.name.startsWith("iPhone") && !candidates.has(type.identifier))
    candidates.set(type.identifier, type.name);
}

const packetResults = path.join(output, "packet-tests.xml");
command(
  "swift",
  [
    "test",
    "--package-path",
    path.join(packageRoot, "node_modules/@vizejs/native-runtime/ios"),
    "--scratch-path",
    path.join(output, "swift-build"),
    "--disable-swift-testing",
    "--parallel",
    "--num-workers",
    "1",
    "--xunit-output",
    packetResults,
  ],
  "packet-tests.log",
);
const packets = readFileSync(packetResults, "utf8");
const packetTestCount = [...packets.matchAll(/<testcase\b/g)].length;
if (packetTestCount !== 19 || /<(?:failure|error|skipped)\b/.test(packets)) {
  throw new Error(
    "Native packet qualification requires nineteen passing XCTest cases without skips.",
  );
}
let ownedDevice = "";
let selectedDeviceName = "";
const refusedTypes: { readonly identifier: string; readonly message: string }[] = [];
let cleanupFailed = false;
let qualificationPassed = false;
const qualificationStarted = Date.now();
let refreshFixture: NativeRefreshFixture | undefined;
try {
  for (const [identifier, name] of candidates) {
    const result = spawnSync(
      "xcrun",
      [
        "simctl",
        "create",
        `Vize First Host ${path.basename(output)}`,
        identifier,
        selectedRuntime.identifier,
      ],
      { encoding: "utf8" },
    );
    if (!result.error && result.status === 0) {
      const created = result.stdout.trim();
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(created))
        throw new Error("The simulator create command did not return an owned device identifier.");
      ownedDevice = created;
      selectedDeviceName = name;
      break;
    }
    refusedTypes.push({ identifier, message: result.error?.message ?? result.stderr.trim() });
  }
  writeFileSync(
    path.join(output, "device-types.log"),
    `${JSON.stringify(refusedTypes, null, 2)}\n`,
  );
  if (ownedDevice === "")
    throw new Error("The selected native SDK has no available compatible phone type.");
  command("xcrun", ["simctl", "bootstatus", ownedDevice, "-b"], "simulator-boot.log");
  const derived = path.join(output, "DerivedData");
  const resultBundle = path.join(output, "interaction.xcresult");
  refreshFixture = await createNativeRefreshFixture();
  await runNativeRefreshInteractions(
    nativeTestArguments("Debug", ownedDevice, derived, resultBundle),
    output,
    refreshFixture,
    simulatorEnvironment,
  );
  const interaction = nativeTestSummary(resultBundle, 3, "interaction-summary.json");
  const releaseResult = path.join(output, "release-refusal.xcresult");
  command(
    "xcodebuild",
    [
      ...nativeTestArguments("Release", ownedDevice, derived, releaseResult),
      "-only-testing:VizeNativeRuntimeConsumerUITests/NativeHostInteractionTests/testReleaseDevelopmentOptionIsRefused",
    ],
    "release-refusal-tests.log",
    simulatorEnvironment,
  );
  const release = nativeTestSummary(releaseResult, 1, "release-interaction-summary.json");
  const application = path.join(
    derived,
    "Build/Products/Debug-iphonesimulator/VizeNativeRuntimeConsumer.app",
  );
  const bytes = totalBytes(application);
  const releaseApplication = path.join(
    derived,
    "Build/Products/Release-iphonesimulator/VizeNativeRuntimeConsumer.app",
  );
  const releaseBytes = totalBytes(releaseApplication);
  const maximumBytes = 5 * 1024 * 1024;
  if (bytes > maximumBytes || releaseBytes > maximumBytes)
    throw new Error("The first native host application exceeds its binary contribution budget.");
  if (currentSource() !== applicationBuild.source) {
    throw new Error("The native qualification source changed during the run.");
  }
  const finalBuild = verifiedApplication();
  const testedHash = createHash("sha256")
    .update(readFileSync(path.join(application, "application.js")))
    .digest("hex");
  if (
    finalBuild.sha256 !== applicationBuild.sha256 ||
    finalBuild.compilerSha256 !== applicationBuild.compilerSha256 ||
    finalBuild.compilerBuildToken !== applicationBuild.compilerBuildToken ||
    testedHash !== applicationBuild.sha256
  ) {
    throw new Error("The tested native application does not match the admitted build.");
  }
  const receipt = {
    format: "vize.native-runtime.installed-simulator-qualification",
    formatVersion: 1,
    source: applicationBuild.source,
    trackedSourceClean: applicationBuild.trackedSourceClean,
    compilerSha256: applicationBuild.compilerSha256,
    compilerBuildToken: applicationBuild.compilerBuildToken,
    applicationCompiler: json<Products>(path.join(output, "products.json")).native,
    sdkPrimitivesCompiler: json<Products>(path.join(output, "products.json")).sdkCompiler,
    applicationSha256: applicationBuild.sha256,
    sdk,
    runtime: { identifier: selectedRuntime.identifier, version: selectedRuntime.version },
    simulatorWebKitOverlay: webKitOverlay,
    simulator: selectedDeviceName,
    applicationBytes: bytes,
    releaseApplicationBytes: releaseBytes,
    installedRuntime: path.join(packageRoot, "node_modules/@vizejs/native-runtime"),
    releaseChannel: "experimental-npm-only",
    roadmapCompletionCredit: false,
    maximumBytes,
    packetTests: packetTestCount,
    nativeInteractionTests: interaction.passedTests,
    releaseDevelopmentRefusalTests: release.passedTests,
    resultBundle,
  };
  writeFileSync(path.join(output, "qualification.json"), `${JSON.stringify(receipt, null, 2)}\n`);
  console.log(JSON.stringify(receipt));
  qualificationPassed = true;
} finally {
  try {
    // Only this invocation's new simulator is shut down and removed.
    if (ownedDevice !== "") {
      try {
        if (!qualificationPassed)
          captureNativeDiagnostics(ownedDevice, output, qualificationStarted);
      } finally {
        const shutdown = spawnSync("xcrun", ["simctl", "shutdown", ownedDevice], {
          encoding: "utf8",
        });
        const deletion = spawnSync("xcrun", ["simctl", "delete", ownedDevice], {
          encoding: "utf8",
        });
        writeFileSync(
          path.join(output, "simulator-cleanup.log"),
          `${shutdown.stdout ?? ""}${shutdown.stderr ?? ""}${deletion.stdout ?? ""}${deletion.stderr ?? ""}`,
        );
        cleanupFailed = deletion.error !== undefined || deletion.status !== 0;
      }
    }
  } finally {
    await refreshFixture?.close();
  }
}
if (cleanupFailed) throw new Error("The invocation-owned native simulator could not be removed.");
