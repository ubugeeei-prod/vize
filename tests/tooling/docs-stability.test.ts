import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { inRustRoots, javascriptRoots } from "../../.x/support/repository-layout.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const npmStabilityLink =
  "https://github.com/ubugeeei-prod/vize/blob/main/docs/content/stability.md#package-support-tiers";
const rustStabilityLink =
  "https://github.com/ubugeeei-prod/vize/blob/main/docs/content/stability.md#rust-crate-support-tiers";

type CargoPackage = {
  manifest_path: string;
  metadata: { vize?: { stability?: string } };
  name: string;
  publish: string[] | null;
  readme: string | null;
  targets: Array<{ crate_types: string[]; kind: string[]; src_path: string }>;
};

type NpmPackage = {
  engines?: { node?: string };
  filePath: string;
  metadata?: { vize?: { stability?: string; stabilityDocs?: string } };
  name: string;
  private?: boolean;
  publishConfig?: { access?: string };
};

type NpmPackageRow = {
  contract: string;
  packageName: string;
  tier: string;
};

type RustCrateRow = {
  audience: string;
  crateName: string;
  deprecation: string;
  entrypoint: string;
  tier: string;
};

test("documented Node ranges match package engines", () => {
  const stability = fs.readFileSync(path.join(root, "docs/content/stability.md"), "utf8");
  const ranges = [...stability.matchAll(/`(\^\d+[^`]*)`/g)].map((match) => match[1]);
  const engines = new Set(collectPublicNpmPackages().map((pkg) => pkg.engines?.node));
  for (const range of ranges) assert.ok(engines.has(range), `${range} is a declared engine range`);
});

test("npm package support table matches package metadata", () => {
  const stability = fs.readFileSync(path.join(root, "docs/content/stability.md"), "utf8");
  const table = stability.match(
    /## Package Support Tiers(?<body>[\s\S]*?)## Rust Crate Support Tiers/,
  )?.groups?.body;
  assert.ok(table, "missing checked npm package support table");

  const rows = table
    .split("\n")
    .filter((line) =>
      /^\| (Alpha-supported|Compatibility preview|Experimental(?: \(workspace only\))?|Incubating)\s+\|/.test(
        line,
      ),
    )
    .flatMap(parseNpmPackageRows);
  const rowsByPackage = new Map<string, NpmPackageRow>();
  for (const row of rows) {
    assert.equal(
      rowsByPackage.has(row.packageName),
      false,
      `${row.packageName} must have exactly one package support row`,
    );
    rowsByPackage.set(row.packageName, row);
  }

  const publicPackages = collectPublicNpmPackages();
  assert.deepEqual(
    [...rowsByPackage.keys()].toSorted(),
    publicPackages.map((pkg) => pkg.name).toSorted(),
  );
  assert.deepEqual(
    rows
      .filter((row) => row.tier === "Experimental (workspace only)")
      .map((row) => row.packageName)
      .toSorted(),
    [
      "@vizejs/data",
      "@vizejs/devtools",
      "@vizejs/lib-button",
      "@vizejs/lib-dialog",
      "@vizejs/lib-events",
      "@vizejs/lib-fetch",
      "@vizejs/lib-query",
      "@vizejs/lib-state",
      "@vizejs/lib-validation",
      "@vizejs/parcel-transformer",
      "@vizejs/router",
      "@vizejs/state",
      "@vizejs/turbopack-plugin",
      "@vizejs/typescript-vue-plugin",
      "@vizejs/volar-plugin",
      "eslint-plugin-vize",
      "prettier-plugin-vize",
    ],
  );

  const tierLabels = new Map([
    ["alpha-supported", "Alpha-supported"],
    ["compatibility-preview", "Compatibility preview"],
    ["experimental", "Experimental"],
    ["incubating", "Incubating"],
  ]);

  for (const pkg of publicPackages) {
    const stabilityMetadata = pkg.metadata?.vize?.stability;
    assert.ok(stabilityMetadata, `${pkg.name} must declare metadata.vize.stability`);
    assert.equal(
      pkg.metadata?.vize?.stabilityDocs,
      npmStabilityLink,
      `${pkg.name} must link the checked npm support table`,
    );
    assert.ok(tierLabels.has(stabilityMetadata), `${pkg.name} uses an unknown stability tier`);

    const row = rowsByPackage.get(pkg.name);
    assert.ok(row, `missing npm support row for ${pkg.name}`);
    assert.equal(
      row.tier === "Experimental (workspace only)" ? "Experimental" : row.tier,
      tierLabels.get(stabilityMetadata),
      `${pkg.name} tier drift`,
    );
    assert.ok(row.contract, `${pkg.name} must inherit a documented support contract`);
  }
});

test("Rust crate stability table matches Cargo metadata and crate documentation", () => {
  const stability = fs.readFileSync(path.join(root, "docs/content/stability.md"), "utf8");
  const table = stability.match(
    /<!-- rust-crate-support:start -->(?<body>[\s\S]*?)<!-- rust-crate-support:end -->/,
  )?.groups?.body;
  assert.ok(table, "missing checked Rust crate support table");

  const rows = table
    .split("\n")
    .filter((line) => /^\| `vize_[^`]+`/.test(line))
    .map(parseRustCrateRow);
  const rowsByCrate = new Map(rows.map((row) => [row.crateName, row]));
  assert.equal(rowsByCrate.size, rows.length, "each publishable crate must have exactly one row");

  const metadata = JSON.parse(
    execFileSync("cargo", ["metadata", "--no-deps", "--format-version", "1"], {
      cwd: root,
      encoding: "utf8",
    }),
  ) as { packages: CargoPackage[] };
  const publishableCrates = metadata.packages.filter(
    (pkg) =>
      inRustRoots(path.relative(root, pkg.manifest_path).split(path.sep).join("/")) &&
      (pkg.publish === null || pkg.publish.length > 0),
  );

  assert.deepEqual(
    [...rowsByCrate.keys()].toSorted(),
    publishableCrates.map((pkg) => pkg.name).toSorted(),
  );

  const tierLabels = new Map([
    ["alpha-supported", "Alpha-supported"],
    ["compatibility-preview", "Compatibility preview"],
    ["experimental", "Experimental"],
    ["incubating", "Incubating"],
  ]);

  for (const pkg of publishableCrates) {
    const row = rowsByCrate.get(pkg.name);
    assert.ok(row, `missing support row for ${pkg.name}`);
    const tier = pkg.metadata.vize?.stability;
    assert.ok(tier, `${pkg.name} must declare package.metadata.vize.stability`);
    assert.equal(row.tier, tierLabels.get(tier), `${pkg.name} tier drift`);
    assert.ok(row.audience, `${pkg.name} must name its intended audience`);
    assert.match(row.entrypoint, /^`vize_[^`]+/);
    assert.ok(row.deprecation, `${pkg.name} must define a deprecation policy`);

    assert.ok(pkg.readme, `${pkg.name} must ship a README`);
    const readmePath = path.resolve(path.dirname(pkg.manifest_path), pkg.readme);
    assert.match(fs.readFileSync(readmePath, "utf8"), new RegExp(escapeRegExp(rustStabilityLink)));

    if (tier === "experimental" || tier === "incubating") {
      const documentedTarget = pkg.targets.find(
        (target) =>
          target.kind.includes("lib") ||
          target.kind.includes("proc-macro") ||
          target.crate_types.includes("rlib") ||
          target.crate_types.includes("proc-macro"),
      );
      assert.ok(documentedTarget, `${pkg.name} must expose a documented library target`);
      assert.match(
        fs.readFileSync(documentedTarget.src_path, "utf8"),
        new RegExp(`\\*\\*${tier === "experimental" ? "Experimental" : "Incubating"}`),
        `${pkg.name} rustdoc must disclose its ${tier} status`,
      );
    }
  }
});

