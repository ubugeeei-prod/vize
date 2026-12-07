// The installed @vizejs/unplugin compiles the smoke SFC through its shared
// hooks; Node and Bun must print the same module.
import { readFileSync } from "node:fs";
import path from "node:path";
import { vizeUnplugin } from "@vizejs/unplugin";

type Transform = (this: unknown, code: string, id: string) => Promise<{ code: string } | null>;

const file = path.resolve("src/App.vue");
const plugin = vizeUnplugin.raw(
  { isProduction: true, root: process.cwd() },
  { framework: "rollup", versions: {} },
);
const context = { warn() {}, addWatchFile() {}, resolve: async () => null };
const transform = plugin.transform as Transform;
const result = await transform.call(context, readFileSync(file, "utf8"), file);
if (!result?.code.includes("vize smoke"))
  throw new Error("@vizejs/unplugin did not compile App.vue");
process.stdout.write(result.code);
