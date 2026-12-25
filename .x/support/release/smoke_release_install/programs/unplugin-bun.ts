// Bun only: the installed @vizejs/unplugin/bun builds the smoke app with
// Bun.build, and registered with Bun.plugin it compiles an SFC at import time.
import vize from "@vizejs/unplugin/bun";

interface BunRuntime {
  build(options: Record<string, unknown>): Promise<{
    success: boolean;
    logs: unknown[];
    outputs: { kind: string; text(): Promise<string> }[];
  }>;
  plugin(plugin: unknown): void;
}

const bun = (globalThis as { Bun?: BunRuntime }).Bun;
if (!bun) throw new Error("unplugin-bun runs on Bun");
const result = await bun.build({
  entrypoints: ["src/main.ts"],
  outdir: "bun-build",
  target: "browser",
  plugins: [vize({ isProduction: true })],
});
if (!result.success) throw new Error("Bun.build failed: " + JSON.stringify(result.logs));
const outputs = await Promise.all(result.outputs.map((output) => output.text()));
if (!outputs.some((text) => text.includes("vize smoke"))) throw new Error("App.vue not compiled");
if (!outputs.some((text) => /\.smoke\[data-v-[0-9a-f]{8}\]/u.test(text)))
  throw new Error("scoped CSS missing from the Bun.build outputs");

bun.plugin(vize({ isProduction: true }));
const app = (await import(new URL("../src/App.vue", import.meta.url).href)) as {
  default?: { __scopeId?: string };
};
if (!app.default?.__scopeId?.startsWith("data-v-"))
  throw new Error("runtime plugin skipped App.vue");
