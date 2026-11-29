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
          vc_at_boundary: closed,
        },
      },
    },
    helper: {
      proofs: {
        Coma: {
          vc_at_boundary: closed,
          vc_elim_Some: closed,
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
    { prover: "invented-prover" },
    { prover: ["z3"] },
    { prover: "z3", tactic: "split_vc", children: [{}] },
    { tactic: "split_vc", children: [] },
    { tactic: "split_vc", children: [closed, {}] },
  ])
    assert.ok(!solved(open));
});

test("fresh baseline requires all eight actual helper, kernel and wrapper VC roots", () => {
  const { kernel, wrapper, helper } = journals();
  validateProofs(kernel, wrapper, helper, "", false);
  assert.throws(() => validateProofs({ proofs: { Coma: {} } }, wrapper, helper, "", false));
  assert.throws(() => validateProofs(kernel, wrapper, { proofs: { Coma: {} } }, "", false));
});

test("SGR colors preserve exact proof failures and compiler defects", () => {
  const { kernel, wrapper, helper } = journals();
  const changed = { proofs: { Coma: { ...kernel.proofs.Coma, vc_authored: {} } } };
  const escape = String.fromCharCode(27);
  const colored = expectedFailure
    .replace("proof failed", `${escape}[31mproof failed${escape}[0m`)
    .replace("Coma.vc_authored", `${escape}[1mComa.vc_authored${escape}[0m`);
  validateProofs(changed, wrapper, helper, colored, "unshifted-first-endpoint");
  assert.throws(() =>
    validateProofs(
      changed,
      wrapper,
      helper,
      `${colored}\n${escape}[31merror[E0308]${escape}[0m: compile defect`,
      "unshifted-first-endpoint",
    ),
  );
});

test("mutation acceptance is tied to the kernel postcondition and complete unrelated proofs", () => {
  const { kernel, wrapper, helper } = journals();
  const changed = { proofs: { Coma: { ...kernel.proofs.Coma, vc_authored: {} } } };
  validateProofs(changed, wrapper, helper, expectedFailure, "unshifted-first-endpoint");
  const endBoundary = { proofs: { Coma: { ...changed.proofs.Coma, vc_len_u8: closed } } };
  validateProofs(endBoundary, wrapper, helper, expectedFailure, "omitted-last-boundary");
  assert.throws(() =>
    validateProofs(changed, wrapper, helper, expectedFailure, "omitted-last-boundary"),
  );
  assert.throws(() =>
    validateProofs(endBoundary, wrapper, helper, expectedFailure, "unshifted-first-endpoint"),
  );
  assert.throws(() =>
    validateProofs(
      { proofs: { Coma: { ...endBoundary.proofs.Coma, vc_len_u8: {} } } },
      wrapper,
      helper,
      expectedFailure,
      "omitted-last-boundary",
    ),
  );
  assert.throws(() =>
    validateProofs(
      { proofs: { Coma: { vc_at_boundary: closed } } },
      wrapper,
      helper,
      expectedFailure,
      "unshifted-first-endpoint",
    ),
  );
  assert.throws(
    () => validateProofs(kernel, wrapper, helper, expectedFailure, "unshifted-first-endpoint"),
    /unexpectedly satisfies/u,
  );
  assert.throws(() =>
    validateProofs(
      changed,
      wrapper,
      helper,
      expectedFailure.replace("projection.rs", "creusot.rs"),
      "unshifted-first-endpoint",
    ),
  );
  assert.throws(() =>
    validateProofs(
      changed,
      wrapper,
      helper,
      expectedFailure.replace(actualKernel, `/unrelated/${actualKernel}`),
      "unshifted-first-endpoint",
    ),
  );
  assert.throws(() =>
    validateProofs(
      changed,
      wrapper,
      helper,
      `${expectedFailure}\n${expectedFailure}`,
      "unshifted-first-endpoint",
    ),
  );
  assert.throws(() =>
    validateProofs(
      changed,
      wrapper,
      helper,
      `${expectedFailure}\nerror[E0308]: compile defect`,
      "unshifted-first-endpoint",
    ),
  );
  assert.throws(() =>
    validateProofs(
      { proofs: { Coma: { ...changed.proofs.Coma, vc_at_boundary: {} } } },
      wrapper,
      helper,
      expectedFailure,
      "unshifted-first-endpoint",
    ),
  );
  assert.throws(() =>
    validateProofs(
      changed,
      wrapper,
      { proofs: { Coma: { ...helper.proofs.Coma, vc_get_u8: {} } } },
      expectedFailure,
      "unshifted-first-endpoint",
    ),
  );
});
