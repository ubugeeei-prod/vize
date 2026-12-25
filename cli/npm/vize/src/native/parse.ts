import { NativeTargetError } from "./types.js";
import type { NativeTargetDevice, NativeTargetRuntime } from "./types.js";

const iosRuntimePrefix = "com.apple.CoreSimulator.SimRuntime.iOS-";
const maximumFieldLength = 1024;

function invalid(message: string): never {
  throw new NativeTargetError("native-target-response-invalid", message);
}

function object(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return invalid("The native target tool returned a non-object response.");
  return value as Record<string, unknown>;
}

function text(value: unknown): string {
  if (
    typeof value !== "string" ||
    !value ||
    value.length > maximumFieldLength ||
    /\p{Cc}/u.test(value)
  )
    return invalid("The native target tool returned an invalid text field.");
  return value;
}

function available(value: unknown): boolean {
  if (typeof value !== "boolean")
    return invalid("The native target tool returned an invalid availability field.");
  return value;
}

function list(value: unknown): readonly unknown[] {
  if (!Array.isArray(value))
    return invalid("The native target tool returned a non-array collection.");
  return value;
}

function json(source: string): Record<string, unknown> {
  try {
    return object(JSON.parse(source));
  } catch (error) {
    if (error instanceof NativeTargetError) throw error;
    return invalid("The native target tool returned invalid JSON.");
  }
}

/** The SDK family used for discovery, without claiming engine or app compatibility. */
export function nativeSdkFamily(value: string): string {
  if (!/^\d+\.\d+(?:\.\d+)?$/u.test(value) || value.length > 32)
    return invalid("The native target tool returned an invalid SDK version.");
  return value.split(".").slice(0, 2).join(".");
}

/** Validates actual installed runtime output and retains every iOS runtime. */
export function parseNativeRuntimes(
  source: string,
  sdkVersion: string,
): readonly NativeTargetRuntime[] {
  const sdk = nativeSdkFamily(sdkVersion);
  const identifiers = new Set<string>();
  return list(json(source).runtimes)
    .flatMap((value) => {
      const runtime = object(value);
      const identifier = text(runtime.identifier);
      if (!identifier.startsWith(iosRuntimePrefix)) return [];
      if (identifiers.has(identifier))
        return invalid("The native target tool returned a duplicate runtime.");
      identifiers.add(identifier);
      const version = text(runtime.version);
      const family = nativeSdkFamily(version);
      const identity = /^com\.apple\.CoreSimulator\.SimRuntime\.iOS-(\d+)-(\d+)(?:-\d+)?$/u.exec(
        identifier,
      );
      if (!identity || `${identity[1]}.${identity[2]}` !== family)
        return invalid("The native runtime identifier and version disagree.");
      return [
        {
          identifier,
          name: text(runtime.name),
          version,
          available: available(runtime.isAvailable),
          sdkCompatible: family === sdk,
        },
      ];
    })
    .sort((left, right) =>
      left.identifier < right.identifier ? -1 : left.identifier > right.identifier ? 1 : 0,
    );
}

/** Validates simulator identities and runtime ownership before reporting devices. */
export function parseNativeDevices(
  source: string,
  runtimes: readonly NativeTargetRuntime[],
): readonly NativeTargetDevice[] {
  const known = new Map(runtimes.map((runtime) => [runtime.identifier, runtime]));
  const identifiers = new Set<string>();
  return Object.entries(object(json(source).devices))
    .flatMap(([identifier, values]) => {
      if (!identifier.startsWith(iosRuntimePrefix)) return [];
      const runtime = known.get(identifier);
      return list(values).map((value) => {
        const device = object(value);
        const isAvailable = available(device.isAvailable);
        if (!runtime && isAvailable)
          return invalid(
            "The native target tool returned an available device for an unknown runtime.",
          );
        if (!/^com\.apple\.CoreSimulator\.SimRuntime\.iOS-\d+-\d+(?:-\d+)?$/u.test(identifier))
          return invalid(
            "The native target tool returned an invalid simulator runtime identifier.",
          );
        const udid = text(device.udid);
        if (!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/iu.test(udid))
          return invalid("The native target tool returned an invalid simulator identifier.");
        const canonical = udid.toUpperCase();
        if (identifiers.has(canonical))
          return invalid("The native target tool returned a duplicate simulator.");
        identifiers.add(canonical);
        return {
          identifier: canonical,
          name: text(device.name),
          state: text(device.state),
          runtime: identifier,
          available: isAvailable && (runtime?.available ?? false),
          sdkCompatible: runtime?.sdkCompatible ?? false,
        };
      });
    })
    .sort((left, right) =>
      left.identifier < right.identifier ? -1 : left.identifier > right.identifier ? 1 : 0,
    );
}
