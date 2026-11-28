import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { cargoWorkspacePaths, nativeSourceClosure } from "./native-source.ts";
import { SPEC } from "./design.ts";

test("actual workspace members and patched providers stay inside the complete physical source roots", () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
  const manifest = readFileSync(path.join(root, "Cargo.toml"), "utf8");
  const paths = cargoWorkspacePaths(manifest);
  assert.ok(paths.includes("davinci/vize_l0"));
  assert.ok(paths.includes("upstream/forks/oxc_parser_compat"));
  assert.throws(
    () =>
      cargoWorkspacePaths(
        manifest + '\n[patch.unreviewed]\ntest = { path = "outside/provider" }\n',
      ),
    /escapes/,
  );
  assert.throws(
    () => cargoWorkspacePaths(manifest.replace('"davinci/vize_l0"', '"davinci/*"')),
    /nonliteral/,
  );
});

test("native source closure pins A's real production drift and B's exact test-only delta without building", () => {
  const driver = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
  const out = mkdtempSync(path.join(os.tmpdir(), "vize-native-source-closure-"));
  try {
    for (const variant of ["A", "B"] as const) {
      const source =
        process.env.GITHUB_ACTIONS === "true" ? path.join(path.dirname(driver), variant) : driver;
      nativeSourceClosure(
        source,
        variant,
        [
          "tools/support/github/build-napi-package.ts",
          "tools/support/command-runtime.ts",
          ".github/workflows/06-native-smoke.yml",
        ],
        out,
      );
      const manifest = JSON.parse(
        readFileSync(path.join(out, `native-675-vs-${variant}.json`), "utf8"),
      ) as {
        changesSha256: string;
        changes: { file: string }[];
        historicalANativeEquivalence: boolean;
        fullProductNativeBeforeAfterCredit: boolean;
      };
      assert.equal(
        manifest.changesSha256,
        variant === "A" ? SPEC.native.closureAChangesSha256 : SPEC.native.closureBChangesSha256,
      );
      assert.equal(manifest.historicalANativeEquivalence, false);
      assert.equal(manifest.fullProductNativeBeforeAfterCredit, false);
      assert.equal(manifest.changes.length, variant === "A" ? 8 : 1);
      if (variant === "A")
        assert.ok(
          manifest.changes.some((change) => change.file.endsWith("oxlint_tsrx_binding.rs")),
          "actual selector production delta must not disappear",
        );
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
