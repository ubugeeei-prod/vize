import type { Component } from "vue";
import type { ApplicationMarquette } from "@vizejs/marquette";
import { negotiateAdapterCapabilities } from "@vizejs/marquette/adapter";
import { nativeRuntimeAdapter } from "./capabilities.js";
import { createNativeHostRuntime, type NativeHostRuntime } from "./native-renderer.js";
import type { NativeHostBridge } from "./host-contract.js";

interface NativeGlobal {
  readonly webkit?: { readonly messageHandlers?: { readonly vizeNative?: NativeHostBridge } };
  __VIZE_NATIVE__?: NativeHostRuntime;
}

/** Application requirements checked before the first native view is mounted. */
export interface NativeApplicationOptions {
  readonly marquette: ApplicationMarquette;
  readonly requiredCapabilities: readonly string[];
}

/** Mounts one canonical application on the installed iOS host after capability admission. */
export function mountNativeApplication(component: Component, options: NativeApplicationOptions) {
  const host = globalThis as typeof globalThis & NativeGlobal;
  const bridge = host.webkit?.messageHandlers?.vizeNative;
  if (bridge === undefined) throw new Error("The native application requires the iOS host bridge.");
  if (host.__VIZE_NATIVE__ !== undefined)
    throw new Error("The native host already has an application.");
  const admission = negotiateAdapterCapabilities(
    options.marquette,
    options.requiredCapabilities,
    nativeRuntimeAdapter,
  );
  if (!admission.compatible) {
    const refusal = admission.mismatches[0];
    bridge.postMessage({
      format: "vize.native-diagnostic",
      formatVersion: 1,
      code: refusal?.code ?? "invalid-native-adapter",
      message: `The native host cannot provide ${refusal?.capability ?? "the required application capabilities"}.`,
    });
    return { admission };
  }
  const runtime = createNativeHostRuntime(bridge);
  host.__VIZE_NATIVE__ = runtime;
  runtime.mount(component);
  return { admission, runtime };
}
