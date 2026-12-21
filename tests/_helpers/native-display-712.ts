import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

export function nativeDisplayVersion(executable: string) {
  const stdout = execFileSync(executable, ["--version"], { encoding: "utf8" });
  if (stdout === "Version 7.0.2\n") return "7.0.2";
  assert.equal(stdout, "Version 7.1.2\n");
  return "7.1.2";
}

// Derive the new expected bytes only from the pinned predecessor. Never
// normalize the observed report or discard code, location or source text.
export function vue2ElmDisplay712(original: string) {
  const before = "... 32 more ...; add: () => ...; }";
  const after = "... 32 more ...; add: ...; }";
  const changed = original.split("\n").filter((line) => line.includes(before));
  assert.equal(changed.length, 6);
  assert.deepEqual(
    changed.map((line) => line.trim().split(" Argument")[0]),
    [
      '"error:17:25814 [TS2345]',
      '"error:17:25916 [TS2345]',
      '"error:17:25953 [TS2345]',
      '"error:17:26090 [TS2345]',
      '"error:17:26195 [TS2345]',
      '"error:17:26230 [TS2345]',
    ],
  );
  for (const line of changed) assert.equal(line.split(before).length, 3);
  return original.replaceAll(before, after);
}

export function strictAttrsDisplay712(previous: Record<string, string[]>) {
  const before = "zoomAndPan?: unknown; } & { ...; }";
  const diagnostics = previous["App.vue"];
  assert.ok(diagnostics);
  assert.equal(diagnostics.length, 4);
  return {
    ...previous,
    "App.vue": diagnostics.map((message) => {
      assert.match(message, /^error:\d+:\d+ \[TS2353\] /u);
      assert.equal(message.split(before).length, 2);
      return message.replace(before, "zoomAndPan?: unknown; } & ...");
    }),
  };
}
