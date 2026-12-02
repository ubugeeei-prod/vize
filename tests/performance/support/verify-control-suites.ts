import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runProcess } from "./control-process.ts";
import { frozen, required } from "./route-discovery-custody.ts";
import { writeJson } from "./real-project-observation-rss.ts";

const observerNames = [
  "all four arguments, following identity, promise identity and result identity survive",
  "rejection identity and all own request-error properties survive",
  "undefined rejection is still an original failure",
  "observer clone failure cannot replace fulfillment or skip the original call",
  "even a throwing observation hook cannot replace an original request",
  "synchronous original error remains the same thrown value",
  "observer setup failure cannot prevent original finally cleanup",
  "raw RSS accepts positive exact custody and rejects corruption",
  "request startedNs and elapsedNs use one exact dispatch clock",
  "sampler cleanup reserves kill confirmation inside the same three seconds",
  "known root and sampler are both inspected even after RSS rejection",
  "actual pinned sampler closes with root/native positive RSS and no survivors",
  "real premature sampler close remains an observation failure",
  "real hanging sampler is killed within shared cleanup bound and death is verified",
];
function directory(setting: string): string {
  const destination = required(setting);
  fs.mkdirSync(destination);
  return destination;
}
export function verifyObserver(): void {
  assert.equal(process.platform, "linux");
  const output = directory("VIZE_OBSERVER_CONTROL_RESULTS");
  const result = runProcess(
    process.execPath,
    [
      "--test",
      "--test-concurrency=1",
      "--test-reporter=tap",
      "tests/performance/real-project-observation.test.ts",
      "tests/performance/real-project-observation-linux.test.ts",
    ],
    path.join(output, "observer"),
    { timeout: 0 }, // Preserve existing per-test and job deadlines.
  );
  const positives = [...result.stdout.matchAll(/^ok \d+ - (.+)$/gmu)].map((match) => match[1]);
  assert.deepEqual(positives.sort(), [...observerNames].sort());
  assert.match(result.stdout, /^1\.\.14$/mu);
  for (const [name, expected] of [
    ["tests", 14],
    ["pass", 14],
    ["fail", 0],
    ["cancelled", 0],
    ["skipped", 0],
    ["todo", 0],
  ] as const) {
    assert.match(result.stdout, new RegExp("^# " + name + " " + expected + "$", "mu"));
  }
  assert.doesNotMatch(result.stdout, /^not ok |^ok .*#\s*(?:SKIP|TODO)/gmu);
  writeJson(path.join(output, "summary.json"), {
    expected: observerNames,
    passed: positives,
    skipped: 0,
    failed: 0,
  });
}
function listed(stdout: string): string[] {
  return stdout
    .split("\n")
    .filter((line) => line.endsWith(": test"))
    .map((line) => line.slice(0, -6))
    .sort();
}
export function verifySurrounding(): void {
  const image = frozen(
    path.join(required("VIZE_ROUTE_FROZEN"), "candidate/receipt.json"),
    "candidate",
  );
  const output = path.join(required("VIZE_ROUTE_FROZEN"), "surrounding");
  fs.mkdirSync(output);
  const groups = [
    "batch::virtual_project::package_route_reachability",
    "corsa_bridge::vue_dependencies_alias::context::routes",
  ];
  const summaries: unknown[] = [];
  for (const [index, group] of groups.entries()) {
    const destination = path.join(output, String(index));
    const names = listed(
      runProcess(image.binary, [group, "--list", "--format", "terse"], destination + "-list", {
        timeout: 0,
      }).stdout,
    );
    const ignored = listed(
      runProcess(
        image.binary,
        [group, "--ignored", "--list", "--format", "terse"],
        destination + "-ignored-list",
        { timeout: 0 },
      ).stdout,
    );
    assert.ok(names.length > 0 && names.every((name) => name.startsWith(group + "::")));
    const expectedIgnored = index === 0 ? [] : [group + "::profile::profile_route_discovery"];
    assert.deepEqual(ignored, expectedIgnored);
    const expected = names.filter((name) => !ignored.includes(name));
    assert.ok(expected.length > 0, "surrounding suite must execute named positive tests");
    const result = runProcess(image.binary, [group, "--test-threads=1"], destination + "-run", {
      timeout: 0,
    });
    const passedNames = [...result.stdout.matchAll(/^test (.+) \.\.\. ok$/gmu)]
      .map((match) => match[1])
      .sort();
    assert.deepEqual(passedNames, expected);
    assert.match(
      result.stdout,
      new RegExp(
        "test result: ok\\. " +
          expected.length +
          " passed; 0 failed; " +
          ignored.length +
          " ignored;",
        "u",
      ),
    );
    summaries.push({ group, listed: names, passed: passedNames, ignored });
  }
  writeJson(path.join(output, "summary.json"), { image, summaries });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const mode = process.argv[2];
  if (mode === "observer") verifyObserver();
  else {
    assert.equal(mode, "surrounding");
    verifySurrounding();
  }
}
