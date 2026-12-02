import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { gitTrackedFiles } from "../../tools/support/git-tracked-files.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));

/**
 * The longest repository-relative path a tracked file may have.
 *
 * Git for Windows checks out nothing longer than MAX_PATH (260 UTF-16 units
 * including the terminator) unless `core.longpaths` is set, and a fresh
 * clone does not set it. 200 leaves 59 units for the checkout root:
 * `C:\runner\_work\vize\vize\baseline\` (35) on the Windows runners, or
 * `C:\Users\<name>\source\repos\vize\` with a worktree directory below it
 * on a contributor's machine.
 */
const MAX_RELATIVE_PATH = 200;

test("every tracked path fits a Windows checkout without long paths", () => {
  // String length counts UTF-16 units, as Windows counts a path.
  const tooLong = gitTrackedFiles(root)
    .filter((file) => file.length > MAX_RELATIVE_PATH)
    .map((file) => `${file.length} ${file}`);
  assert.deepEqual(
    tooLong,
    [],
    `shorten these paths to ${MAX_RELATIVE_PATH} characters or fewer (for an insta snapshot, ` +
      "name it and set `prepend_module_to_snapshot => false`)",
  );
});
