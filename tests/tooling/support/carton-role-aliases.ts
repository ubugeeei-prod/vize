import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertDependencyReport,
  inspectLevelDependencies,
} from "../../../.x/support/compat/next/level-dependencies.ts";
import { policy, withMetadata } from "./stage-identifiers.ts";

for (const alias of ["vize_carton", "vize-carton"]) {
  for (const extra of [
    {},
    { kind: "build" as const },
    { optional: true },
    { target: "cfg(windows)" },
  ]) {
    test(`Carton aliases cannot replace the physical owner: ${alias} ${JSON.stringify(extra)}`, () => {
      withMetadata(
        ["vize_shared_lib", "vize_carton", "helper"],
        [{ from: "vize_shared_lib", to: "helper", alias, ...extra }],
        (metadata) => {
          assert.throws(() => inspectLevelDependencies(metadata, policy), /physical stage owner/u);
        },
      );
    });
  }

  test(`Carton alias ownership is checked through helpers: ${alias}`, () => {
    withMetadata(
      ["vize_shared_lib", "vize_carton", "middle", "helper"],
      [
        { from: "vize_shared_lib", to: "middle" },
        { from: "middle", to: "helper", alias },
      ],
      (metadata) => {
        assert.throws(() => inspectLevelDependencies(metadata, policy), /physical stage owner/u);
      },
    );
  });

  test(`Carton dev-only oracle aliases stay outside stage declarations: ${alias}`, () => {
    withMetadata(
      ["vize_shared_lib", "vize_carton", "helper"],
      [{ from: "vize_shared_lib", to: "helper", alias, kind: "dev" }],
      (metadata) => {
        const report = inspectLevelDependencies(metadata, policy);
        assertDependencyReport(report);
        assert.deepEqual(report.aliases, {});
        assert.deepEqual(
          report.roots.map(({ name }) => name),
          ["vize_shared_lib"],
        );
      },
    );
  });

  test(`Carton canonical aliases preserve ownership and protected roots: ${alias}`, () => {
    withMetadata(
      ["vize_shared_lib", "vize_carton", "application"],
      [{ from: "application", to: "vize_carton", alias }],
      (metadata) => {
        const report = inspectLevelDependencies(metadata, policy);
        assertDependencyReport(report);
        assert.deepEqual(report.aliases, { [alias]: "vize_carton" });
        assert.deepEqual(
          report.roots.map(({ name }) => name),
          ["vize_shared_lib"],
        );
      },
    );
  });
}
