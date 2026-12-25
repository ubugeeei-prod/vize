import path from "node:path";

/** Runtime metadata supplied by the invocation's selected simctl JSON entry. */
export interface SimulatorOverlayRuntime {
  readonly identifier: string;
  readonly version: string;
  readonly isAvailable: boolean;
  readonly runtimeRoot?: string;
  readonly bundlePath?: string;
}

/** Recorded test-launch workaround for WebKit's iOS 18.5 simulator packaging bug. */
export interface SimulatorWebKitOverlay {
  readonly issue: "https://bugs.webkit.org/show_bug.cgi?id=293831";
  readonly directory: string;
  readonly library: string;
}

function runtimeRoot(runtime: SimulatorOverlayRuntime): string {
  const suffix = "/Contents/Resources/RuntimeRoot";
  const root =
    runtime.runtimeRoot ??
    (runtime.bundlePath === undefined ? undefined : `${runtime.bundlePath}${suffix}`);
  if (
    root === undefined ||
    !path.posix.isAbsolute(root) ||
    path.posix.normalize(root) !== root ||
    /[:\p{Cc}]/u.test(root) ||
    !root.endsWith(`.simruntime${suffix}`) ||
    (runtime.bundlePath !== undefined && `${runtime.bundlePath}${suffix}` !== root)
  ) {
    throw new Error("The selected iOS 18.5 runtime has no canonical simctl runtime path.");
  }
  return root;
}

/**
 * Selects only the documented missing-overlay case, without changing the runtime.
 * The file predicate keeps path and version admission independently testable.
 */
export function simulatorWebKitOverlay(
  runtime: SimulatorOverlayRuntime,
  sdk: string,
  isFile: (file: string) => boolean,
): SimulatorWebKitOverlay | null {
  const family = (version: string) =>
    /^\d+\.\d+(?:\.\d+)?$/.test(version) ? version.split(".").slice(0, 2).join(".") : undefined;
  const sdkFamily = family(sdk);
  if (
    !runtime.isAvailable ||
    sdkFamily === undefined ||
    family(runtime.version) !== sdkFamily ||
    !/^com\.apple\.CoreSimulator\.SimRuntime\.iOS-\d+-\d+(?:-\d+)?$/.test(runtime.identifier)
  ) {
    throw new Error(
      "The WebKit overlay requires an available iOS runtime matching the selected SDK.",
    );
  }
  if (sdkFamily !== "18.5") return null;
  if (
    runtime.version !== "18.5" ||
    runtime.identifier !== "com.apple.CoreSimulator.SimRuntime.iOS-18-5"
  ) {
    throw new Error("The WebKit overlay runtime identifier does not match iOS 18.5.");
  }
  const root = runtimeRoot(runtime);
  if (isFile(path.posix.join(root, "usr/lib/swift/libswiftWebKit.dylib"))) return null;
  const directory = path.posix.join(root, "System/Cryptexes/OS/usr/lib/swift");
  const library = path.posix.join(directory, "libswiftWebKit.dylib");
  if (!isFile(library)) {
    throw new Error("The selected iOS 18.5 runtime is missing its documented WebKit overlay.");
  }
  return { issue: "https://bugs.webkit.org/show_bug.cgi?id=293831", directory, library };
}
