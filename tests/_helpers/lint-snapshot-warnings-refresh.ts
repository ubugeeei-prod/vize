import assert from "node:assert/strict";

import type { LintSnapshotAlignment } from "./lint-snapshot-alignment.ts";
import { admitRefreshArchive, type Packet, type Support } from "./lint-snapshot-app-e2e-refresh.ts";

const warningCounts: Record<string, number> = {
  "ant-design-vue": 421,
  elk: 441,
  misskey: 2544,
  "npmx.dev": 574,
  "nuxt-ui": 203,
  "reka-ui": 921,
  "vuefes-2025": 65,
};

const newDuplicateKeys: Record<string, string[]> = {
  misskey: ["src/components/global/PageWithHeader.vue:57:7"],
  "nuxt-ui": [
    "src/runtime/components/DashboardPanel.vue:46:7",
    "src/runtime/components/DashboardSidebar.vue:107:7",
  ],
  "reka-ui": [
    "packages/core/src/Checkbox/CheckboxGroupRoot.vue:46:7",
    "packages/core/src/Checkbox/story/_CheckboxGroup.vue:8:7",
    "packages/core/src/ContextMenu/ContextMenuRoot.vue:45:7",
    "packages/core/src/DropdownMenu/DropdownMenuRoot.vue:55:7",
  ],
};

function verifyWarningRefresh(project: string, previousRaw: string, currentRaw: string) {
  const before = JSON.parse(previousRaw) as Packet[];
  const after = JSON.parse(currentRaw) as Packet[];
  const errorLocation = (file: string, message: Packet["messages"][number]) =>
    `${file}:${message.line}:${message.column}`;
  const errors = (packets: Packet[]) =>
    packets.flatMap(({ file, messages }) =>
      messages
        .filter(({ severity }) => severity === 2)
        .map((message) => `${message.ruleId}:${errorLocation(file, message)}`),
    );

  const allowed = (newDuplicateKeys[project] ?? []).map((file) => `script/no-dupe-keys:${file}`);
  assert.deepEqual(errors(after).sort(), [...errors(before), ...allowed].sort());
  let warnings = 0;
  for (const { file, messages, errorCount, warningCount } of after) {
    assert.equal(
      messages.filter(({ severity }) => severity === 2).length,
      errorCount,
      `${file} error count`,
    );
    assert.equal(
      messages.filter(({ severity }) => severity === 1).length,
      warningCount,
      `${file} warning count`,
    );
    warnings += warningCount;
  }
  assert.equal(warnings, warningCounts[project]);
}

export function admitLintWarningRefresh(
  root: string,
  alignments: Map<string, LintSnapshotAlignment>,
  support: Support,
) {
  admitRefreshArchive(root, alignments, support, {
    directory: "2026-12-19-app-e2e-warnings",
    predecessorCommit: "c0520ce06d75c1bf6adbb05ffa0bb8fb0256d852",
    snapshotCommit: "1e93057675e2698b1d648846274d7e1ef761175d",
    entries: 7,
    policy: verifyWarningRefresh,
  });
}
