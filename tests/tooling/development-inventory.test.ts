import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { parse } from "yaml";
import {
  parseInventory,
  renderInventory,
} from "../../tools/support/security/development-inventory.ts";
import { writeFakeCommand } from "./support/fake-command.ts";
import { readToolingProgram } from "./support/program-path.ts";
import { readRepoFile, root } from "./support/github-workflows.ts";

const source = "a".repeat(40);
const hash = "b".repeat(64);
function report(dev: unknown[] = [true]) {
  return {
    metadata: { vulnerabilities: { critical: 0, high: 1, moderate: 0, low: 0, info: 0 } },
    advisories: {
      one: {
        module_name: "fixture-tool",
        severity: "high",
        github_advisory_id: "GHSA-abcd-1234-efgh",
        findings: dev.map((value) => ({ dev: value })),
      },
    },
  };
}

test("inventory records findings without calling dependencies healthy or waiving release gates", () => {
  const inventory = parseInventory(report(), 1);
  assert.equal(inventory.advisories[0]!.scope, "development");
  const summary = renderInventory(inventory, source, hash);
  assert.match(summary, /Successful collection does not mean dependencies are healthy/);
  assert.match(summary, /No advisory is suppressed or accepted/);
  assert.match(summary, /https:\/\/github.com\/advisories\/GHSA-abcd-1234-efgh/);
  assert.ok(summary.includes(source) && summary.includes(hash));
  assert.match(summary, /\| 0 \| 1 \| 0 \| 0 \| 0 \|/);
});

test("inventory distinguishes production, mixed and unknown dependency paths", () => {
  for (const [paths, expected] of [
    [[false], "production"],
    [[true, false], "mixed"],
    [[undefined], "unknown"],
    [[], "unknown"],
  ] as const)
    assert.equal(parseInventory(report([...paths]), 1).advisories[0]!.scope, expected);
});

test("clean inventory requires a successful process and consistent empty counts", () => {
  const clean = {
    metadata: { vulnerabilities: { critical: 0, high: 0, moderate: 0, low: 0, info: 0 } },
    advisories: {},
  };
  assert.match(
    renderInventory(parseInventory(clean, 0), source, hash),
    /No registry advisory matches/,
  );
  assert.throws(() => parseInventory(clean, 1), /contradicts/);
  assert.throws(() => parseInventory(report(), 0), /contradicts/);
});

test("informational matches require advisory details without a findings exit code", () => {
  const value = report();
  value.metadata.vulnerabilities.high = 0;
  value.metadata.vulnerabilities.info = 1;
  value.advisories.one.severity = "info";
  const inventory = parseInventory(value, 0);
  assert.equal(inventory.advisories[0]!.severity, "info");
  assert.doesNotMatch(renderInventory(inventory, source, hash), /No registry advisory matches/);
  assert.throws(() => parseInventory(value, 1), /contradicts/);
  assert.throws(
    () => parseInventory({ ...value, advisories: {} }, 0),
    /info counts without advisory details/,
  );
});