function collectPublicNpmPackages(): NpmPackage[] {
  return javascriptRoots
    .flatMap((directory) => collectPackageManifestPaths(path.join(root, directory)))
    .map((filePath) => {
      const packageJson = JSON.parse(fs.readFileSync(filePath, "utf8")) as Omit<
        NpmPackage,
        "filePath"
      >;
      return { ...packageJson, filePath };
    })
    .filter((pkg) => pkg.private !== true && pkg.publishConfig?.access === "public");
}

function collectPackageManifestPaths(dir: string): string[] {
  const manifests: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const entryPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      manifests.push(...collectPackageManifestPaths(entryPath));
    } else if (entry.name === "package.json") {
      manifests.push(entryPath);
    }
  }
  return manifests;
}

function parseNpmPackageRows(line: string): NpmPackageRow[] {
  const cells = line
    .split("|")
    .slice(1, -1)
    .map((cell) => cell.trim());
  assert.equal(cells.length, 3, `invalid npm support table row: ${line}`);

  const packageNames = [...cells[1].matchAll(/`(?<name>[^`]+)`/g)].map((match) => {
    const packageName = match.groups?.name;
    assert.ok(packageName, `invalid package name in support table: ${cells[1]}`);
    return packageName;
  });
  assert.ok(packageNames.length > 0, `missing package names in support table row: ${line}`);

  return packageNames.map((packageName) => ({
    packageName,
    tier: cells[0],
    contract: cells[2],
  }));
}

function parseRustCrateRow(line: string): RustCrateRow {
  const cells = line
    .split("|")
    .slice(1, -1)
    .map((cell) => cell.trim());
  assert.equal(cells.length, 5, `invalid Rust support table row: ${line}`);
  const crateName = cells[0].match(/^`(?<name>vize_[^`]+)`$/)?.groups?.name;
  assert.ok(crateName, `invalid crate name in support table: ${cells[0]}`);
  return {
    crateName,
    tier: cells[1],
    audience: cells[2],
    entrypoint: cells[3],
    deprecation: cells[4],
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
