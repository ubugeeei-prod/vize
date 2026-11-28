import { defineApplicationMarquette } from "@vizejs/marquette";
import {
  mountNativeApplication,
  nativeRuntimeCapabilities,
  type NativeHostBridge,
} from "@vizejs/native-runtime";
import App from "./App.vue";

interface ConsumerGlobal {
  readonly __VIZE_NATIVE_BOOT__?: Readonly<Record<string, string>>;
  readonly webkit?: { readonly messageHandlers?: { readonly vizeNative?: NativeHostBridge } };
}
const host = globalThis as typeof globalThis & ConsumerGlobal;
const boot = host.__VIZE_NATIVE_BOOT__;
const bridge = host.webkit?.messageHandlers?.vizeNative;
if (!bridge) throw new Error("The installed consumer requires its UIKit host.");
const diagnostic = (code: string, message: string) =>
  bridge.postMessage({
    format: "vize.native-diagnostic",
    formatVersion: 1,
    code,
    message,
  });
const scenario = boot?.scenario ?? "counter";
if (
  !boot ||
  !Object.hasOwn(boot, "__proto__") ||
  boot.__proto__ !== "own value" ||
  boot.unicode !== 'quotes " \\ \n \u2028 \u2029 日本語'
) {
  diagnostic(
    "invalid-bootstrap-round-trip",
    "The installed host must preserve the structured bootstrap.",
  );
} else if (scenario !== "counter" && scenario !== "unsupported-capability") {
  diagnostic("unsupported-native-scenario", "The native development scenario is unsupported.");
} else {
  const marquette = defineApplicationMarquette({
    application: "native-runtime-installed-consumer",
    targets: ["native"],
    environments: [{ id: "device", target: "native", consumer: "client", runtime: "native" }],
    capabilities: Object.fromEntries(
      [...nativeRuntimeCapabilities, "native.images"].map((id) => [id, { id, description: id }]),
    ),
  });
  mountNativeApplication(App, {
    marquette,
    requiredCapabilities:
      scenario === "unsupported-capability"
        ? [...nativeRuntimeCapabilities, "native.images"]
        : nativeRuntimeCapabilities,
  });
}
