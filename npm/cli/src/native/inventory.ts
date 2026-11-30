import { spawnSync } from "node:child_process";
import { nativeSdkFamily, parseNativeDevices, parseNativeRuntimes } from "./parse.js";
import { NativeTargetError } from "./types.js";
import type { NativeTargetDiagnostic, NativeTargetInventory } from "./types.js";

const probeTimeoutMilliseconds = 15_000;
const maximumProbeBytes = 1024 * 1024;

/** Injectable read-only tool invocation; no command accepts a device mutation. */
export type NativeTargetProbe = (program: string, args: readonly string[]) => string;

/** Controls used by host fixtures; the command uses the real current host by default. */
export interface NativeTargetDiscoveryOptions {
  /** Host platform checked before invoking tools. @default process.platform */
  readonly platform?: string;
  /** Host architecture written into the inventory. @default process.arch */
  readonly architecture?: string;
  /** Read-only probe with a 15-second, 1-MiB limit per command. @default synchronous host tools */
  readonly probe?: NativeTargetProbe;
}

function probe(program: string, args: readonly string[]): string {
  const result = spawnSync(program, args, {
    encoding: "utf8",
    timeout: probeTimeoutMilliseconds,
    maxBuffer: maximumProbeBytes,
    shell: false,
  });
  if (result.error || result.status !== 0)
    throw new NativeTargetError(
      "native-target-probe-failed",
      `Cannot query the native target tool ${program}: ${result.error?.message ?? result.stderr.trim()}`,
    );
  return result.stdout.trim();
}

/** Constructs a failed inventory without querying tools or claiming availability. */
export function nativeTargetRefusal(
  diagnostic: NativeTargetDiagnostic,
  options: NativeTargetDiscoveryOptions = {},
): NativeTargetInventory {
  return {
    format: "vize.native-target.inventory",
    formatVersion: 1,
    channel: "npm-cli",
    target: "ios-simulator",
    host: {
      platform: options.platform ?? process.platform,
      architecture: options.architecture ?? process.arch,
    },
    toolchain: null,
    sdkVersion: null,
    available: false,
    runtimes: [],
    devices: [],
    diagnostics: [diagnostic],
  };
}

/**
 * Discovers installed iOS simulators on macOS using bounded read-only probes.
 * SDK compatibility is a toolchain match; it does not qualify application behavior.
 * Missing tools, malformed output and unavailable targets return explicit diagnostics.
 */
export function discoverNativeTargets(
  options: NativeTargetDiscoveryOptions = {},
): NativeTargetInventory {
  const host = {
    platform: options.platform ?? process.platform,
    architecture: options.architecture ?? process.arch,
  };
  if (host.platform !== "darwin")
    return nativeTargetRefusal(
      {
        code: "native-target-host-unsupported",
        message: "iOS simulator discovery requires a macOS host.",
      },
      options,
    );
  try {
    const run = options.probe ?? probe;
    const toolchain = run("xcodebuild", ["-version"]);
    if (
      !/^Xcode [^\r\n]+\r?\nBuild version [^\r\n]+$/u.test(toolchain) ||
      /\p{Cc}/u.test(toolchain.replaceAll(/\r?\n/gu, ""))
    )
      throw new NativeTargetError(
        "native-target-response-invalid",
        "The native target tool returned an invalid toolchain version.",
      );
    const sdkVersion = run("xcrun", ["--sdk", "iphonesimulator", "--show-sdk-version"]);
    nativeSdkFamily(sdkVersion);
    const runtimes = parseNativeRuntimes(
      run("xcrun", ["simctl", "list", "runtimes", "--json"]),
      sdkVersion,
    );
    const devices = parseNativeDevices(
      run("xcrun", ["simctl", "list", "devices", "--json"]),
      runtimes,
    );
    const diagnostics: NativeTargetDiagnostic[] = [];
    if (!runtimes.some((runtime) => runtime.available && runtime.sdkCompatible))
      diagnostics.push({
        code: "native-target-runtime-unavailable",
        message: "No available iOS simulator runtime matches the selected SDK.",
      });
    else if (!devices.some((device) => device.available && device.sdkCompatible))
      diagnostics.push({
        code: "native-target-device-unavailable",
        message: "No available iOS simulator matches the selected SDK runtime.",
      });
    return {
      format: "vize.native-target.inventory",
      formatVersion: 1,
      channel: "npm-cli",
      target: "ios-simulator",
      host,
      toolchain,
      sdkVersion,
      available: diagnostics.length === 0,
      runtimes,
      devices,
      diagnostics,
    };
  } catch (error) {
    return nativeTargetRefusal(
      error instanceof NativeTargetError
        ? { code: error.code, message: error.message }
        : {
            code: "native-target-probe-failed",
            message: error instanceof Error ? error.message : "Native target discovery failed.",
          },
      options,
    );
  }
}
