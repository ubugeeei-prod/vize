import assert from "node:assert/strict";

type Step = { name?: string; [key: string]: unknown };
type Job = { steps?: Step[]; [key: string]: unknown };

/** Reverse only the reviewed group transport before comparing whole historical jobs. */
export function beforeNativeCanonGroups(producer: Job): Job {
  const job = structuredClone(producer);
  const groupLabel =
    "${{ matrix.group && matrix.group != 'all' && format('/{0}', matrix.group) || '' }}";
  const groupSuffix =
    "${{ matrix.group && matrix.group != 'all' && format('-{0}', matrix.group) || '' }}";
  assert.equal(job.name, "Native runtime (${{ matrix.lane }}" + groupLabel + ")");
  job.name = "Native runtime (${{ matrix.lane }})";
  const env = job.env as Record<string, unknown>;
  assert.equal(env.TEST_CASES_JOB, "Native runtime (${{ matrix.lane }}" + groupLabel + ")");
  assert.equal(env.VIZE_TEST_CASES, "test-cases-native-${{ matrix.lane }}" + groupSuffix + ".json");
  env.TEST_CASES_JOB = "Native runtime (${{ matrix.lane }})";
  env.VIZE_TEST_CASES = "test-cases-native-${{ matrix.lane }}.json";
  function selected(name: string): Step {
    const matches = job.steps?.filter((step) => step.name === name);
    assert.equal(matches?.length, 1, name);
    return matches![0];
  }
  // #14946: native Vue checks read docs/node_modules/vue, so the oracle install adds docs.
  const install = selected("Install native runtime oracle dependencies");
  const installBefore =
    "node tools/support/github/vp-install.ts --filter vize-workspace --filter './npm/native...' --filter './npm/ui...' --filter './tests...'";
  assert.equal(
    install.run,
    installBefore.replace("--filter './npm/native...'", "--filter './docs...' --filter './npm/native...'"),
  );
  install.run = installBefore;
  const prepare = selected("Prepare native runtime test case capture");
  assert.deepEqual(prepare.env, { VIZE_NATIVE_CASE_GROUP: groupSuffix });
  assert.equal(
    prepare.run,
    'node tools/support/compat/github/job-test-cases.ts setup "$RUNNER_TEMP/native-test-cases-${{ matrix.lane }}$VIZE_NATIVE_CASE_GROUP"',
  );
  delete prepare.env;
  prepare.run =
    'node tools/support/compat/github/job-test-cases.ts setup "$RUNNER_TEMP/native-test-cases-${{ matrix.lane }}"';
  const canon = selected("Test native typechecker ownership and projection laws");
  assert.deepEqual(canon.with, { group: "${{ matrix.group || 'all' }}" });
  delete canon.with;
  const collect = selected("Collect and upload native runtime test cases");
  assert.deepEqual(collect.with, {
    artifact: "test-cases-native-${{ matrix.lane }}" + groupSuffix + "-${{ github.run_attempt }}",
  });
  collect.with = { artifact: "test-cases-native-${{ matrix.lane }}-${{ github.run_attempt }}" };
  return job;
}
