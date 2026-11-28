import type { AdapterCapabilityManifest } from "@vizejs/marquette/adapter";

/** Capabilities implemented by the experimental iOS UIKit host. */
export const nativeRuntimeCapabilities = [
  "native.rendering",
  "native.events",
  "native.text",
  "native.accessibility",
  "native.layout.stack",
] as const;

/** The implemented text/button/vertical-stack adapter, without engine maturity credit. */
export const nativeRuntimeAdapter: AdapterCapabilityManifest = {
  adapter: "native.runtime.ios",
  capabilities: nativeRuntimeCapabilities.map((id) => ({ id, minVersion: 1, maxVersion: 1 })),
};
