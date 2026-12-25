import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { javascriptPackageDirectories } from "../../.x/support/repository-layout.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const supportedNodeMajors = [22, 24] as const;

interface PackageJson {
  devEngines?: {
    runtime?: {
      name?: string;
      onFail?: string;
      version?: string;
    };
  };
  engines?: Record<string, string>;
  name?: string;
  private?: boolean;
}

test("published npm packages declare Node engines covered by CI", () => {
  const failures: string[] = [];

  for (const { packageDir, packageJson } of readNpmPackages()) {
    if (packageJson.private === true || packageJson.engines?.vscode != null) {
      continue;
    }

    const engine = packageJson.engines?.node;
    if (engine == null) {
      failures.push(`${packageDir}: missing engines.node`);
      continue;
    }

    const floor = parseNodeEngineFloor(engine);
    if (floor == null) {
      failures.push(`${packageDir}: unsupported engines.node ${engine}`);
      continue;
    }

    if (!supportedNodeMajors.includes(floor as (typeof supportedNodeMajors)[number])) {
      failures.push(`${packageDir}: Node ${floor} is not in the CI compatibility matrix`);
    }
  }

  assert.deepEqual(failures, []);
});

test("current and pinned Node runtimes are represented in the support matrix", () => {
  const currentMajor = Number.parseInt(process.versions.node.split(".")[0] ?? "", 10);
  const rootPackage = JSON.parse(
    fs.readFileSync(path.join(root, "package.json"), "utf8"),
  ) as PackageJson;
  const runtime = rootPackage.devEngines?.runtime;
  assert.ok(runtime);
  assert.equal(runtime?.name, "node");
  assert.equal(runtime?.version, "24.14.0");
  assert.equal(runtime?.onFail, "download");
  const pinnedMajor = Number.parseInt(runtime.version?.split(".")[0] ?? "", 10);

  assert.ok(supportedNodeMajors.includes(currentMajor as (typeof supportedNodeMajors)[number]));
  assert.ok(supportedNodeMajors.includes(pinnedMajor as (typeof supportedNodeMajors)[number]));
});

test("Node 22 is the public package floor", () => {
  const floors = new Map<string, number>();
  for (const { packageJson } of readNpmPackages()) {
    if (packageJson.private === true || packageJson.engines?.vscode != null) {
      continue;
    }
    const name = packageJson.name;
    const engine = packageJson.engines?.node;
    assert.ok(name);
    assert.ok(engine);
    floors.set(name, parseNodeEngineFloor(engine) ?? 0);
  }

  for (const [name, floor] of floors) {
    assert.equal(floor, 22, `${name} should stay on the Node 22 floor`);
  }
});

test("Node engine floors retain precise compatible minimum versions", () => {
  for (const engine of [
    "^22 || >=24",
    "^22.13.0 || >=24",
    "^22.18.0 || >=24.11.0",
    ">=22.13.0 || ^24.0.0",
    "^22.13 || >=24.0",
    ">= 22.13.0",
  ]) {
    assert.equal(parseNodeEngineFloor(engine), 22, engine);
  }
  assert.equal(parseNodeEngineFloor("^24.1.2"), 24);
});

test("Node engine floors preserve lower alternatives and refuse unknown range syntax", () => {
  assert.equal(parseNodeEngineFloor("^22.13.0 || >=20.19.0"), 20);
  assert.equal(parseNodeEngineFloor(">=18.0.0 || ^22.13.0 || >=24"), 18);
  assert.equal(parseNodeEngineFloor("^99.0.0"), 99);
  for (const engine of [
    "",
    "22.13.0",
    ">22.13.0",
    "^22.13.0-beta.1",
    "^22.013.0",
    "^22.13.00",
    "^22.13.0 trailing",
    "^22.13.0 || >=unknown",
    "^22.13.0 || *",
    "^22.x",
  ]) {
    assert.equal(parseNodeEngineFloor(engine), null, engine);
  }
});

function readNpmPackages(): Array<{ packageDir: string; packageJson: PackageJson }> {
  // `@vizejs/composable` and the unpublished UI libraries ask for Node 24.
  const packages = javascriptPackageDirectories(root).filter(
    (packageDir) => !/^ui\/(?:compose\/core$|lib\/)/u.test(packageDir),
  );
  return packages.map((packageDir) => {
    const packageJson = JSON.parse(
      fs.readFileSync(path.join(root, packageDir, "package.json"), "utf8"),
    ) as PackageJson;
    return { packageDir, packageJson };
  });
}

function parseNodeEngineFloor(engine: string): number | null {
  const floors = engine.split("||").map((part) => parseSimpleNodeEngineRange(part.trim()));

  if (floors.length === 0 || floors.some((floor) => floor == null)) {
    return null;
  }

  return Math.min(...(floors as number[]));
}

function parseSimpleNodeEngineRange(range: string): number | null {
  const match = range.match(/^(?:>=\s*|\^)(0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*))?)?$/);
  return match == null ? null : Number.parseInt(match[1], 10);
}
