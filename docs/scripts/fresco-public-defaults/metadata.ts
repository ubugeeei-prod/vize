/** Publish prop types, summaries, and checked defaults from the exact admitted sources. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { componentPropDocumentationMetadata } from "../../../npm/ui/scripts/reference-docs/component-prop-metadata.ts";
import { frescoPublicDefaults, frescoPublicPropSources } from "./contracts.ts";

const root = resolve(import.meta.dirname, "../../..");

/** Data only; source readers are deliberately outside the release-note import graph. */
export function frescoPropDocumentationMetadata() {
  const manifest = JSON.parse(readFileSync(resolve(root, "npm/fresco/package.json"), "utf8")) as {
    name: string;
    metadata?: { vize?: { stability?: string } };
  };
  const defaults = frescoPublicDefaults();
  const components = frescoPublicPropSources().map(
    ({ name, source, contract, count, dependencies }) => {
      const text = readFileSync(resolve(root, contract), "utf8");
      const records = defaults[name];
      assert.ok(records, `${name}: enrolled public defaults`);
      assert.equal(records.length, count, `${name}: complete optional inputs`);
      return {
        name,
        source,
        contract,
        dependencies,
        ...componentPropDocumentationMetadata(name, contract, text, records),
      };
    },
  );
  const files = [
    ...new Set([
      "npm/fresco/package.json",
      "docs/scripts/fresco-public-defaults/contracts.ts",
      "docs/scripts/fresco-public-defaults/metadata.ts",
      "npm/ui/scripts/reference-docs/component-defaults.ts",
      "npm/ui/scripts/reference-docs/sfc-component-defaults.ts",
      "npm/ui/scripts/reference-docs/compiled-sfc-defaults.ts",
      "npm/ui/scripts/reference-docs/component-prop-metadata.ts",
      "npm/ui/scripts/reference-docs/component-prop-interface.ts",
      "npm/ui/scripts/reference-docs/ts-scope.ts",
      ...components.flatMap(({ source, contract, dependencies }) => [
        source,
        contract,
        ...dependencies,
      ]),
    ]),
  ].sort();
  return {
    schemaVersion: 1,
    endpoint: "/fresco-props-metadata.json",
    packageName: manifest.name,
    stability: manifest.metadata?.vize?.stability ?? "unknown",
    coverage: {
      status: "partial",
      componentCount: components.length,
      propCount: components.reduce((total, component) => total + component.props.length, 0),
      optionalPropCount: components.reduce(
        (total, component) => total + component.props.filter((prop) => prop.optional).length,
        0,
      ),
      scope:
        "Props of the listed public components; other components, slots, and emitted events are not included",
    },
    verification: {
      command: "node docs/scripts/check-fresco-public-defaults.ts",
      artifact: "docs-render-evidence/fresco-public-defaults",
      boundary: "Fresh production package exports and real Fresco JS renderer/protocol projection",
    },
    sourceHashes: Object.fromEntries(
      files.map((filename) => [
        filename,
        createHash("sha256")
          .update(readFileSync(resolve(root, filename)))
          .digest("hex"),
      ]),
    ),
    components,
    completionItems: components.map(({ name, source }) => ({
      label: name,
      detail: `${manifest.name}/components`,
      documentation: `https://github.com/ubugeeei-prod/vize/blob/main/${source}`,
    })),
  } as const;
}

/** Write the same source-derived catalog used by tooling and build-time acceptance. */
export function writeFrescoPropDocumentationMetadata(
  filename = resolve(root, "docs/public/fresco-props-metadata.json"),
): void {
  writeFileSync(filename, `${JSON.stringify(frescoPropDocumentationMetadata(), null, 2)}\n`);
}
