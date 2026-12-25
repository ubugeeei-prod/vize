/**
 * Which bare requests name the Vue runtime, or a package that must share it.
 *
 * `resolveId` asks this of every request before it decides whether the request
 * can involve Vize at all, so each predicate first tests the id as a string: a
 * request is the id up to its query, so a runtime request is a prefix of its id.
 */

import { isViteBareSpecifier, splitViteIdQuery } from "@vizejs/native";

export const VUE_PEER_RUNTIME_PACKAGES = new Set(["vue-router"]);
export const VUE_PEER_RUNTIME_ESM_ENTRIES = new Map<string, string[]>([
  ["vue-router", ["dist/vue-router.mjs", "dist/vue-router.js", "index.mjs", "index.js"]],
]);

export function getBarePackageName(id: string): string | null {
  if (!isViteBareSpecifier(id)) {
    return null;
  }

  const segments = id.split("/");
  if (id.startsWith("@")) {
    return segments.length >= 2 ? `${segments[0]}/${segments[1]}` : null;
  }
  return segments[0] || null;
}

export function isVueRuntimeRequest(id: string): boolean {
  if (!id.startsWith("vue")) return false;
  const request = splitViteIdQuery(id).request;
  return request === "vue" || (request.startsWith("vue/dist/") && request.endsWith(".js"));
}

function startsWithVuePeerRuntimePackage(id: string): boolean {
  for (const name of VUE_PEER_RUNTIME_PACKAGES) if (id.startsWith(name)) return true;
  return false;
}

export function isVuePeerRuntimeRequest(id: string): boolean {
  if (!startsWithVuePeerRuntimePackage(id)) return false;
  const request = splitViteIdQuery(id).request;
  const packageName = getBarePackageName(request);
  return packageName ? VUE_PEER_RUNTIME_PACKAGES.has(packageName) : false;
}

export function isProjectVueRuntimeRequest(id: string): boolean {
  return isVueRuntimeRequest(id) || isVuePeerRuntimeRequest(id);
}
