import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { plan, selected, json, text } from "./inventory.ts";

test("fixed inventory requires both genuine target paths and exactly sixteen unignored names", () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "canon-fixed-inventory-")));
  try {
    fs.mkdirSync(path.join(root, "target/ci/deps"), { recursive: true });
    const raw = JSON.parse(
      fs.readFileSync(new URL("./plan.json", import.meta.url), "utf8"),
    ) as unknown;
    assert(raw && typeof raw === "object");
    const p = plan({ ...raw, source: { sha: "a".repeat(40), tree: "b".repeat(40) } });
    const suites = Object.fromEntries(
      [
        ["vize_canon", "vize_canon", "lib", p.lib],
        [
          "vize_canon::fix_history_diagnostics",
          "fix_history_diagnostics",
          "test",
          p.fix_history_diagnostics,
        ],
      ].map(([id, name, kind, names]) => {
        assert(typeof id === "string" && typeof name === "string" && Array.isArray(names));
        const binary = path.join(root, `target/ci/deps/${name}-a123`);
        fs.writeFileSync(binary, "fixture executable only");
        fs.chmodSync(binary, 0o755);
        return [
          id,
          {
            "binary-id": id,
            "package-name": "vize_canon",
            "binary-name": name,
            kind,
            "binary-path": binary,
            cwd: path.join(root, "crates/vize_canon"),
            status: "listed",
            testcases: Object.fromEntries(
              names.map((n) => [n, { ignored: false, "filter-match": { status: "matches" } }]),
            ),
          },
        ];
      }),
    );
    const valid = { "test-count": 16, "rust-suites": suites };
    assert.equal(selected(valid, p, root).length, 16);
    const mismatched = structuredClone(valid);
    mismatched["rust-suites"].vize_canon!.testcases.unselected = {
      ignored: true,
      "filter-match": { status: "mismatch" },
    };
    mismatched["test-count"] = 17;
    assert.equal(selected(mismatched, p, root).length, 16);
    mismatched["test-count"] = 16;
    assert.throws(() => selected(mismatched, p, root), "contradictory total remains fatal");
    const mutate = (change: (value: typeof valid) => void) => {
      const copy: typeof valid = structuredClone(valid);
      change(copy);
      assert.throws(() => selected(copy, p, root));
    };
    mutate((v) => {
      v["test-count"] = 0;
    });
    mutate((v) => {
      delete v["rust-suites"].vize_canon;
    });
    mutate((v) => {
      delete v["rust-suites"].vize_canon!.testcases[p.lib[0]!];
    });
    mutate((v) => {
      v["rust-suites"].vize_canon!.testcases[p.lib[0]!]!.ignored = true;
    });
    mutate((v) => {
      v["rust-suites"].vize_canon!.testcases[p.lib[0]!]!["filter-match"].status = "mismatch";
    });
    mutate((v) => {
      v["rust-suites"].vize_canon!.testcases.extra = {
        ignored: false,
        "filter-match": { status: "matches" },
      };
    });
    mutate((v) => {
      v["rust-suites"].vize_canon!["binary-path"] = "/bin/sh";
    });
    mutate((v) => {
      v["rust-suites"].vize_canon!["package-name"] = "foreign";
    });
    mutate((v) => {
      v["rust-suites"].vize_canon!.status = "skipped";
    });
    assert.throws(
      () => plan({ ...raw, source: { sha: "UNBOUND", tree: "UNBOUND" } }),
      "unbound source must never execute",
    );
    const file = path.join(root, "invalid.json");
    fs.writeFileSync(file, Buffer.from([0xff]));
    assert.throws(() => json(file), "invalid metadata UTF-8 remains fatal");
    fs.writeFileSync(file, Buffer.concat([Buffer.from("rustc 1.100.0 "), Buffer.from([0xff])]));
    assert.throws(() => text(file), "invalid version suffix must not pass a prefix check");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