test("collection fails closed for service errors, invalid counts and incomplete advisory details", () => {
  for (const value of [null, {}, { error: "service unavailable" }, { errors: [] }])
    assert.throws(() => parseInventory(value, 1));
  for (const status of [null, 2, 127]) assert.throws(() => parseInventory(report(), status));
  for (const count of [-1, "1", 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    const value: unknown = {
      ...report(),
      metadata: { vulnerabilities: { ...report().metadata.vulnerabilities, high: count } },
    };
    assert.throws(() => parseInventory(value, 1));
  }
  assert.throws(
    () => parseInventory({ ...report(), advisories: {} }, 1),
    /without advisory details/,
  );
  const inconsistent = report();
  inconsistent.advisories.one.severity = "critical";
  assert.throws(() => parseInventory(inconsistent, 1), /contradicts severity counts/);
});

test("summary escapes advisory text and never follows an advisory-provided URL", () => {
  const value = report();
  value.advisories.one.module_name = "bad|<script>\nnext";
  value.advisories.one.github_advisory_id = "javascript:untrusted";
  const summary = renderInventory(parseInventory(value, 1), source, hash);
  assert.ok(!summary.includes("<script>") && !summary.includes("javascript:"));
  assert.match(summary, /bad&#124;&lt;script&gt; next/);
  assert.throws(() => renderInventory(parseInventory(report(), 1), "main", hash));
});

function fixture(value: unknown, status: number) {
  const directory = mkdtempSync(path.join(tmpdir(), "vize-development-inventory-"));
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "core.hooksPath=/dev/null", ...args], {
      cwd: directory,
      encoding: "utf8",
      stdio: "pipe",
    }).trim();
  git("init", "--template=", "-b", "main");
  writeFileSync(path.join(directory, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\nimporters: {}\n");
  git("add", "pnpm-lock.yaml");
  git(
    "-c",
    "commit.gpgSign=false",
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "commit",
    "-qm",
    "fixture",
  );
  const sha = git("rev-parse", "HEAD");
  const bin = path.join(directory, "bin");
  mkdirSync(bin);
  writeFakeCommand(
    bin,
    "vp",
    readToolingProgram("commands/development-inventory/vp.js.in", {
      RESPONSE: JSON.stringify(JSON.stringify(value)),
      STATUS: status,
    }),
  );
  const output = path.join(directory, "inventory");
  const invoke = (expected = sha) =>
    spawnSync(
      process.execPath,
      [path.join(root, "tools/ci/commands/development-inventory.ts"), output],
      {
        cwd: directory,
        env: {
          ...process.env,
          PATH:
            bin +
            path.delimiter +
            path.dirname(process.execPath) +
            path.delimiter +
            process.env.PATH,
          GITHUB_SHA: expected,
          GITHUB_STEP_SUMMARY: path.join(directory, "step-summary.md"),
          INVENTORY_ARGS: path.join(directory, "args.json"),
        },
        encoding: "utf8",
      },
    );
  return { directory, output, sha, invoke };
}

test("CLI collects the complete graph, source receipt and findings summary using the actual subprocess boundary", () => {
  const f = fixture(report(), 1);
  try {
    const result = f.invoke();
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(readFileSync(path.join(f.directory, "args.json"), "utf8")), [
      "exec",
      "pnpm",
      "audit",
      "--audit-level",
      "low",
      "--json",
    ]);
    assert.equal(
      JSON.parse(readFileSync(path.join(f.output, "source.json"), "utf8")).source,
      f.sha,
    );
    assert.deepEqual(
      JSON.parse(readFileSync(path.join(f.output, "pnpm-audit.stdout"), "utf8")),
      report(),
    );
    assert.equal(
      readFileSync(path.join(f.output, "summary.md"), "utf8"),
      readFileSync(path.join(f.directory, "step-summary.md"), "utf8"),
    );
  } finally {
    rmSync(f.directory, { recursive: true, force: true });
  }
});

test("CLI retains raw service failures and fails without producing a healthy summary", () => {
  const f = fixture({ error: "service unavailable" }, 1);
  try {
    assert.notEqual(f.invoke().status, 0);
    assert.ok(existsSync(path.join(f.output, "source.json")));
    assert.ok(existsSync(path.join(f.output, "pnpm-audit.stdout")));
    assert.equal(existsSync(path.join(f.output, "summary.md")), false);
  } finally {
    rmSync(f.directory, { recursive: true, force: true });
  }
});

test("CLI rejects checkout and lock drift before contacting the audit service", () => {
  const f = fixture(report(), 1);
  try {
    assert.notEqual(f.invoke("0".repeat(40)).status, 0);
    writeFileSync(path.join(f.directory, "pnpm-lock.yaml"), "modified\n");
    assert.notEqual(f.invoke().status, 0);
    assert.equal(existsSync(path.join(f.directory, "args.json")), false);
  } finally {
    rmSync(f.directory, { recursive: true, force: true });
  }
});

test("scheduled inventory is read-only, frozen and separate from publication admission", () => {
  const workflow = parse(readRepoFile(".github", "workflows", "11-development-inventory.yml"));
  assert.deepEqual(workflow.permissions, { contents: "read" });
  assert.equal(workflow.jobs.inventory["runs-on"], "ubuntu-24.04");
  const steps = workflow.jobs.inventory.steps;
  assert.equal(steps[0].with.ref, "${{ github.sha }}");
  assert.equal(steps[0].with["persist-credentials"], false);
  assert.equal(steps[1].with["cache-save"], false);
  assert.ok(
    steps.some(
      (step: { run?: string }) => step.run === "vp install --frozen-lockfile --prefer-offline",
    ),
  );
  assert.equal(steps.at(-1).if, "always()");
  assert.equal(steps.at(-1).with["retention-days"], 30);
  for (const step of steps) assert.equal(step["continue-on-error"], undefined);
  const release = parse(readRepoFile(".github", "workflows", "release.yml"));
  assert.ok(!JSON.stringify(release).includes("11-development-inventory.yml"));
});
