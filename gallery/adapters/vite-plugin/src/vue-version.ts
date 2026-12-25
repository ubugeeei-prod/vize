import type { MuseaVueVersion } from "./types/plugin.js";

/** Whether the host's Vue compiles templates in the browser and mounts with `new Vue`. */
export function isLegacyVueVersion(version: MuseaVueVersion | undefined): boolean {
  return (
    version === 0.11 || version === 1 || version === 2 || version === "2.7" || version === "legacy"
  );
}
