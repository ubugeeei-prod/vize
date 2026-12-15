import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import { typecheckUnits, type TypecheckTarget } from "../fixtures/typecheck-targets.ts";
import { realProjectRegistryPath } from "../github/real-project-matrix-plan.ts";

interface Fixture {
  id: string;
  revision: string;
  coverage: string[];
  expectedVueFileCount?: number;
  typecheckPerformance?: { targets?: TypecheckTarget[] };
}

const requiredTools = [
  "compiler",
  "formatter",
  "linter",
  "lsp",
  "syntax-highlighter",
  "typechecker",
];

// A registry entry can have multiple independently configured checker targets.
// A zero-SFC fixture still requires evidence on its actual sources.
export function realProjectInventory(root: string) {
  const bytes = readFileSync(path.join(root, realProjectRegistryPath));
  const registry = JSON.parse(bytes.toString("utf8")) as {
    requiredToolCoverage: string[];
    projects: Fixture[];
  };
  assert.deepEqual(registry.requiredToolCoverage.toSorted(), requiredTools);
  assert.ok(registry.projects.length > 0);
  const targets = new Set<string>();
  const projects = registry.projects.map((fixture) => {
    assert.match(fixture.id, /^[a-z0-9][a-z0-9-]*$/u);
    assert.match(fixture.revision, /^[a-f0-9]{40}$/u, fixture.id);
    assert.deepEqual(fixture.coverage.toSorted(), requiredTools, fixture.id);
    const typecheckTargets = typecheckUnits(fixture).map(({ id }) => id);
    for (const id of typecheckTargets) {
      assert.ok(!targets.has(id), `Duplicate real-project target: ${id}`);
      targets.add(id);
    }
    return {
      id: fixture.id,
      revision: fixture.revision,
      typecheckTargets,
      requiresNonSfcInputs: fixture.expectedVueFileCount === 0,
    };
  });
  return {
    registry: realProjectRegistryPath,
    registrySha256: createHash("sha256").update(bytes).digest("hex"),
    requiredTools,
    projectCount: projects.length,
    typecheckTargetCount: targets.size,
    projects,
  };
}
