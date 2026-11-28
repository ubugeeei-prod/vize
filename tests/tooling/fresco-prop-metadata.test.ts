import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

import {
  frescoPublicDefaults,
  frescoPublicPropSources,
} from "../../docs/scripts/fresco-public-defaults/contracts.ts";
import {
  frescoPropDocumentationMetadata,
  writeFrescoPropDocumentationMetadata,
} from "../../docs/scripts/fresco-public-defaults/metadata.ts";
import { componentPropDocumentationMetadata } from "../../npm/ui/scripts/reference-docs/component-prop-metadata.ts";
import { documentationContractMetadata } from "../../docs/scripts/generate-contract-metadata.ts";

const root = resolve(import.meta.dirname, "../..");

void test("Fresco hover metadata shares the exact checked public default profiles", () => {
  const metadata = frescoPropDocumentationMetadata();
  assert.equal(metadata.schemaVersion, 1);
  assert.equal(metadata.packageName, "@vizejs/fresco");
  assert.equal(metadata.stability, "incubating");
  assert.equal(metadata.endpoint, "/fresco-props-metadata.json");
  assert.deepEqual(metadata.coverage, {
    status: "partial",
    componentCount: 23,
    propCount: 179,
    optionalPropCount: 160,
    scope:
      "Props of the listed public components; other components, slots, and emitted events are not included",
  });
  assert.deepEqual(
    metadata.components.map(({ name }) => name),
    frescoPublicPropSources().map(({ name }) => name),
  );
  assert.deepEqual(
    metadata.completionItems.map(({ label }) => label),
    metadata.components.map(({ name }) => name),
  );
  const defaults = frescoPublicDefaults();
  for (const component of metadata.components) {
    assert.deepEqual(
      component.props
        .filter(({ optional }) => optional)
        .map(({ name, default: value }) => ({ name, default: value })),
      defaults[component.name]!.map(({ name, runtime }) => ({ name, default: runtime })),
    );
    for (const prop of component.props)
      assert.ok(prop.type && prop.description, `${component.name}.${prop.name}`);
  }
  const tabs = metadata.components.find(({ name }) => name === "Tabs");
  assert.deepEqual(tabs?.typeParameters, ["Value = string"]);
  assert.equal(tabs?.props.find(({ name }) => name === "tabs")?.optional, false);
  assert.equal(tabs?.props.find(({ name }) => name === "tabs")?.default, null);
  assert.equal(tabs?.props.find(({ name }) => name === "underline")?.default, "true");
  const select = metadata.components.find(({ name }) => name === "Select");
  assert.equal(select?.props.find(({ name }) => name === "indicatorEmpty")?.default, '"  "');
  const frameBuffer = metadata.components.find(({ name }) => name === "FrameBuffer");
  assert.deepEqual(frameBuffer?.dependencies, ["npm/fresco/src/protocol.ts"]);
  assert.ok(metadata.sourceHashes["npm/fresco/src/protocol.ts"]);
  const markdown = metadata.components.find(({ name }) => name === "Markdown");
  assert.equal(markdown?.props.length, 7);
  assert.equal(markdown?.props.find(({ name }) => name === "headingFg")?.default, "undefined");
  assert.equal(markdown?.props.find(({ name }) => name === "renderer")?.default, "undefined");
  const slider = metadata.components.find(({ name }) => name === "Slider");
  assert.equal(slider?.props.length, 17);
  assert.equal(slider?.props.find(({ name }) => name === "pageStep")?.default, "undefined");
  assert.equal(
    slider?.props.find(({ name }) => name === "formatValue")?.default,
    "(value) => String(value)",
  );
  for (const [filename, digest] of Object.entries(metadata.sourceHashes))
    assert.equal(
      digest,
      createHash("sha256")
        .update(readFileSync(resolve(root, filename)))
        .digest("hex"),
      filename,
    );
});

void test("missing documentation and changed prop/default enrollment fail metadata generation", () => {
  const filename = "npm/fresco/src/components/Tabs.ts";
  const text = readFileSync(resolve(root, filename), "utf8");
  const defaults = frescoPublicDefaults().Tabs!;
  const audit = (source: string) =>
    componentPropDocumentationMetadata("Tabs", filename, source, defaults);
  const missing = text.replace("Currently active tab value", "");
  assert.notEqual(missing, text);
  assert.throws(() => audit(missing), /Tabs.modelValue: missing prop documentation/u);
  const changedTag = text.replace("@default true", "@default false");
  assert.notEqual(changedTag, text);
  assert.throws(() => audit(changedTag), /Tabs.underline: default source changed/u);
  const changedOptional = text.replace("modelValue?: Value", "modelValue: Value");
  assert.notEqual(changedOptional, text);
  assert.throws(
    () => audit(changedOptional),
    /Tabs.modelValue: unambiguous default documentation required/u,
  );
  assert.throws(
    () => componentPropDocumentationMetadata("Tabs", filename, text, defaults.slice(1)),
    /Tabs.modelValue: stale default enrollment/u,
  );
});

void test("metadata output stays deterministic and linked from the primary contract", () => {
  const directory = mkdtempSync(join(tmpdir(), "vize-fresco-prop-metadata-"));
  try {
    const output = join(directory, "fresco-props-metadata.json");
    writeFrescoPropDocumentationMetadata(output);
    const first = readFileSync(output, "utf8");
    writeFrescoPropDocumentationMetadata(output);
    assert.equal(readFileSync(output, "utf8"), first);
    assert.deepEqual(JSON.parse(first), frescoPropDocumentationMetadata());
    const surface = documentationContractMetadata().surfaces.find(({ id }) => id === "fresco");
    assert.ok(surface && "completionItemsEndpoint" in surface);
    assert.equal(surface.completionItemsEndpoint, "/fresco-props-metadata.json");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

void test("the real docs metadata CLI generates both catalogs", () => {
  const outputs = ["vize-docs-metadata.json", "fresco-props-metadata.json"].map((name) => {
    const filename = resolve(root, "docs/public", name);
    return { name, filename, previous: existsSync(filename) ? readFileSync(filename) : undefined };
  });
  try {
    for (const { filename } of outputs) writeFileSync(filename, '{"stale":true}\n');
    const result = spawnSync(process.execPath, ["docs/scripts/generate-contract-metadata.ts"], {
      cwd: root,
      encoding: "utf8",
      timeout: 20_000,
    });
    assert.equal(result.error, undefined);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    for (const { name, filename } of outputs) {
      const expected =
        name === "vize-docs-metadata.json"
          ? documentationContractMetadata()
          : frescoPropDocumentationMetadata();
      assert.deepEqual(
        JSON.parse(readFileSync(filename, "utf8")),
        expected,
        `${name}: freshly replaced catalog`,
      );
      assert.match(
        readFileSync(resolve(root, "docs/.gitignore"), "utf8"),
        new RegExp(`^public/${name.replaceAll(".", "\\.")}$`, "mu"),
      );
    }
  } finally {
    for (const { filename, previous } of outputs) {
      if (previous) writeFileSync(filename, previous);
      else rmSync(filename, { force: true });
    }
  }
});
