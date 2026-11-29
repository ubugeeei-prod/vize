import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { command, consumer, json, output, save } from "./common.ts";
import { installedDeclarationOrigins } from "./type-origins.ts";
import {
  admitNegativePackets,
  type Packet,
} from "../../../../support/release/native-runtime/type-contract.ts";

export function collectInstalledTypePackets(runtime: string) {
  const oracle = path.join(consumer, "source-oracle");
  mkdirSync(oracle);
  cpSync(path.join(runtime, "src/components"), path.join(oracle, "components"), {
    recursive: true,
  });
  cpSync(path.join(runtime, "src/host-contract.ts"), path.join(oracle, "host-contract.ts"));
  writeFileSync(
    path.join(oracle, "index.ts"),
    ["NativeView", "NativeText", "NativeButton"]
      .map((name) => `export { default as ${name} } from "./components/${name}.vue";`)
      .join("\n") + "\n",
  );
  const include = ["types/negative.vue", "types/negative-emits.ts"];
  save(path.join(consumer, "tsconfig.negative.json"), { extends: "./tsconfig.json", include });
  save(path.join(consumer, "tsconfig.source-oracle.json"), {
    extends: "./tsconfig.negative.json",
    compilerOptions: { paths: { "@vizejs/native-runtime": ["./source-oracle/index.ts"] } },
  });
  const installedFile = path.join(output, "installed-negative-type-packets.json");
  const sourceFile = path.join(output, "source-negative-type-packets.json");
  command(
    "installed-negative-type-packets",
    [process.execPath, "type-diagnostics.ts", "tsconfig.negative.json", installedFile],
    consumer,
  );
  command(
    "source-negative-type-packets",
    [process.execPath, "type-diagnostics.ts", "tsconfig.source-oracle.json", sourceFile],
    consumer,
  );
  return {
    installed: json<Packet>(installedFile),
    source: json<Packet>(sourceFile),
  };
}

export function admitInstalledTypePackets(
  packets: ReturnType<typeof collectInstalledTypePackets>,
  runtime: string,
) {
  const origins = installedDeclarationOrigins(runtime, packets.installed);
  const comparison = admitNegativePackets(origins.installed, packets.source, (file) =>
    readFileSync(path.join(consumer, file), "utf8"),
  );
  const admission = {
    ...comparison,
    formatVersion: 2,
    diagnosticCoordinateSystem: "authenticated-canonical-source-origins",
    rawPacketsEqual: isDeepStrictEqual(packets.installed, packets.source),
    installedPacket: packets.installed,
    sourcePacket: packets.source,
    sourceOriginInstalledPacket: origins.installed,
    declarationOrigins: origins.origins,
    declarationAssets: origins.assets,
  };
  save(path.join(output, "negative-type-admission.json"), admission);
  return admission;
}
