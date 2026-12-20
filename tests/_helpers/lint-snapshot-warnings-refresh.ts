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

// The hosted checkout sees the Reka props inherited by Nuxt UI components.
// Every original diagnostic must still be present in its original order.
export function verifyNuxtUiRekaRefresh(project: string, previousRaw: string, currentRaw: string) {
  assert.equal(project, "nuxt-ui");
  const before = JSON.parse(previousRaw) as Packet[];
  const after = JSON.parse(currentRaw) as Packet[];
  assert.equal(before.length, 187);
  assert.equal(after.length, before.length);
  const additions: string[] = [];
  for (const [index, packet] of after.entries()) {
    const original = before[index];
    const messages = [];
    let errors = 0;
    let warnings = 0;
    for (const message of packet.messages) {
      if (JSON.stringify(message) === JSON.stringify(original.messages[messages.length])) {
        messages.push(message);
        continue;
      }
      if (message.ruleId === "script/no-dupe-keys") {
        assert.equal(message.severity, 2);
        errors++;
      } else {
        assert.equal(message.ruleId, "vue/no-template-shadow");
        assert.equal(message.severity, 1);
        warnings++;
      }
      additions.push(`${packet.file}:${message.line}:${message.column}:${message.ruleId}`);
    }
    assert.deepEqual(
      {
        ...packet,
        messages,
        errorCount: packet.errorCount - errors,
        warningCount: packet.warningCount - warnings,
      },
      original,
    );
  }
  assert.deepEqual(additions, [
    "src/runtime/components/Calendar.vue:167:7:script/no-dupe-keys",
    "src/runtime/components/Calendar.vue:213:7:script/no-dupe-keys",
    "src/runtime/components/Collapsible.vue:54:30:vue/no-template-shadow",
    "src/runtime/components/DashboardSearch.vue:135:7:script/no-dupe-keys",
    "src/runtime/components/DropdownMenu.vue:188:31:vue/no-template-shadow",
    "src/runtime/components/InputRating.vue:96:7:script/no-dupe-keys",
    "src/runtime/components/InputRating.vue:150:16:vue/no-template-shadow",
    "src/runtime/components/Pagination.vue:151:29:vue/no-template-shadow",
    "src/runtime/components/Popover.vue:124:29:vue/no-template-shadow",
    "src/runtime/components/Toast.vue:140:51:vue/no-template-shadow",
    "src/runtime/components/Tooltip.vue:90:26:vue/no-template-shadow",
    "src/runtime/components/Tree.vue:249:7:script/no-dupe-keys",
    "src/runtime/components/content/ContentNavigation.vue:143:7:script/no-dupe-keys",
    "src/runtime/components/content/ContentSearch.vue:309:7:script/no-dupe-keys",
    "src/runtime/components/content/ContentToc.vue:280:36:vue/no-template-shadow",
    "src/runtime/components/content/ContentToc.vue:305:30:vue/no-template-shadow",
  ]);
}

export function admitNuxtUiRekaRefresh(
  root: string,
  alignments: Map<string, LintSnapshotAlignment>,
  support: Support,
) {
  admitRefreshArchive(root, alignments, support, {
    directory: "2026-12-20-nuxt-ui-reka",
    predecessorCommit: "c55a5820946d448a11dc401b6c1012c0d1f2ff31",
    snapshotCommit: "c55a5820946d448a11dc401b6c1012c0d1f2ff31",
    entries: 1,
    policy: verifyNuxtUiRekaRefresh,
  });
}
