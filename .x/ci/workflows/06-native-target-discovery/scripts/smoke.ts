// Runs the packed npm CLI's `vize native devices` against the host's real
// Xcode tools and checks that it finds an available simulator for the SDK.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../..");
const cli = path.join(repository, "cli", "npm", "vize", "bin", "vize");

function vize(...args: string[]) {
  return spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });
}

const help = vize("native", "--help");
assert.equal(help.status, 0, help.stderr);

const listed = vize("native", "devices", "--json");
assert.equal(listed.status, 0, `${listed.stdout}\n${listed.stderr}`);
const inventory = JSON.parse(listed.stdout) as {
  format: string;
  available: boolean;
  sdkVersion: string | null;
  devices: { available: boolean; sdkCompatible: boolean }[];
  diagnostics: unknown[];
};
assert.equal(inventory.format, "vize.native-target.inventory");
assert.equal(inventory.available, true);
assert.deepEqual(inventory.diagnostics, []);
const usable = inventory.devices.filter((device) => device.available && device.sdkCompatible);
assert.notEqual(usable.length, 0);

const text = vize("native", "devices");
assert.equal(text.status, 0, text.stderr);
assert.equal(text.stdout.split("\n")[0], `iOS simulator discovery (SDK ${inventory.sdkVersion})`);

console.log(
  `SDK ${inventory.sdkVersion}: ${usable.length} of ${inventory.devices.length} simulators usable`,
);
