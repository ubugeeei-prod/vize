/** Whole pinned positive/fixed reports; historical malformed-input failure stays held. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
type Invoke = (
  side: string,
  args: string[],
  cwd: string,
  threads: number | "max",
  id: string,
) => { stdout: string; stderr: string; receipt: { status: number | null }; admit?: () => void };
const hash = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

export function verifyLintPublication(root: string, work: string, out: string, invoke: Invoke) {
  const fixture = join(root, "base/tests/_fixtures/differential/linter/v-bind-prop-longform-6097");
  const source = readFileSync(join(fixture, "Original.vue.txt"));
  assert.equal(hash(source), "75c8e6b56baba055c15f17153083627217eea010bc90081f6289afc1ca99e0cf");
  const fixed = '<template><a v-bind:title.prop="t"></a></template>\n';
  const config =
    JSON.stringify({
      vue: {
        linter: {
          preset: "incremental",
          rules: { "vue/v-bind-style": "error" },
          ruleOptions: { "vue/v-bind-style": "longform" },
        },
      },
    }) + "\n";
  const file = "src/VBindProp.vue";
  const positive = [
    {
      file,
      errorCount: 1,
      warningCount: 0,
      messages: [
        {
          ruleId: "vue/v-bind-style",
          ruleDocsPath: "docs/content/rules/reference/vue-v-bind-style.md",
          severity: 2,
          message: "[vize:vue/v-bind-style] Expected 'v-bind:' instead of '.'.",
          help: 'Use v-bind:attr.prop="value" instead of .attr="value"',
          line: 1,
          column: 14,
          endLine: 1,
          endColumn: 24,
        },
      ],
    },
  ];
  const clean = [{ file, messages: [], errorCount: 0, warningCount: 0 }];
  const evidence = join(out, "lint-publication");
  mkdirSync(evidence);
  const cases = [
    { name: "positive", source, status: 1, packet: positive },
    { name: "fixed", source: Buffer.from(fixed), status: 0, packet: clean },
  ];
  const observed: unknown[] = [];
  const admissions: (() => void)[] = [];
  for (const row of cases) {
    const cwd = join(work, `lint-publication-${row.name}`);
    mkdirSync(join(cwd, "src"), { recursive: true });
    writeFileSync(join(cwd, file), row.source);
    writeFileSync(join(cwd, "lint.json"), config);
    writeFileSync(join(evidence, row.name + ".vue"), row.source);
    writeFileSync(join(evidence, "lint.json"), config);
    for (const side of ["base", "head"])
      for (const threads of [1, "max"] as const) {
        const id = `lint-publication-${row.name}-${side}-${threads}`;
        const args = ["lint", "--config", "lint.json", "--format", "json", file];
        const expectedArgs = [...args];
        const snapshot = (phase: string) => {
          const capture = (name: string, path: string) => {
            const bytes = existsSync(path) ? readFileSync(path) : null;
            if (bytes !== null) writeFileSync(join(evidence, `${id}.${phase}.${name}`), bytes);
            return bytes;
          };
          const input = {
            source: capture("source.vue", join(cwd, file)),
            config: capture("config.json", join(cwd, "lint.json")),
          };
          writeFileSync(
            join(evidence, `${id}.${phase}.state.json`),
            JSON.stringify({
              expectedArgs,
              observedArgs: [...args],
              sourceSha256: input.source === null ? null : hash(input.source),
              configSha256: input.config === null ? null : hash(input.config),
            }) + "\n",
          );
          return input;
        };
        const before = snapshot("before");
        assert.deepEqual(before.source, row.source);
        assert.deepEqual(before.config, Buffer.from(config));
        const run = invoke(side, args, cwd, threads, id);
        const after = snapshot("after");
        assert.deepEqual(after, before, "positive/fixed witness source/config bytes changed");
        assert.deepEqual(args, expectedArgs, "witness invocation argument vector changed");
        assert.equal(run.receipt.status, row.status, run.stderr);
        assert.equal(run.stderr, "");
        const packet: unknown = JSON.parse(run.stdout);
        assert.deepEqual(
          packet,
          row.packet,
          "require exact full diagnostic packet, including ranges/help/severity",
        );
        assert.ok(before.source !== null && before.config !== null);
        observed.push({
          id,
          args,
          status: run.receipt.status,
          packet,
          sourceSha256: hash(before.source),
          configSha256: hash(before.config),
        });
        if (run.admit) admissions.push(run.admit);
      }
  }
  assert.equal(observed.length, 8);
  const report = {
    caseId: "original-longform",
    observed,
    referenceSource: "609a688ae09c01a52a3c2ffa22c2acef742691d1",
    independentCasesSha256: hash(readFileSync(join(fixture, "cases.json"))),
    severityMapping: "independent rule reference severity1 is explicitly configured error2",
    oldProtocol: {
      run: 46944621401,
      driver: "93d95e5fbf49f57e73efa56b772f8d2c02d53cf1",
      witness: '<template><div v-if="[" /></template>\n',
      expectedStatus: 1,
      actualBaseStatus: 0,
      result:
        "historical failed admission preserved; this publication control does not prove parse-error coverage",
    },
    latencyOrNativeCacheProof: false,
  };
  writeFileSync(join(evidence, "report.json"), JSON.stringify(report, null, 2) + "\n");
  for (const admit of admissions) admit();
  return report;
}
