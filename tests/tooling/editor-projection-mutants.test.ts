import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { solved, validateProofs } from "../../tools/ci/commands/editor-projection-mutants.ts";

const closed = { prover: "z3", time: 0.01 };
function journals() {
  return {
    kernel: {
      proofs: {
        Coma: {
          vc_authored: closed,
          vc_branch_Option_ref_u8: closed,
          vc_elim_Break: closed,
          vc_elim_Continue: closed,
          vc_from_residual_Option_tup2_u32_u32: closed,
          vc_get_u8: closed,
          vc_len_u8: closed,
        },
      },
    },
    wrapper: {
      proofs: {
        Coma: {
          vc_all_utf8_ranges_match_the_reference_and_fit_the_source_file: closed,
          vc_authored: closed,
        },
      },
    },
  };
}
const actualKernel = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../crates/vize_incremental/src/template/projection.rs",
);
const expectedFailure = `File "${actualKernel}", line 40, characters 0-73: proof failed\nGoal Coma.vc_authored: ✘`;

test("only complete prover or tactic trees close a goal", () => {
  assert.ok(
    solved({
      tactic: "split_vc",
      children: [closed, { tactic: "compute_in_goal", children: [closed] }],
    }),
  );
  for (const open of [
    undefined,
    {},
    { tactic: "split_vc", children: [] },
    { tactic: "split_vc", children: [closed, {}] },
  ])
    assert.ok(!solved(open));
});

test("fresh baseline requires all nine real VC roots", () => {
  const { kernel, wrapper } = journals();
  validateProofs(kernel, wrapper, "", false);
  assert.throws(() => validateProofs({ proofs: { Coma: {} } }, wrapper, "", false));
});

test("mutation acceptance is tied to the kernel postcondition and complete unrelated proofs", () => {
  const { kernel, wrapper } = journals();
  const changed = { proofs: { Coma: { ...kernel.proofs.Coma, vc_authored: {} } } };
  validateProofs(changed, wrapper, expectedFailure, true);
  assert.throws(
    () => validateProofs(kernel, wrapper, expectedFailure, true),
    /unexpectedly satisfies/u,
  );
  assert.throws(() =>
    validateProofs(changed, wrapper, expectedFailure.replace("projection.rs", "creusot.rs"), true),
  );
  assert.throws(() =>
    validateProofs(
      changed,
      wrapper,
      expectedFailure.replace(actualKernel, `/unrelated/${actualKernel}`),
      true,
    ),
  );
  assert.throws(() =>
    validateProofs(changed, wrapper, `${expectedFailure}\n${expectedFailure}`, true),
  );
  assert.throws(() =>
    validateProofs(changed, wrapper, `${expectedFailure}\nerror[E0308]: compile defect`, true),
  );
  assert.throws(() =>
    validateProofs(
      { proofs: { Coma: { ...changed.proofs.Coma, vc_get_u8: {} } } },
      wrapper,
      expectedFailure,
      true,
    ),
  );
});
