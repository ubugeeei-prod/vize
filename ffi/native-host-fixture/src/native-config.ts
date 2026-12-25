/** Actual primitives exercised by the first native application host. */
export const firstHostCapabilities = [
  "native.rendering",
  "native.events",
  "native.text",
  "native.accessibility",
  "native.layout.stack",
] as const;

/** Refuses unsupported fixture requirements before any native view can mount. */
export function admitFirstHost(scenario: "counter" | "unsupported-capability") {
  const supported = new Set<string>(firstHostCapabilities);
  const requirements =
    scenario === "unsupported-capability"
      ? [...firstHostCapabilities, "native.images"]
      : firstHostCapabilities;
  const mismatches = requirements
    .filter((capability) => !supported.has(capability))
    .map((capability) => ({ code: "missing-capability" as const, capability }));
  return { compatible: mismatches.length === 0, mismatches };
}
