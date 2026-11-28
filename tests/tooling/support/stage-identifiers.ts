import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type {
  CargoMetadata,
  CargoPackage,
} from "../../../tools/support/compat/davinci/directory-dependencies.ts";
import {
  assertDependencyReport,
  inspectLevelDependencies,
} from "../../../tools/support/compat/davinci/level-dependencies.ts";
import { inspectStageDependencies } from "../../../tools/support/compat/davinci/stage-dependencies.ts";

interface Package extends CargoPackage {
  readonly targets: readonly { readonly name: string; readonly kind: readonly string[] }[];
}
interface Metadata extends CargoMetadata {
  readonly packages: readonly Package[];
}
interface Declaration {
  readonly from: string;
  readonly to: string;
  readonly alias?: string;
  readonly kind?: "build" | "dev";
  readonly optional?: boolean;
  readonly target?: string;
}
interface Target {
  readonly kind: "lib" | "bin" | "test" | "example" | "bench";
  readonly name: string;
  readonly procMacro?: boolean;
}

export const policy = {
  schema: "vize.level-dependency-allowlist",
  version: 1,
  baselineRevision: "a".repeat(40),
  entries: [],
};

/** Real local Cargo declarations, without compiling or fetching any package. */
export function withMetadata(
  names: readonly string[],
  declarations: readonly Declaration[],
  check: (metadata: Metadata) => void,
  targets: Readonly<Record<string, Target>> = {},
): void {
  const root = mkdtempSync(path.join(tmpdir(), "vize-stage-identifiers-"));
  const directories = names.map((_, index) => `p${index}`);
  const quote = JSON.stringify;
  try {
    writeFileSync(
      path.join(root, "Cargo.toml"),
      `[workspace]\nmembers=${quote(directories)}\nresolver="3"\n`,
    );
    for (const [index, name] of names.entries()) {
      const directory = path.join(root, `p${index}`);
      mkdirSync(path.join(directory, "src"), { recursive: true });
      const target = targets[name];
      if (target?.kind !== "bin") writeFileSync(path.join(directory, "src/lib.rs"), "");
      let manifest = `[package]\nname=${quote(name)}\nversion="0.0.0"\nedition="2024"\n`;
      if (target?.kind === "lib") {
        manifest += `[lib]\nname=${quote(target.name)}\n`;
        if (target.procMacro) manifest += "proc-macro=true\n";
      } else if (target) {
        writeFileSync(path.join(directory, "target.rs"), "fn main() {}\n");
        manifest += `[[${target.kind}]]\nname=${quote(target.name)}\npath="target.rs"\n`;
      }
      const groups = new Map<string, string[]>();
      for (const declaration of declarations.filter((entry) => entry.from === name)) {
        const section = declaration.kind ? `${declaration.kind}-dependencies` : "dependencies";
        const table = declaration.target
          ? `target.${quote(declaration.target)}.${section}`
          : section;
        const destination = directories[names.indexOf(declaration.to)];
        assert.ok(destination, declaration.to);
        const entries = groups.get(table) ?? [];
        entries.push(
          `${quote(declaration.alias ?? declaration.to)}={package=${quote(declaration.to)},path=${quote(`../${destination}`)},optional=${declaration.optional ?? false}}`,
        );
        groups.set(table, entries);
      }
      for (const [table, entries] of groups) manifest += `[${table}]\n${entries.join("\n")}\n`;
      writeFileSync(path.join(directory, "Cargo.toml"), manifest);
    }
    const metadata = JSON.parse(
      execFileSync(
        "cargo",
        ["metadata", "--offline", "--locked", "--no-deps", "--format-version", "1"],
        {
          cwd: root,
          encoding: "utf8",
        },
      ),
    ) as Metadata;
    check(metadata);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

for (const alias of ["vize-l5", "vize-l5-derive", "vize-l4-to-l5"]) {
  for (const extra of [
    {},
    { kind: "build" as const },
    { optional: true },
    { target: "cfg(windows)" },
  ]) {
    test(`Cargo retains unregistered stage alias ${alias} ${JSON.stringify(extra)}`, () => {
      withMetadata(
        ["vize_l0", "helper"],
        [{ from: "vize_l0", to: "helper", alias, ...extra }],
        (metadata) => {
          const report = inspectLevelDependencies(metadata, policy);
          assert.deepEqual(report.aliases, { [alias]: "helper" });
          assert.deepEqual(
            report.stageViolations.toSorted((a, b) => a.root.localeCompare(b.root)),
            [
              {
                root: "helper",
                path: ["helper"],
                kind: null,
                target: null,
                reason: "unregistered-stage",
              },
              {
                root: "vize_l0",
                path: ["vize_l0", "helper"],
                kind: extra.kind ?? null,
                target: extra.target ?? null,
                reason: "forbidden-stage-edge",
              },
            ],
          );
          assert.deepEqual(
            inspectStageDependencies(metadata, report.aliases),
            report.stageViolations,
          );
          assert.throws(
            () => assertDependencyReport(report),
            /forbidden level dependency direction/u,
          );
        },
      );
    });
  }
}

test("a real known hyphen alias retains its raw name and actual owner", () => {
  withMetadata(
    ["vize_l1", "helper"],
    [{ from: "vize_l1", to: "helper", alias: "vize-l0" }],
    (metadata) => {
      const report = inspectLevelDependencies(metadata, policy);
      assert.deepEqual(report.aliases, { "vize-l0": "helper" });
      assert.deepEqual(report.stageViolations, []);
      assertDependencyReport(report);
    },
  );
});

test("a known hyphen alias cannot hide the actual legacy package owner", () => {
  withMetadata(
    ["vize_l1", "vize_relief"],
    [{ from: "vize_l1", to: "vize_relief", alias: "vize-l0" }],
    (metadata) => {
      assert.throws(
        () => inspectLevelDependencies(metadata, policy),
        /level alias hides a legacy package/u,
      );
    },
  );
});

for (const owner of ["vize_l2", "vize-l2"]) {
  test(`a hyphen alias cannot replace physical owner ${owner}`, () => {
    withMetadata(
      ["vize_l3", owner, "helper"],
      [{ from: "vize_l3", to: "helper", alias: "vize-l2" }],
      (metadata) => {
        assert.throws(() => inspectLevelDependencies(metadata, policy), /physical stage owner/u);
        assert.throws(
          () => inspectStageDependencies(metadata, { "vize-l2": "helper" }),
          /physical stage owner/u,
        );
      },
    );
  });
}

test("normalized aliases cannot claim different owners across real Cargo consumers", () => {
  withMetadata(
    ["vize_l4", "other", "helper_a", "helper_b"],
    [
      { from: "vize_l4", to: "helper_a", alias: "vize_l1" },
      { from: "other", to: "helper_b", alias: "vize-l1" },
    ],
    (metadata) => {
      assert.throws(
        () => inspectLevelDependencies(metadata, policy),
        /ambiguous level alias owner/u,
      );
      assert.throws(
        () => inspectStageDependencies(metadata, { vize_l1: "helper_a", "vize-l1": "helper_b" }),
        /ambiguous level alias owner/u,
      );
    },
  );
});

test("different raw alias spellings can share the same reviewed physical owner", () => {
  withMetadata(
    ["vize_l4", "other", "helper"],
    [
      { from: "vize_l4", to: "helper", alias: "vize_l1" },
      { from: "other", to: "helper", alias: "vize-l1" },
    ],
    (metadata) => {
      const report = inspectLevelDependencies(metadata, policy);
      assert.deepEqual(report.aliases, { vize_l1: "helper", "vize-l1": "helper" });
      assert.deepEqual(report.stageViolations, []);
      assertDependencyReport(report);
    },
  );
});

test("physical hyphen stages use their registered roles while retaining raw package names", () => {
  withMetadata(["vize-l1", "vize-l0"], [{ from: "vize-l1", to: "vize-l0" }], (metadata) => {
    assert.deepEqual(
      metadata.packages
        .toSorted((a, b) => a.name.localeCompare(b.name))
        .map((pkg) => [pkg.name, pkg.targets[0]?.name]),
      [
        ["vize-l0", "vize_l0"],
        ["vize-l1", "vize_l1"],
      ],
    );
    const report = inspectLevelDependencies(metadata, policy);
    assert.deepEqual(
      report.roots.map((root) => root.name),
      ["vize-l0", "vize-l1"],
    );
    assert.deepEqual(report.aliases, { "vize-l0": "vize-l0" });
    assert.deepEqual(report.stageViolations, []);
    assertDependencyReport(report);
  });
});

test("an unknown physical hyphen stage requires an explicit role", () => {
  withMetadata(["vize-l5"], [], (metadata) => {
    const report = inspectLevelDependencies(metadata, policy);
    assert.deepEqual(report.stageViolations, [
      {
        root: "vize-l5",
        path: ["vize-l5"],
        kind: null,
        target: null,
        reason: "unregistered-stage",
      },
    ]);
    assert.throws(() => assertDependencyReport(report), /forbidden level dependency direction/u);
  });
});

test("different physical Cargo packages cannot own the same normalized stage identifier", () => {
  withMetadata(["vize_l0", "vize-l0"], [], (metadata) => {
    assert.throws(
      () => inspectLevelDependencies(metadata, policy),
      /ambiguous physical stage owner/u,
    );
    assert.throws(() => inspectStageDependencies(metadata), /ambiguous physical stage owner/u);
  });
});

test("reverse-edge diagnostics retain raw Cargo stage names", () => {
  withMetadata(["vize-l0", "vize-l4"], [{ from: "vize-l0", to: "vize-l4" }], (metadata) => {
    const report = inspectLevelDependencies(metadata, policy);
    assert.deepEqual(report.stageViolations, [
      {
        root: "vize-l0",
        path: ["vize-l0", "vize-l4"],
        kind: null,
        target: null,
        reason: "forbidden-stage-edge",
      },
    ]);
    assert.throws(() => assertDependencyReport(report), /forbidden level dependency direction/u);
  });
});

test("a real dev-only hyphen alias remains an excluded differential oracle", () => {
  withMetadata(
    ["vize_l0", "helper"],
    [{ from: "vize_l0", to: "helper", alias: "vize-l5", kind: "dev" }],
    (metadata) => {
      const report = inspectLevelDependencies(metadata, policy);
      assert.deepEqual(report.aliases, {});
      assert.deepEqual(report.stageViolations, []);
      assertDependencyReport(report);
    },
  );
});

test("an unregistered library target retains its actual Cargo package owner", () => {
  withMetadata(
    ["vize_l0", "helper"],
    [{ from: "vize_l0", to: "helper" }],
    (metadata) => {
      const report = inspectLevelDependencies(metadata, policy);
      assert.deepEqual(report.aliases, {});
      assert.deepEqual(
        report.stageViolations.toSorted((a, b) => a.root.localeCompare(b.root)),
        [
          {
            root: "helper",
            path: ["helper"],
            kind: null,
            target: null,
            reason: "unregistered-stage",
          },
          {
            root: "vize_l0",
            path: ["vize_l0", "helper"],
            kind: null,
            target: null,
            reason: "forbidden-stage-edge",
          },
        ],
      );
      assert.throws(() => assertDependencyReport(report), /forbidden level dependency direction/u);
    },
    { helper: { kind: "lib", name: "vize_l5" } },
  );
});

for (const alias of [undefined, "vize-l0"]) {
  test(`a registered library target keeps its actual owner with alias ${alias ?? "absent"}`, () => {
    withMetadata(
      ["vize_l1", "helper"],
      [{ from: "vize_l1", to: "helper", alias }],
      (metadata) => {
        const report = inspectLevelDependencies(metadata, policy);
        assert.deepEqual(report.aliases, alias ? { [alias]: "helper" } : {});
        assert.deepEqual(
          report.roots.map((root) => root.name),
          ["helper", "vize_l1"],
        );
        assert.deepEqual(report.stageViolations, []);
        assertDependencyReport(report);
        assert.throws(
          () => inspectLevelDependencies(metadata, policy, ["helper"]),
          /level root cannot be repeated as a product root/u,
        );
      },
      { helper: { kind: "lib", name: "vize_l0" } },
    );
  });
}

test("a library target cannot replace another physical stage owner", () => {
  withMetadata(
    ["vize_l0", "helper"],
    [],
    (metadata) => {
      assert.throws(
        () => inspectLevelDependencies(metadata, policy),
        /ambiguous physical stage owner/u,
      );
    },
    { helper: { kind: "lib", name: "vize_l0" } },
  );
});

test("a physical package and its library cannot claim different stage roles", () => {
  withMetadata(
    ["vize_l1"],
    [],
    (metadata) => {
      assert.throws(
        () => inspectLevelDependencies(metadata, policy),
        /conflicting physical stage identities/u,
      );
    },
    { vize_l1: { kind: "lib", name: "vize_l2" } },
  );
});

test("a renamed dependency cannot hide the actual library-target owner", () => {
  withMetadata(
    ["vize_l1", "owner", "helper"],
    [{ from: "vize_l1", to: "helper", alias: "vize_l0" }],
    (metadata) => {
      assert.throws(() => inspectLevelDependencies(metadata, policy), /physical stage owner/u);
    },
    { owner: { kind: "lib", name: "vize_l0" } },
  );
});

test("a library target and a renamed dependency cannot assign one owner two roles", () => {
  withMetadata(
    ["vize_l2", "helper"],
    [{ from: "vize_l2", to: "helper", alias: "vize_l1" }],
    (metadata) => {
      assert.throws(
        () => inspectLevelDependencies(metadata, policy),
        /ambiguous level alias owner/u,
      );
    },
    { helper: { kind: "lib", name: "vize_l0" } },
  );
});

for (const kind of ["bin", "test", "example", "bench"] as const) {
  test(`a Cargo ${kind} target cannot invent a shipping library stage`, () => {
    withMetadata(
      ["vize_l0", "helper"],
      [],
      (metadata) => {
        const report = inspectLevelDependencies(metadata, policy);
        assert.deepEqual(report.stageViolations, []);
        assert.deepEqual(
          report.roots.map((root) => root.name),
          ["vize_l0"],
        );
        assertDependencyReport(report);
      },
      { helper: { kind, name: "vize_l5" } },
    );
  });
}

for (const name of ["vize_l0_derive", "vize_l5_derive"]) {
  test(`real proc-macro target ${name} retains its declared role boundary`, () => {
    withMetadata(
      ["vize_l0", "helper"],
      [{ from: "vize_l0", to: "helper" }],
      (metadata) => {
        assert.deepEqual(metadata.packages.find((pkg) => pkg.name === "helper")?.targets[0]?.kind, [
          "proc-macro",
        ]);
        const report = inspectLevelDependencies(metadata, policy);
        if (name === "vize_l0_derive") {
          assert.deepEqual(report.stageViolations, []);
          assertDependencyReport(report);
        } else {
          assert.deepEqual(
            report.stageViolations.toSorted((a, b) => a.root.localeCompare(b.root)),
            [
              {
                root: "helper",
                path: ["helper"],
                kind: null,
                target: null,
                reason: "unregistered-stage",
              },
              {
                root: "vize_l0",
                path: ["vize_l0", "helper"],
                kind: null,
                target: null,
                reason: "forbidden-stage-edge",
              },
            ],
          );
          assert.throws(
            () => assertDependencyReport(report),
            /forbidden level dependency direction/u,
          );
        }
      },
      { helper: { kind: "lib", name, procMacro: true } },
    );
  });
}

for (const missing of ["targets", "kind", "empty-kind"]) {
  test(`missing real Cargo ${missing} evidence fails closed`, () => {
    withMetadata(["vize_l0", "helper"], [], (metadata) => {
      const incomplete = structuredClone(metadata);
      const owner = incomplete.packages.find((pkg) => pkg.name === "helper");
      assert.ok(owner);
      if (missing === "targets") Reflect.deleteProperty(owner, "targets");
      else if (missing === "kind") Reflect.deleteProperty(owner.targets[0]!, "kind");
      else Reflect.set(owner.targets[0]!, "kind", []);
      assert.throws(() => inspectStageDependencies(incomplete), /workspace package targets/u);
      assert.throws(
        () => inspectLevelDependencies(incomplete, policy),
        /invalid workspace package targets/u,
      );
    });
  });
}
