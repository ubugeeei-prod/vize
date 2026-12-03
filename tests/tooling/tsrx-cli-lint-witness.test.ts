/** Finite controller controls only; real positive publication runs on built CLIs. */
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { verifyLintPublication } from "../../tools/benchmarks/scripts/tsrx-cli-lint-witness.ts";

const expected = {
  file: "src/VBindProp.vue",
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
};

function replay(
  change: (packet: (typeof expected)[]) => unknown = (packet) => packet,
  status: number = 1,
  mutate: (cwd: string, args: string[]) => void = () => {},
  inspectFailure: (root: string) => void = () => {},
  onAdmit: () => void = () => {},
) {
  const root = mkdtempSync(join(tmpdir(), "vize-lint-publication-control-"));
  try {
    const fixture = "tests/_fixtures/differential/linter/v-bind-prop-longform-6097";
    cpSync(join(process.cwd(), fixture), join(root, "base", fixture), { recursive: true });
    const work = join(root, "work"),
      out = join(root, "out");
    mkdirSync(work);
    mkdirSync(out);
    return verifyLintPublication(root, work, out, (_side, args, cwd) => {
      assert.deepEqual(args, [
        "lint",
        "--config",
        "lint.json",
        "--format",
        "json",
        "src/VBindProp.vue",
      ]);
      const config: unknown = JSON.parse(readFileSync(join(cwd, "lint.json"), "utf8"));
      assert.deepEqual(config, {
        vue: {
          linter: {
            preset: "incremental",
            rules: { "vue/v-bind-style": "error" },
            ruleOptions: { "vue/v-bind-style": "longform" },
          },
        },
      });
      mutate(cwd, args);
      if (cwd.endsWith("-fixed"))
        return {
          admit: onAdmit,
          receipt: { status: 0 },
          stderr: "",
          stdout: JSON.stringify([
            { file: expected.file, messages: [], errorCount: 0, warningCount: 0 },
          ]),
        };
      return {
        admit: onAdmit,
        receipt: { status },
        stderr: "",
        stdout: JSON.stringify(change([structuredClone(expected)])),
      };
    });
  } catch (error) {
    inspectFailure(root);
    throw error;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("configured witness requires all eight positive/fixed complete reports", () => {
  let admitted = 0;
  assert.equal(
    replay(undefined, undefined, undefined, undefined, () => {
      admitted++;
    }).observed.length,
    8,
  );
  assert.equal(admitted, 8);
});

test("failure of the last witness cannot admit any earlier cache owner", () => {
  let invocations = 0,
    admitted = 0;
  assert.throws(() =>
    replay(
      undefined,
      undefined,
      (cwd) => {
        if (++invocations === 8)
          writeFileSync(join(cwd, "src/VBindProp.vue"), "late source mutation");
      },
      undefined,
      () => {
        admitted++;
      },
    ),
  );
  assert.equal(invocations, 8);
  assert.equal(admitted, 0);
});
test("zero diagnostic publication is refused", () => assert.throws(() => replay(() => [])));
test("an extra diagnostic is refused", () =>
  assert.throws(() => replay((packet) => [...packet, packet[0]])));
test("wrong authored coordinate is refused", () =>
  assert.throws(() =>
    replay((packet) => {
      packet[0]!.messages[0]!.column += 1;
      return packet;
    }),
  ));
test("warning instead of explicitly configured error is refused", () =>
  assert.throws(() =>
    replay((packet) => {
      packet[0]!.messages[0]!.severity = 1;
      return packet;
    }),
  ));
test("clean exit on a positive witness is refused", () =>
  assert.throws(() => replay((packet) => packet, 0)));
test("configuration/startup exit cannot stand in for publication", () =>
  assert.throws(() => replay((packet) => packet, 2)));

test("a CLI source mutation is refused after retaining the changed bytes", () => {
  let retained: string | undefined;
  assert.throws(() =>
    replay(
      (packet) => packet,
      1,
      (cwd) => {
        writeFileSync(join(cwd, "src/VBindProp.vue"), "changed source");
      },
      (root) => {
        retained = readFileSync(
          join(root, "out/lint-publication/lint-publication-positive-base-1.after.source.vue"),
          "utf8",
        );
      },
    ),
  );
  assert.equal(retained, "changed source");
});
test("a CLI config mutation is refused after retaining the changed bytes", () => {
  let retained: string | undefined;
  assert.throws(() =>
    replay(
      (packet) => packet,
      1,
      (cwd) => {
        writeFileSync(join(cwd, "lint.json"), "{}");
      },
      (root) => {
        retained = readFileSync(
          join(root, "out/lint-publication/lint-publication-positive-base-1.after.config.json"),
          "utf8",
        );
      },
    ),
  );
  assert.equal(retained, "{}");
});
test("a mutated invocation argument vector cannot acquire false publication credit", () => {
  let retained: unknown;
  assert.throws(() =>
    replay(
      (packet) => packet,
      1,
      (_cwd, args) => {
        args.push("--fix");
      },
      (root) => {
        retained = JSON.parse(
          readFileSync(
            join(root, "out/lint-publication/lint-publication-positive-base-1.after.state.json"),
            "utf8",
          ),
        );
      },
    ),
  );
  assert.ok(retained && typeof retained === "object" && "observedArgs" in retained);
  assert.deepEqual(retained.observedArgs, [
    "lint",
    "--config",
    "lint.json",
    "--format",
    "json",
    "src/VBindProp.vue",
    "--fix",
  ]);
});
