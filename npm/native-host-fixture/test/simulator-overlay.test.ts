import assert from "node:assert/strict";
import { test } from "node:test";
import {
  simulatorWebKitOverlay,
  type SimulatorOverlayRuntime,
} from "../scripts/simulator-overlay.ts";

const bundlePath =
  "/Library/Developer/CoreSimulator/Volumes/iOS_22F77/Library/Developer/CoreSimulator/Profiles/Runtimes/iOS 18.5.simruntime";
const runtimeRoot = `${bundlePath}/Contents/Resources/RuntimeRoot`;
const directory = `${runtimeRoot}/System/Cryptexes/OS/usr/lib/swift`;
const library = `${directory}/libswiftWebKit.dylib`;
const standard = `${runtimeRoot}/usr/lib/swift/libswiftWebKit.dylib`;
const runtime: SimulatorOverlayRuntime = {
  identifier: "com.apple.CoreSimulator.SimRuntime.iOS-18-5",
  version: "18.5",
  isAvailable: true,
  bundlePath,
  runtimeRoot,
};

void test("only the selected runtime's existing Cryptex overlay is admitted", () => {
  const inspected: string[] = [];
  const selected = simulatorWebKitOverlay(runtime, "18.5", (file) => {
    inspected.push(file);
    return file === library;
  });
  assert.deepEqual(inspected, [standard, library]);
  assert.deepEqual(selected, {
    issue: "https://bugs.webkit.org/show_bug.cgi?id=293831",
    directory,
    library,
  });
  const { runtimeRoot: _root, ...bundleOnly } = runtime;
  assert.deepEqual(
    simulatorWebKitOverlay(bundleOnly, "18.5", (file) => file === library),
    selected,
  );
});

void test("a repaired runtime and other SDK families receive no fallback", () => {
  assert.equal(
    simulatorWebKitOverlay(runtime, "18.5", (file) => file === standard),
    null,
  );
  assert.equal(
    simulatorWebKitOverlay(
      {
        ...runtime,
        identifier: "com.apple.CoreSimulator.SimRuntime.iOS-27-0",
        version: "27.0",
      },
      "27.0",
      () => {
        throw new Error("other runtime paths must not be inspected");
      },
    ),
    null,
  );
});

void test("runtime or SDK mismatch cannot authorize another runtime's overlay", () => {
  for (const candidate of [
    { ...runtime, isAvailable: false },
    { ...runtime, version: "18.4" },
    { ...runtime, version: "18.5.1" },
    { ...runtime, identifier: "com.apple.CoreSimulator.SimRuntime.tvOS-18-5" },
    { ...runtime, identifier: "com.apple.CoreSimulator.SimRuntime.iOS-18-4" },
  ])
    assert.throws(() => simulatorWebKitOverlay(candidate, "18.5", () => true), /runtime/);
  assert.throws(() => simulatorWebKitOverlay(runtime, "18.4", () => true), /matching/);
  assert.throws(() => simulatorWebKitOverlay(runtime, "18.5:anything", () => true), /matching/);
});

void test("noncanonical or conflicting runtime paths are refused before file access", () => {
  const noAccess = () => {
    throw new Error("invalid paths must not reach the filesystem");
  };
  for (const root of [
    "relative/RuntimeRoot",
    `${runtimeRoot}/`,
    `${runtimeRoot}/../RuntimeRoot`,
    `${runtimeRoot}:another-directory`,
    `${runtimeRoot}\n`,
    "/tmp/RuntimeRoot",
  ]) {
    assert.throws(
      () => simulatorWebKitOverlay({ ...runtime, runtimeRoot: root }, "18.5", noAccess),
      /canonical/,
    );
  }
  assert.throws(
    () =>
      simulatorWebKitOverlay(
        {
          ...runtime,
          bundlePath: "/tmp/another.simruntime",
        },
        "18.5",
        noAccess,
      ),
    /canonical/,
  );
  const { runtimeRoot: _root, bundlePath: _bundle, ...missingPaths } = runtime;
  assert.throws(() => simulatorWebKitOverlay(missingPaths, "18.5", noAccess), /canonical/);
});

void test("a missing exact overlay fails instead of searching broader directories", () => {
  const inspected: string[] = [];
  assert.throws(
    () =>
      simulatorWebKitOverlay(runtime, "18.5", (file) => {
        inspected.push(file);
        return false;
      }),
    /missing its documented/,
  );
  assert.deepEqual(inspected, [standard, library]);
});
