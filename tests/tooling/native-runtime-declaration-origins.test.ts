import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { admitDeclarationOrigins } from "../../tools/support/release/native-runtime/declaration-origins.ts";
import {
  admitSourceTypePackets,
  replaySourceTypeAdmission,
} from "../../tools/support/release/native-runtime/source-type-admission.ts";
import {
  admitNegativePackets,
  type Packet,
} from "../../tools/support/release/native-runtime/type-contract.ts";

type Mutable<T> = T extends readonly (infer V)[]
  ? Mutable<V>[]
  : T extends object
    ? { -readonly [K in keyof T]: Mutable<T[K]> }
    : T;

const original = JSON.parse(
  readFileSync(
    new URL("../_fixtures/native-runtime/declaration-origins-bbe.json", import.meta.url),
    "utf8",
  ),
) as {
  files: { file: string; bytes: number; sha256: string }[];
  assets: Record<string, string>;
  installed: Mutable<Packet>;
  source: Mutable<Packet>;
  fixtures: Record<string, string>;
};
const declaration = "dist/native-renderer-DdDXmfFJ.d.mts";
const mapFile = declaration + ".map";
function witness() {
  return structuredClone(original);
}
function reader(value: typeof original, oracle = value.assets["src/host-contract.ts"]!) {
  const asset = (file: string) => {
    assert(Object.hasOwn(value.assets, file), `retained asset required: ${file}`);
    return Buffer.from(value.assets[file]!);
  };
  return {
    files: value.files,
    installed: asset,
    canonical: asset,
    oracle: () => Buffer.from(oracle),
  };
}
function compare(value: typeof original) {
  const origin = admitDeclarationOrigins(value.installed, reader(value));
  const admission = admitNegativePackets(
    origin.installed,
    value.source,
    (file) => value.fixtures[file]!,
  );
  return { origin, admission };
}
function rebind(value: typeof original, file: string, contents: string) {
  value.assets[file] = contents;
  const image = value.files.find((image) => image.file === file)!;
  image.bytes = Buffer.byteLength(contents);
  image.sha256 = createHash("sha256").update(contents).digest("hex");
}
function map(
  value: typeof original,
  change: (map: { file: string; sources: string[]; mappings: string }) => void,
) {
  const parsed = JSON.parse(value.assets[mapFile]!);
  change(parsed);
  rebind(value, mapFile, JSON.stringify(parsed));
}

void test("the actual failed packet retains all six diagnostics and four source-mapped declaration notes", () => {
  const value = witness();
  assert.throws(() =>
    admitNegativePackets(value.installed, value.source, (file) => value.fixtures[file]!),
  );
  const { origin, admission } = compare(value);
  assert.equal(origin.origins.length, 4);
  assert.equal(admission.cases.length, 6);
  assert.deepEqual(origin.installed, value.source);
  assert.deepEqual(value, original, "raw original packets and assets cannot be rewritten");
});

void test("the original producer hashes and exact source-facade bytes remain mandatory", () => {
  for (const file of Object.keys(original.assets)) {
    const value = witness();
    value.assets[file] += "\n";
    assert.throws(() => compare(value), file);
  }
  const value = witness();
  delete value.assets[mapFile];
  assert.throws(() => compare(value));
  assert.throws(() =>
    admitDeclarationOrigins(witness().installed, reader(witness(), "foreign source")),
  );
  const missing = witness();
  missing.files = missing.files.filter((image) => image.file !== mapFile);
  assert.throws(() => compare(missing));
});

void test("even a rehashed candidate cannot borrow a foreign, approximate, malformed or changed declaration origin", () => {
  const controls = [
    (value: typeof original) =>
      map(value, (map) => {
        map.file = "foreign.d.mts";
      }),
    (value: typeof original) =>
      map(value, (map) => {
        map.sources[0] = "../src/foreign.ts";
      }),
    (value: typeof original) =>
      map(value, (map) => {
        map.sources[0] = "../../outside.ts";
      }),
    (value: typeof original) =>
      map(value, (map) => {
        map.mappings = "!";
      }),
    (value: typeof original) =>
      map(value, (map) => {
        map.mappings = "g";
      }),
    (value: typeof original) =>
      map(value, (map) => {
        map.mappings = map.mappings.replace("WAMN", "WAMJ");
      }),
    (value: typeof original) =>
      map(value, (map) => {
        const lines = map.mappings.split(";");
        lines[17] = "";
        map.mappings = lines.join(";");
      }),
    (value: typeof original) =>
      map(value, (map) => {
        map.mappings = map.mappings.replace("WAMN", "WAMN,AAAA");
      }),
    (value: typeof original) =>
      rebind(
        value,
        declaration,
        value.assets[declaration]!.replace("gap?: number", "gap?: string"),
      ),
    (value: typeof original) =>
      rebind(
        value,
        declaration,
        value.assets[declaration]!.replace("sourceMappingURL=", "foreignMappingURL="),
      ),
  ];
  for (const [index, change] of controls.entries()) {
    const value = witness();
    change(value);
    assert.throws(() => compare(value), `origin refusal ${index}`);
  }
});

