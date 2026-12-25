import { packageScripts } from "./support/package-task-source.ts";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  documentationReleaseNote,
  documentationContractMetadata,
  renderDocumentationContractMetadata,
} from "../../docs/scripts/generate-contract-metadata.ts";
import { COMPOSABLE_CATALOG } from "../../ui/compose/core/src/catalog.ts";
import { uiFamilyCatalog } from "../../ui/ui/src/catalog/family-catalog.ts";
import { documentationSourceContractTests } from "../../docs/scripts/check-source-contracts.ts";
import { jsrPackages } from "../../.x/support/release/jsr/packages.ts";
import { publishedCrates } from "../../.x/support/release/publish_crates/main.ts";
import { rustPackageDirectory } from "../../.x/support/repository-layout.ts";

void test("the published docs contract covers every required product surface", () => {
  const metadata = documentationContractMetadata();
  assert.equal(metadata.schemaVersion, 1);
  assert.equal(metadata.endpoint, "/vize-docs-metadata.json");
  assert.deepEqual(
    metadata.surfaces.map(({ id }) => id),
    ["compose", "ui", "fresco", "patina", "glyph", "davinci", "devtools", "plugins"],
  );

  for (const surface of metadata.surfaces) {
    assert.ok(surface.packageName, `${surface.id} package`);
    assert.ok(surface.documentation, `${surface.id} documentation`);
    assert.ok(surface.installation.package, `${surface.id} install command`);
    assert.ok(surface.evidence.length > 0, `${surface.id} evidence`);
    for (const path of surface.evidence) {
      assert.ok(existsSync(new URL(`../../${path}`, import.meta.url)), `${surface.id}: ${path}`);
    }
  }
});

void test("hover and completion records come from the exact UI and Compose catalogs", () => {
  const metadata = documentationContractMetadata();
  const compose = metadata.surfaces.find(({ id }) => id === "compose");
  const ui = metadata.surfaces.find(({ id }) => id === "ui");
  assert.ok(compose && "completionItems" in compose);
  assert.ok(ui && "completionItems" in ui);
  assert.deepEqual(
    compose.completionItems.map(({ label }) => label),
    COMPOSABLE_CATALOG.utilities.map(({ name }) => name),
  );
  assert.deepEqual(
    ui.completionItems.map(({ label }) => label),
    uiFamilyCatalog.map(({ title }) => title),
  );
  assert.equal(
    new Set(compose.completionItems.map(({ label }) => label)).size,
    compose.completionItems.length,
  );
  assert.equal(
    new Set(ui.completionItems.map(({ label }) => label)).size,
    ui.completionItems.length,
  );
});

void test("installation claims follow the release inventory and preserve workspace-only packages", () => {
  const metadata = documentationContractMetadata();
  for (const surface of metadata.surfaces) {
    if (!("distribution" in surface.installation) || surface.packageName.startsWith("vize_"))
      continue;
    const published = jsrPackages.some((entry) => entry.npmName === surface.packageName);
    assert.equal(surface.installation.distribution, published ? "registry" : "workspace");
    assert.equal(
      surface.installation.package,
      published
        ? `pnpm add ${surface.packageName}`
        : `pnpm add '${surface.packageName}@workspace:*'`,
    );
  }
  const devtools = metadata.surfaces.find(({ id }) => id === "devtools");
  assert.ok(devtools && "distribution" in devtools.installation);
  assert.equal(devtools.installation.distribution, "workspace");
  assert.match(
    readFileSync(new URL("../../inspector/devtools/README.md", import.meta.url), "utf8"),
    /workspace-only and has not been published/u,
  );
});

void test("Rust installation claims follow the crate release inventory", () => {
  const metadata = documentationContractMetadata();
  const read = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
  const installations = Object.fromEntries(
    metadata.surfaces
      .filter(({ packageName }) => packageName.startsWith("vize_"))
      .map(({ packageName, installation }) => {
        const unpublished = /^publish = false$/mu.test(
          read(
            `${rustPackageDirectory(fileURLToPath(new URL("../../", import.meta.url)), packageName)}/Cargo.toml`,
          ),
        );
        assert.equal(publishedCrates.includes(packageName), !unpublished, packageName);
        return [packageName, installation];
      }),
  );
  assert.deepEqual(installations, {
    vize_linter: { distribution: "registry", package: "cargo add vize_linter" },
    vize_formatter: { distribution: "registry", package: "cargo add vize_formatter" },
  });
  assert.ok(
    read("docs/content/guide/formatter.md").includes(installations.vize_formatter!.package),
  );
});

void test("docs builds publish a deterministic machine-readable endpoint", () => {
  const rendered = renderDocumentationContractMetadata();
  assert.deepEqual(JSON.parse(rendered), documentationContractMetadata());
  assert.equal(rendered, renderDocumentationContractMetadata());
  assert.match(documentationReleaseNote(), /8 product surfaces and 489 source-owned completion/u);

  const packageJson = JSON.parse(
    readFileSync(new URL("../../docs/package.json", import.meta.url), "utf8"),
  ) as {
    scripts: Record<string, string>;
  };
  assert.equal(
    packageScripts("docs", packageJson.scripts)["generate:metadata"],
    "node ./scripts/generate-contract-metadata.ts",
  );
  for (const script of ["dev", "build"]) {
    const command = packageScripts("docs", packageJson.scripts)[script] ?? "";
    assert.match(command, /pnpm generate:metadata/u);
    assert.ok(command.startsWith("pnpm check:contracts && "), `${script}: check before generation`);
  }
  assert.equal(
    packageScripts("docs", packageJson.scripts)["check:contracts"],
    "node ./scripts/check-source-contracts.ts",
  );
  assert.deepEqual(
    documentationContractMetadata().acceptance.sourceContracts.tests,
    documentationSourceContractTests,
  );
  assert.match(
    readFileSync(new URL("../../docs/.gitignore", import.meta.url), "utf8"),
    /^public\/vize-docs-metadata\.json$/mu,
  );
});
