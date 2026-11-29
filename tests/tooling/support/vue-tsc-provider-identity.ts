import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

function fileIdentity(file: string) {
  const resolved = fs.realpathSync(file);
  return {
    path: resolved,
    sha256: createHash("sha256").update(fs.readFileSync(resolved)).digest("hex"),
  };
}

function packageIdentity(file: string) {
  const metadata = JSON.parse(fs.readFileSync(file, "utf8")) as {
    name: string;
    version: string;
    types?: string;
  };
  return { ...fileIdentity(file), name: metadata.name, version: metadata.version };
}

/** Bind an observation to the providers resolved by that CLI and fixture. */
export function vueTscProviderIdentity(
  cli: string,
  directory: string,
  nodeArgv: readonly string[],
) {
  const cliRequire = createRequire(cli);
  const fixtureRequire = createRequire(path.join(directory, "__oracle_identity__.cjs"));
  const vuePackage = fixtureRequire.resolve("vue/package.json");
  const vueMetadata = JSON.parse(fs.readFileSync(vuePackage, "utf8")) as { types: string };
  return {
    schema: "vize.vue-tsc.providers",
    version: 1,
    sourceRevision: process.env.GITHUB_SHA,
    node: {
      executable: fs.realpathSync(process.execPath),
      version: process.version,
      argv: [...nodeArgv],
    },
    vueTsc: {
      package: packageIdentity(path.join(path.dirname(cli), "../package.json")),
      entry: fileIdentity(cli),
    },
    typescript: {
      package: packageIdentity(cliRequire.resolve("typescript/package.json")),
      compiler: fileIdentity(cliRequire.resolve("typescript/lib/_tsc.js")),
    },
    vue: {
      package: packageIdentity(vuePackage),
      declarations: fileIdentity(path.resolve(path.dirname(vuePackage), vueMetadata.types)),
    },
    inputs: fs
      .readdirSync(directory, { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .sort((left, right) => left.name.localeCompare(right.name, "en"))
      .map((entry) => ({
        name: entry.name,
        type: "file",
        ...fileIdentity(path.join(directory, entry.name)),
      })),
  };
}