void test("mapping never softens primary or related codes, causes, text, ranges or multiplicity", () => {
  const controls = [
    (value: typeof original) => {
      value.installed.diagnostics[0]!.code = 9999;
    },
    (value: typeof original) => {
      value.installed.diagnostics[0]!.start++;
    },
    (value: typeof original) => {
      value.installed.diagnostics[0]!.message = "different cause";
    },
    (value: typeof original) => {
      value.installed.diagnostics[0]!.relatedInformation![0]!.message = "different related cause";
    },
    (value: typeof original) => {
      value.installed.diagnostics[0]!.relatedInformation![0]!.code = 9999;
    },
    (value: typeof original) => {
      value.installed.diagnostics[0]!.relatedInformation![0]!.text = "ga";
    },
    (value: typeof original) => {
      value.installed.diagnostics[0]!.relatedInformation![0]!.start++;
    },
    (value: typeof original) => {
      value.installed.diagnostics[0]!.relatedInformation = [];
    },
    (value: typeof original) => {
      value.installed.diagnostics[0]!.relatedInformation!.push(
        structuredClone(value.installed.diagnostics[0]!.relatedInformation![0]!),
      );
    },
    (value: typeof original) => {
      value.installed.diagnostics.pop();
    },
    (value: typeof original) => {
      value.installed.diagnostics.push(structuredClone(value.installed.diagnostics[0]!));
    },
    (value: typeof original) => {
      value.source.diagnostics[0]!.relatedInformation = [];
    },
  ];
  for (const [index, change] of controls.entries()) {
    const value = witness();
    change(value);
    assert.throws(() => compare(value), `full packet refusal ${index}`);
  }
});

void test("release recomputes the real v2 admission from raw packets and original staged SDK assets", () => {
  const value = witness();
  const fixture = (file: string) => value.fixtures[file]!;
  const admission = admitSourceTypePackets(value.installed, value.source, reader(value), fixture);
  assert.equal(admission.formatVersion, 2);
  assert.equal(admission.rawPacketsEqual, false);
  assert.deepEqual(admission.installedPacket, original.installed);
  assert.deepEqual(admission.sourceOriginInstalledPacket, original.source);
  assert.deepEqual(replaySourceTypeAdmission(admission, reader(value), fixture), admission);
  assert.throws(() =>
    replaySourceTypeAdmission(
      admission,
      {
        files: value.files,
        canonical: (file) => Buffer.from(value.assets[file]! + "changed original source"),
      },
      fixture,
    ),
  );
  const controls = [
    (item: Mutable<typeof admission>) => {
      item.rawPacketsEqual = true;
    },
    (item: Mutable<typeof admission>) => {
      item.sourceOriginInstalledPacket.diagnostics[0]!.message = "forged mapped claim";
    },
    (item: Mutable<typeof admission>) => {
      item.declarationOrigins[0]!.mapped.start++;
    },
    (item: Mutable<typeof admission>) => {
      item.declarationOrigins[0]!.raw.message = "forged original claim";
    },
    (item: Mutable<typeof admission>) => {
      item.declarationAssets.find(
        (asset) => asset.role === "installed" && asset.file === mapFile,
      )!.contents += " ";
    },
    (item: Mutable<typeof admission>) => {
      item.declarationAssets.find((asset) => asset.role === "source-oracle")!.contents += " ";
    },
    (item: Mutable<typeof admission>) => {
      item.declarationAssets.find((asset) => asset.role === "canonical")!.contents += " ";
    },
    (item: Mutable<typeof admission>) => {
      item.declarationAssets[0]!.sha256 = "0".repeat(64);
    },
    (item: Mutable<typeof admission>) => {
      item.declarationAssets[0]!.bytes++;
    },
    (item: Mutable<typeof admission>) => {
      item.declarationAssets = item.declarationAssets.filter((asset) => asset.file !== mapFile);
    },
    (item: Mutable<typeof admission>) => {
      item.declarationAssets.push(structuredClone(item.declarationAssets[0]!));
    },
    (item: Mutable<typeof admission>) => {
      item.installedPacket = structuredClone(item.sourceOriginInstalledPacket);
    },
  ];
  for (const [index, change] of controls.entries()) {
    const corrupted = JSON.parse(JSON.stringify(admission)) as Mutable<typeof admission>;
    change(corrupted);
    assert.throws(
      () => replaySourceTypeAdmission(corrupted, reader(value), fixture),
      `release replay refusal ${index}`,
    );
  }
  assert.throws(() =>
    replaySourceTypeAdmission({ ...admission, formatVersion: 1 }, reader(value), fixture),
  );
  assert.throws(() =>
    replaySourceTypeAdmission({ ...admission, formatVersion: 3 }, reader(value), fixture),
  );
  const downgrade = admitNegativePackets(
    admission.sourceOriginInstalledPacket,
    admission.sourcePacket,
    fixture,
  );
  assert.throws(() => replaySourceTypeAdmission(downgrade, reader(value), fixture));
});

void test("the original raw comparator remains exact and cannot downgrade the first SDK release", () => {
  const value = witness();
  const fixture = (file: string) => value.fixtures[file]!;
  const originalAdmission = admitNegativePackets(value.source, value.source, fixture);
  assert.deepEqual(admitNegativePackets(value.source, value.source, fixture), originalAdmission);
  assert.equal(originalAdmission.formatVersion, 1);
  assert.throws(() => replaySourceTypeAdmission(originalAdmission, reader(value), fixture));
  assert.throws(() =>
    replaySourceTypeAdmission(
      { ...originalAdmission, installedPacket: value.installed },
      reader(value),
      fixture,
    ),
  );
  assert.throws(() =>
    replaySourceTypeAdmission({ ...originalAdmission, unsupported: true }, reader(value), fixture),
  );
});
