import { before, describe, it } from "node:test";
import { elkApp, requireVizeBin } from "../../_helpers/apps.ts";
import { assertInspectorCompareBudgets } from "../../_helpers/inspector-parity.ts";

// Both compilers reject the floating-vue extends base and the two #shared imports.
const sharedErrors = [
  {
    path: "app/components/common/CommonTooltip.vue",
    official: "[@vue/compiler-sfc] Failed to resolve extends base type.",
    vize: "Cannot resolve macro type `typeof VTooltipType`.",
  },
  {
    path: "app/components/modal/ModalConfirm.vue",
    official: '[@vue/compiler-sfc] Failed to resolve import source "#shared/types".',
    vize: "Cannot resolve imported macro type `ConfirmDialogOptions` from `#shared/types`.",
  },
  {
    path: "app/components/modal/ModalError.vue",
    official: '[@vue/compiler-sfc] Failed to resolve import source "#shared/types".',
    vize: "Cannot resolve imported macro type `ErrorDialogData` from `#shared/types`.",
  },
];

describe("elk inspector parity with Vue compiler", () => {
  before(requireVizeBin);

  it("tracks DOM and SSR compiler diff budgets for every app Vue file", () => {
    assertInspectorCompareBudgets(elkApp, [
      {
        target: "dom",
        changedFiles: 256,
        additions: 11_220,
        removals: 14_198,
        officialErrors: 3,
        vizeErrors: 3,
        sharedErrors,
      },
      {
        target: "ssr",
        changedFiles: 258,
        additions: 8_869,
        removals: 24_463,
        officialErrors: 3,
        vizeErrors: 3,
        sharedErrors,
      },
    ]);
  });
});
