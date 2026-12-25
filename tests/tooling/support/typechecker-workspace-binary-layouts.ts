import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { sha256 } from "../../differential/harness.mjs";
import {
  finishTypecheckerWorkspace,
  aggregateTypecheckerWorkspace,
} from "../../differential/typechecker-workspace.ts";
import type { WorkspaceExecution } from "../../differential/typechecker.ts";
import { normalizeWorkspaceInventory } from "../../../.x/support/compat/github/rust-workspace-inventory.ts";

type Cleanup = { after: (callback: () => void) => void };
type Fixture = {
  repoRoot: string;
  resultDir: string;
  expectedExecution: WorkspaceExecution;
  binary: string;
  raw: {
    "rust-suites": {
      "vize_typechecker::fix_history_diagnostics": { "binary-path": string };
    };
  };
  inventory: {
    rawSha256: string;
    binaries: ReturnType<typeof normalizeWorkspaceInventory>;
  };
  inventoryPath: string;
  save: (file: string, value: unknown) => void;
  prepare: () => { receiptPath: string };
  complete: (binary?: string) => unknown;
};

// The exact path reported by the Cargo 1.100 full-workspace producer in Actions.
const hash = "b50721c22298575b";
const unit = `target/ci/build/vize_typechecker/${hash}`;
const leaf = `fix_history_diagnostics-${hash}`;

const rejectedLayouts = [
  `${unit}/out/fix_history_diagnostics-deadbeef`,
  `target/ci/build/vize_language_server/${hash}/out/${leaf}`,
  `target/release/build/vize_typechecker/${hash}/out/${leaf}`,
  `target/ci/build/vize_typechecker/not-hex/out/${leaf}`,
  "target/ci/build/vize_typechecker/cafe/out/fix_history_diagnostics-cafe",
  `${unit}/${leaf}`,
  `${unit}/out/nested/${leaf}`,
  `${unit}/out/${leaf}.json`,
  `${unit}/out/davinci_ts40_projection-${hash}`,
  `target/ci/deps/${leaf}/out/${leaf}`,
];

function listBinary(fixture: Fixture, relative: string) {
  const binary = path.join(fixture.repoRoot, relative);
  fs.mkdirSync(path.dirname(binary), { recursive: true });
  fs.copyFileSync(fixture.binary, binary);
  fs.chmodSync(binary, 0o755);
  fixture.raw["rust-suites"]["vize_typechecker::fix_history_diagnostics"]["binary-path"] = binary;
  const rawFile = "target/nextest/full/workspace-inventory-ci.raw.json";
  fixture.save(rawFile, fixture.raw);
  fixture.inventory.rawSha256 = sha256(fs.readFileSync(path.join(fixture.repoRoot, rawFile)));
  fixture.inventory.binaries = normalizeWorkspaceInventory(fixture.raw);
  fixture.save(path.relative(fixture.repoRoot, fixture.inventoryPath), fixture.inventory);
  return binary;
}

/** Exercises the real producer through on-disk raw and normalized inventory JSON. */
export function checkBinaryLayouts(controlled: (context: Cleanup) => Fixture) {
  void test("Cargo artifact layouts preserve workspace binary custody through real inventory JSON", () => {
    const isolated = (run: (fixture: Fixture) => void) => {
      const cleanups: Array<() => void> = [];
      try {
        run(controlled({ after: (cleanup) => cleanups.push(cleanup) }));
      } finally {
        for (const cleanup of cleanups.reverse()) cleanup();
      }
    };
    for (const relative of [
      `${unit}/out/${leaf}`,
      `${unit}/out/${leaf}.exe`,
      "target/ci/deps/fix_history_diagnostics-deadbeef.exe",
    ])
      isolated((fixture) => {
        const binary = listBinary(fixture, relative);
        const prepared = fixture.prepare();
        const receipt = JSON.parse(fs.readFileSync(prepared.receiptPath, "utf8"));
        assert.equal(receipt.binary.listedPath, binary);
        assert.equal(receipt.binary.path, fs.realpathSync(binary));
        assert.equal(receipt.binary.sha256, sha256(fs.readFileSync(binary)));
        fixture.complete(binary);
        const packet = finishTypecheckerWorkspace(fixture);
        assert.equal(packet.executable.path, binary);
        assert.equal(packet.executable.preRunSha256, receipt.binary.sha256);
        fs.unlinkSync(binary);
        const downloaded = path.join(fixture.repoRoot, ".artifacts/cargo-layout");
        fs.cpSync(fixture.resultDir, downloaded, { recursive: true });
        const consumed = aggregateTypecheckerWorkspace({ ...fixture, resultDir: downloaded });
        assert.deepEqual(consumed.packet, packet);
        assert.equal(consumed.acceptance.total.nativeHandled, 0);
        assert.equal(consumed.acceptance.total.nativeEquivalent, 0);
        // The actual downloaded consumer must reject the same foreign Cargo
        // namespaces even though no producer executable exists locally.
        const downloadedReceipt = path.join(downloaded, "typechecker-workspace-receipt.json");
        for (const relative of rejectedLayouts) {
          receipt.binary.path = path.join(fixture.repoRoot, relative);
          fs.writeFileSync(downloadedReceipt, JSON.stringify(receipt) + "\n");
          assert.throws(
            () => aggregateTypecheckerWorkspace({ ...fixture, resultDir: downloaded }),
            /foreign listed fixture executable/,
            relative,
          );
        }
      });
    isolated((fixture) => {
      for (const relative of rejectedLayouts) {
        listBinary(fixture, relative);
        assert.throws(() => fixture.prepare(), /foreign listed fixture executable/, relative);
      }
    });
    isolated((escaped) => {
      const listed = listBinary(escaped, `${unit}/out/${leaf}`);
      const foreign = path.join(escaped.repoRoot, "foreign-executable");
      fs.renameSync(listed, foreign);
      fs.symlinkSync(foreign, listed);
      assert.throws(() => escaped.prepare(), /foreign listed fixture executable/);
    });

    if (process.platform !== "win32") {
      isolated((notExecutable) => {
        const listed = listBinary(notExecutable, `${unit}/out/${leaf}`);
        fs.chmodSync(listed, 0o644);
        assert.throws(() => notExecutable.prepare(), /listed file is not executable/);
      });
    }
  });
}
