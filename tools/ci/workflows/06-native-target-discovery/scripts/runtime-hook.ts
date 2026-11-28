import { appendFileSync } from "node:fs";
import { createRequire, registerHooks, syncBuiltinESMExports } from "node:module";

const destination = process.env.VIZE_NATIVE_TARGET_TRACE;
if (!destination) throw new Error("The passive native target observer requires its output path.");
const poisonNative = process.env.VIZE_NATIVE_TARGET_POISON_NATIVE === "1";
const require = createRequire(import.meta.url);
const record = (event: string, value: unknown) =>
  appendFileSync(destination, `${JSON.stringify({ event, value })}\n`);
const binding = (specifier: string) =>
  specifier === "@vizejs/native" ||
  (specifier.startsWith("@vizejs/native-") && !specifier.endsWith("/package.json")) ||
  (specifier.includes("/@vizejs/native/") && !specifier.endsWith("/package.json")) ||
  specifier.endsWith(".node");

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (poisonNative && binding(specifier))
      throw new Error("Native discovery attempted to load a binding.");
    const resolved = nextResolve(specifier, context);
    record("resolve", { specifier, url: resolved.url });
    return resolved;
  },
});

const module = require("node:module") as { _load: (...args: unknown[]) => unknown };
const load = module._load;
module._load = (...args: unknown[]) => {
  const specifier = String(args[0]);
  record("require", { specifier });
  if (poisonNative && binding(specifier))
    throw new Error("Native discovery attempted to require a binding.");
  return Reflect.apply(load, module, args);
};

const dlopen = process.dlopen.bind(process);
process.dlopen = ((...args: unknown[]) => {
  record("dlopen", { filename: String(args[1]) });
  if (poisonNative) throw new Error("Native discovery attempted to open a native image.");
  return Reflect.apply(dlopen, process, args);
}) as typeof process.dlopen;

const child = require("node:child_process") as typeof import("node:child_process");
const spawn = child.spawnSync;
const readOnlyCommands = new Set(
  [
    ["xcodebuild", ["-version"]],
    ["xcrun", ["--sdk", "iphonesimulator", "--show-sdk-version"]],
    ["xcrun", ["simctl", "list", "runtimes", "--json"]],
    ["xcrun", ["simctl", "list", "devices", "--json"]],
  ].map((command) => JSON.stringify(command)),
);
child.spawnSync = ((...args: unknown[]) => {
  const command = [args[0], args[1]];
  record("command", command);
  if (poisonNative && !readOnlyCommands.has(JSON.stringify(command)))
    throw new Error("Native discovery attempted a command outside its read-only scope.");
  return Reflect.apply(spawn, child, args);
}) as typeof child.spawnSync;
if (poisonNative) {
  for (const api of ["spawn", "exec", "execSync", "execFile", "execFileSync", "fork"] as const) {
    Object.defineProperty(child, api, {
      configurable: true,
      writable: true,
      value: (...args: unknown[]) => {
        record("command", { refusedApi: api, arguments: args });
        throw new Error("Native discovery attempted a command outside its read-only scope.");
      },
    });
  }
}
syncBuiltinESMExports();
