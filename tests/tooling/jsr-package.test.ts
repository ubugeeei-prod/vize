import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  entrypoints,
  facadeSpecifier,
  assertPublishedNpmVersion,
  latestPublishedVersion,
  parseChannel,
  prepareBackfillOnePackage,
  prepareBackfillPackage,
  preparePackage,
  preparePackageSet,
  preparePreviewPackage,
  preparePreviewPackageSet,
  publishedAt,
  waitForPublishedVersion,
} from "../../.x/support/release/jsr/package.ts";
import {
  jsrPackageDirectory,
  jsrPackages,
  npmOnlyReleasePackageDirectories,
} from "../../.x/support/release/jsr/packages.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));

function temporaryDirectory(t: { after(cleanup: () => void): void }, prefix: string): string {
  const directory = mkdtempSync(resolve(tmpdir(), prefix));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

await test("every JSR entry point re-exports one npm package at the release version", (t) => {
  const output = temporaryDirectory(t, "vize-jsr-package-");
  const version = preparePackage(output);
  const manifest = JSON.parse(readFileSync(resolve(output, "jsr.json"), "utf8"));
  assert.equal(manifest.name, "@vizejs/vize");
  assert.equal(manifest.version, version);
  assert.deepEqual(manifest.exports, {
    ".": "./mod.ts",
    "./babel": "./babel.ts",
    "./config": "./config.ts",
    "./native": "./native.ts",
    "./oxlint": "./oxlint.ts",
    "./vite": "./vite.ts",
  });
  for (const [filename, entrypoint] of Object.entries(entrypoints)) {
    const source = readFileSync(resolve(output, filename), "utf8");
    const specifier = JSON.stringify(facadeSpecifier(entrypoint, version));
    assert.ok(
      source.includes(`export * from ${specifier};`),
      `${filename} re-exports ${specifier}`,
    );
    assert.equal(source.includes("export { default }"), entrypoint.hasDefault === true, filename);
    assert.ok(Object.values(manifest.exports).includes(`./${filename}`), `${filename} is exported`);
  }
  assert.equal(
    readFileSync(resolve(output, "config.ts"), "utf8").includes(`"npm:vize@${version}/config"`),
    true,
  );
  assert.deepEqual(
    readFileSync(resolve(output, "LICENSE")),
    readFileSync(resolve(root, "LICENSE")),
  );
});

await test("JSR mirrors every eligible JavaScript package shipped by the npm release", () => {
  const release = readFileSync(resolve(root, ".github/workflows/release.yml"), "utf8");
  const value = /^  RELEASE_JS_PACKAGES: (.+)$/mu.exec(release)?.[1];
  assert.ok(value, "release workflow declares the JavaScript package inventory");
  const releasePackages = value.split(" ");
  for (const directory of npmOnlyReleasePackageDirectories) {
    assert.ok(releasePackages.includes(directory), `${directory} is an npm release package`);
  }
  assert.deepEqual(
    jsrPackages.map(({ directory }) => directory),
    releasePackages.filter(
      (directory) => !(npmOnlyReleasePackageDirectories as readonly string[]).includes(directory),
    ),
  );
  assert.equal(new Set(jsrPackages.map(({ directory }) => directory)).size, jsrPackages.length);
  assert.equal(new Set(jsrPackages.map(({ jsrName }) => jsrName)).size, jsrPackages.length);
  assert.equal(new Set(jsrPackages.map(({ npmName }) => npmName)).size, jsrPackages.length);
});

await test("the complete JSR set stages one exact-version package per npm release package", (t) => {
  const output = temporaryDirectory(t, "vize-jsr-package-set-");
  const prepared = preparePackageSet(output);
  assert.equal(prepared.length, jsrPackages.length);
  for (const descriptor of prepared) {
    const directory = resolve(output, jsrPackageDirectory(descriptor.jsrName));
    assert.equal(descriptor.output, directory);
    const manifest = JSON.parse(readFileSync(resolve(directory, "jsr.json"), "utf8"));
    assert.equal(manifest.name, descriptor.jsrName);
    assert.equal(manifest.version, descriptor.version);
    const module = readFileSync(resolve(directory, "mod.ts"), "utf8");
    const specifier = JSON.stringify(`npm:${descriptor.npmName}@${descriptor.version}`);
    assert.ok(module.includes(`export * from ${specifier};`));
    assert.equal(module.includes("export { default }"), descriptor.hasDefault === true);
    assert.deepEqual(
      readFileSync(resolve(directory, "LICENSE")),
      readFileSync(resolve(root, "LICENSE")),
    );
  }
});

await test("the complete preview set can qualify new facades against one public npm release", (t) => {
  const output = temporaryDirectory(t, "vize-jsr-preview-set-");
  const prepared = preparePreviewPackageSet(output, "0.708.0");
  assert.equal(prepared.length, jsrPackages.length);
  assert.ok(
    readFileSync(resolve(output, "unplugin/mod.ts"), "utf8").includes(
      '"npm:@vizejs/unplugin@0.708.0"',
    ),
  );
  assert.throws(() => preparePreviewPackageSet(output, "latest"), /Invalid JSR version/);
});

await test("the JSR package refuses a version other than the checked-out release", (t) => {
  const output = temporaryDirectory(t, "vize-jsr-version-");
  assert.throws(() => preparePackage(output, { version: "0.1.0" }), /match the checked-out/);
  assert.throws(
    () => preparePackage(output, { version: "0.1.0; echo unsafe" }),
    /match the checked-out/,
  );
  assert.throws(() => preparePackage(resolve(root, "cli/jsr")), /separate staging/);
});

await test("the PR preview checks new entry points against one public release without weakening publication", (t) => {
  const output = temporaryDirectory(t, "vize-jsr-preview-");
  assert.equal(preparePreviewPackage(output, "0.708.0"), "0.708.0");
  const manifest = JSON.parse(readFileSync(resolve(output, "jsr.json"), "utf8"));
  assert.equal(manifest.version, "0.708.0");
  assert.match(
    readFileSync(resolve(output, "babel.ts"), "utf8"),
    /npm:@vizejs\/babel-plugin@0\.708\.0/,
  );
  assert.throws(() => preparePreviewPackage(output, "latest"), /Invalid JSR version/);
});

await test("an older release backfill requires exact public npm integrity", async (t) => {
  const output = temporaryDirectory(t, "vize-jsr-backfill-");
  const requests: string[] = [];
  const readMetadata = async (packageName: string, version: string): Promise<unknown> => {
    requests.push(`${packageName}@${version}`);
    return {
      name: packageName,
      version,
      dist: { integrity: "sha512-YWJjZA==" },
    };
  };
  assert.equal(await prepareBackfillPackage(output, "0.713.0", { readMetadata }), "0.713.0");
  assert.deepEqual(
    requests.sort(),
    [...new Set(Object.values(entrypoints).map(({ name }) => `${name}@0.713.0`))].sort(),
  );
  assert.match(
    readFileSync(resolve(output, "babel.ts"), "utf8"),
    /@vizejs\/babel-plugin@0\.713\.0/,
  );

  const standalone = resolve(temporaryDirectory(t, "vize-jsr-backfill-one-"), "package");
  assert.equal(
    await prepareBackfillOnePackage(standalone, "@vizejs/unplugin", "0.713.0", { readMetadata }),
    "0.713.0",
  );
  assert.match(readFileSync(resolve(standalone, "mod.ts"), "utf8"), /@vizejs\/unplugin@0\.713\.0/);
});

await test("registry backfills reject missing or mismatched npm evidence", async (t) => {
  const output = temporaryDirectory(t, "vize-jsr-backfill-reject-");
  assert.throws(
    () => assertPublishedNpmVersion({}, "@vizejs/unplugin", "0.713.0"),
    /did not prove/,
  );
  assert.throws(
    () =>
      assertPublishedNpmVersion(
        {
          name: "@vizejs/unplugin",
          version: "0.712.0",
          dist: { integrity: "sha512-YWJjZA==" },
        },
        "@vizejs/unplugin",
        "0.713.0",
      ),
    /did not prove/,
  );
  await assert.rejects(
    prepareBackfillOnePackage(output, "@vizejs/unplugin", "0.713.0", {
      readMetadata: async () => ({
        name: "@vizejs/unplugin",
        version: "0.713.0",
        dist: { integrity: "unsigned" },
      }),
    }),
    /did not prove/,
  );
  await assert.rejects(
    prepareBackfillOnePackage(output, "@vizejs/unplugin", "latest", {
      readMetadata: async () => {
        throw new Error("must validate before network access");
      },
    }),
    /Invalid JSR version/,
  );
});

await test("a facade is never generated over npm packages with different versions", (t) => {
  const fixture = temporaryDirectory(t, "vize-jsr-mismatch-");
  const directories = [...new Set(Object.values(entrypoints).map(({ directory }) => directory))];
  for (const directory of directories) {
    mkdirSync(resolve(fixture, directory), { recursive: true });
    cpSync(resolve(root, directory, "package.json"), resolve(fixture, directory, "package.json"));
  }
  mkdirSync(resolve(fixture, "cli/jsr"), { recursive: true });
  for (const file of ["jsr.json", "README.md"]) {
    cpSync(resolve(root, "cli/jsr", file), resolve(fixture, "cli/jsr", file));
  }
  cpSync(resolve(root, "LICENSE"), resolve(fixture, "LICENSE"));
  preparePackage(resolve(fixture, "output"), { root: fixture });
  for (const directory of directories.filter((directory) => directory !== "cli/npm/vize")) {
    const manifestPath = resolve(fixture, directory, "package.json");
    const original = readFileSync(manifestPath, "utf8");
    writeFileSync(manifestPath, JSON.stringify({ ...JSON.parse(original), version: "0.1.0" }));
    assert.throws(
      () => preparePackage(resolve(fixture, "output"), { root: fixture }),
      new RegExp(`${directory} must match`),
    );
    writeFileSync(manifestPath, original);
  }
});

await test("the JSR channel is an explicit boolean and never defaults to disabled", () => {
  assert.deepEqual(parseChannel('{"enabled": true}'), { enabled: true });
  assert.deepEqual(parseChannel('{"enabled": false}'), { enabled: false });
  for (const invalid of [
    "null",
    "[]",
    "{}",
    '{"enabled":"true"}',
    '{"enabled":true,"skip":true}',
  ]) {
    assert.throws(() => parseChannel(invalid), /must be exactly/);
  }
  parseChannel(readFileSync(resolve(root, "cli/jsr/channel.json"), "utf8"));
});

await test("the JSR public wait survives server processing and proves immutable metadata", async () => {
  const sleeps: number[] = [];
  const metadata: unknown[] = [
    { latest: "0.502.0", versions: {} },
    { latest: "0.502.0", versions: { "0.504.0": { createdAt: "2026-10-20T15:55:00Z" } } },
  ];
  assert.equal(
    await waitForPublishedVersion("0.504.0", {
      attempts: 2,
      intervalMs: 30_000,
      readMetadata: async () => metadata.shift(),
      sleep: async (milliseconds) => {
        sleeps.push(milliseconds);
      },
    }),
    "2026-10-20T15:55:00Z",
  );
  assert.deepEqual(sleeps, [30_000]);
  assert.equal(publishedAt({ versions: {} }, "0.504.0"), undefined);
  assert.throws(
    () => publishedAt({ versions: { "0.504.0": {} } }, "0.504.0"),
    /no valid createdAt/,
  );
});

await test("the preview version is itself an immutable public JSR record", () => {
  assert.equal(
    latestPublishedVersion({
      latest: "0.708.0",
      versions: { "0.708.0": { createdAt: "2026-11-07T06:29:12.961611Z" } },
    }),
    "0.708.0",
  );
  assert.throws(
    () => latestPublishedVersion({ latest: "0.708.0", versions: {} }),
    /no valid latest public version/,
  );
});

await test("the JSR public wait fails with an exact bounded timeout", async () => {
  await assert.rejects(
    waitForPublishedVersion("0.504.0", {
      attempts: 3,
      intervalMs: 30_000,
      readMetadata: async () => ({ versions: {} }),
      sleep: async () => {},
    }),
    /JSR 0\.504\.0 was not public after 1 minutes/,
  );
});

await test("Deno exempts exactly the fresh Vize dependency closure and retains the external age policy", () => {
  interface Manifest {
    readonly name: string;
    readonly dependencies?: Readonly<Record<string, string>>;
    readonly optionalDependencies?: Readonly<Record<string, string>>;
    readonly peerDependencies?: Readonly<Record<string, string>>;
  }
  const directories = new Set([
    ...Object.values(entrypoints).map(({ directory }) => directory),
    "builders/unplugin",
    // Optional peers of vize and @vizejs/native: the opt-in locale catalogs.
    "shared/i18n/locale-ja",
    "shared/i18n/locale-zh",
  ]);
  const manifests = new Map<string, Manifest>();
  for (const directory of directories) {
    const manifest: Manifest = JSON.parse(
      readFileSync(resolve(root, directory, "package.json"), "utf8"),
    );
    manifests.set(manifest.name, manifest);
  }
  const jsrManifest = JSON.parse(readFileSync(resolve(root, "cli/jsr/jsr.json"), "utf8"));
  const expected = new Set([`jsr:${jsrManifest.name}`]);
  const pending = Object.values(entrypoints).map(({ name }) => name);
  for (const name of pending) {
    if (expected.has(`npm:${name}`)) continue;
    expected.add(`npm:${name}`);
    const manifest = manifests.get(name);
    assert.ok(manifest, `Review the fresh consumer dependency closure for ${name}`);
    for (const [dependency, version] of Object.entries({
      ...manifest.dependencies,
      ...manifest.optionalDependencies,
      ...manifest.peerDependencies,
    })) {
      if (version.startsWith("workspace:")) {
        pending.push(dependency);
      } else if (version === "catalog:native-binaries") {
        expected.add(`npm:${dependency}`);
      } else {
        assert.ok(
          dependency !== "vize" && !dependency.startsWith("@vizejs/"),
          `Review the fresh consumer dependency closure for ${dependency}`,
        );
      }
    }
  }
  const config = JSON.parse(
    readFileSync(resolve(root, ".x/support/release/jsr/consumer-deno.json"), "utf8"),
  );
  config.minimumDependencyAge.exclude.sort((left: string, right: string) =>
    left.localeCompare(right),
  );
  assert.deepEqual(config, {
    nodeModulesDir: "none",
    minimumDependencyAge: {
      age: "P1D",
      exclude: [...expected].sort((left, right) => left.localeCompare(right)),
    },
  });
});
