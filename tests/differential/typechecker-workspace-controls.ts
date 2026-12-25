import assert from "node:assert/strict";

// These unit controls execute with the fixture binaries, but do not produce
// semantic fixture packets or contribute native acceptance credit.
export const TYPECHECKER_WORKSPACE_AUXILIARY_TESTS = {
  "vize_typechecker::fix_history_diagnostics": [
    "support::fix_history_runner::generated_display::generated_spellings_are_told_apart_from_public_and_authored_ones",
  ],
  "vize_language_server::davinci_ts40_projection": [
    "davinci_ts40_projection_support::evidence::normal_script_emits::complete_text_inverses_keep_each_original_whole_image",
    "davinci_ts40_projection_support::evidence::normal_script_emits::frozen_successors_match_the_complete_text_inverse_records",
  ],
} as const;

type Inventory = {
  binaries: readonly {
    id: string;
    cases: readonly { name: string; ignored: boolean }[];
  }[];
};

export function assertTypecheckerWorkspaceCases(
  inventory: Inventory,
  fixtureTests: readonly string[],
  projectionTests: readonly string[],
): void {
  for (const [id, names] of [
    ["vize_typechecker::fix_history_diagnostics", fixtureTests],
    ["vize_language_server::davinci_ts40_projection", projectionTests],
  ] as const) {
    const suites = inventory.binaries.filter((item) => item.id === id);
    assert.equal(suites.length, 1);
    const expected = [...names, ...TYPECHECKER_WORKSPACE_AUXILIARY_TESTS[id]];
    assert.deepEqual(
      suites[0].cases,
      expected.sort((a, b) => a.localeCompare(b, "en")).map((name) => ({ name, ignored: false })),
    );
  }
}
