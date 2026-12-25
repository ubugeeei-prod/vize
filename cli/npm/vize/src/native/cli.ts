import { discoverNativeTargets, nativeTargetRefusal } from "./inventory.js";
import { NativeTargetError } from "./types.js";
import type { NativeTargetDiscoveryOptions } from "./inventory.js";

/** Copyable help for the first explicitly scoped, read-only native workflow command. */
export const nativeTargetHelp = `vize native devices [--json]

Discover installed iOS simulators on a macOS host.
Available in the npm CLI; capability: read-only native target discovery.
SDK matches describe toolchain readiness; application support requires its own qualification.

Options:
  --json       print the versioned inventory and diagnostics
  --help, -h   show this help

Discovery does not create, boot, shut down, erase, or otherwise change simulators.`;

function argumentsFor(args: readonly string[]): { readonly help: boolean; readonly json: boolean } {
  if (args.length === 0 || (args.length === 1 && (args[0] === "--help" || args[0] === "-h")))
    return { help: true, json: false };
  if (args[0] !== "devices")
    throw new NativeTargetError(
      "native-target-command-unsupported",
      "The native workflow currently supports only the read-only devices command.",
    );
  let json = false;
  let help = false;
  for (const argument of args.slice(1)) {
    if (argument === "--json" && !json) json = true;
    else if ((argument === "--help" || argument === "-h") && !help) help = true;
    else
      throw new NativeTargetError(
        "native-target-option-invalid",
        `Unknown or repeated native devices option: ${argument}`,
      );
  }
  return { help, json };
}

/** Injectable command output; ordinary CLI commands never load this module. */
export interface NativeTargetCliOutput {
  /** Complete stdout records. @default console.log */
  readonly write?: (message: string) => void;
  /** Human-readable refusals. @default console.error */
  readonly error?: (message: string) => void;
}

/** Runs read-only target discovery; every refusal returns exit status one. */
export function runNativeTargetCli(
  args: readonly string[],
  output: NativeTargetCliOutput = {},
  discovery: NativeTargetDiscoveryOptions = {},
): number {
  const write = output.write ?? console.log;
  const report = output.error ?? console.error;
  try {
    const options = argumentsFor(args);
    if (options.help) {
      write(nativeTargetHelp);
      return 0;
    }
    const inventory = discoverNativeTargets(discovery);
    if (options.json) write(JSON.stringify(inventory));
    else {
      write(`iOS simulator discovery (SDK ${inventory.sdkVersion ?? "unavailable"})`);
      for (const device of inventory.devices)
        write(
          `${device.identifier}\t${device.name}\t${device.state}\t${device.sdkCompatible ? "SDK match" : "other SDK"}${device.available ? "" : "\tunavailable"}`,
        );
      for (const diagnostic of inventory.diagnostics)
        report(`${diagnostic.code}: ${diagnostic.message}`);
    }
    return inventory.available ? 0 : 1;
  } catch (error) {
    const diagnostic =
      error instanceof NativeTargetError
        ? { code: error.code, message: error.message }
        : {
            code: "native-target-probe-failed" as const,
            message: error instanceof Error ? error.message : "Native target discovery failed.",
          };
    if (args.includes("--json")) write(JSON.stringify(nativeTargetRefusal(diagnostic, discovery)));
    else report(`${diagnostic.code}: ${diagnostic.message}`);
    return 1;
  }
}
