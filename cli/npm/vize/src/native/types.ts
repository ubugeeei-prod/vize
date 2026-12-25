/** A deterministic refusal from the read-only native target discovery boundary. */
export type NativeTargetDiagnosticCode =
  | "native-target-host-unsupported"
  | "native-target-command-unsupported"
  | "native-target-option-invalid"
  | "native-target-probe-failed"
  | "native-target-response-invalid"
  | "native-target-runtime-unavailable"
  | "native-target-device-unavailable";

/** A machine-readable discovery failure; a failure never reports availability. */
export interface NativeTargetDiagnostic {
  readonly code: NativeTargetDiagnosticCode;
  readonly message: string;
}

/** Installed simulator runtime metadata; SDK compatibility does not qualify an app. */
export interface NativeTargetRuntime {
  readonly identifier: string;
  readonly name: string;
  readonly version: string;
  readonly available: boolean;
  readonly sdkCompatible: boolean;
}

/** A discovered simulator; discovery never boots, creates, or changes a device. */
export interface NativeTargetDevice {
  readonly identifier: string;
  readonly name: string;
  readonly state: string;
  readonly runtime: string;
  readonly available: boolean;
  readonly sdkCompatible: boolean;
}

/** Versioned discovery output for the explicitly scoped iOS simulator target. */
export interface NativeTargetInventory {
  readonly format: "vize.native-target.inventory";
  readonly formatVersion: 1;
  readonly channel: "npm-cli";
  readonly target: "ios-simulator";
  readonly host: { readonly platform: string; readonly architecture: string };
  readonly toolchain: string | null;
  readonly sdkVersion: string | null;
  readonly available: boolean;
  readonly runtimes: readonly NativeTargetRuntime[];
  readonly devices: readonly NativeTargetDevice[];
  readonly diagnostics: readonly NativeTargetDiagnostic[];
}

/** An internal refusal that retains its stable machine-readable diagnostic. */
export class NativeTargetError extends Error {
  readonly code: NativeTargetDiagnosticCode;

  constructor(code: NativeTargetDiagnosticCode, message: string) {
    super(message);
    this.name = "NativeTargetError";
    this.code = code;
  }
}
