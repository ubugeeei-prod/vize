import assert from "node:assert/strict";
import fs from "node:fs";

const reference = "    Reference: ";
const publicRoot = "https://github.com/ubugeeei-prod/vize/blob/main/";

/** Derive current CLI expectations; historical reports and actual output stay byte-exact. */
export function cliPublicRuleReferences(expected: string): string {
  return expected
    .split(/(?<=\n)/u)
    .map((line) => {
      assert.ok(
        !line.startsWith(reference + publicRoot),
        "repository-relative authored preimage required",
      );
      if (!line.startsWith(reference + "docs/")) return line;
      const match = /^    Reference: (docs\/content\/[A-Za-z0-9_/-]+\.md)(\r?\n)?$/u.exec(line);
      assert.ok(match, "complete canonical documentation reference line");
      const page = match[1]!;
      assert.ok(!page.split("/").some((part) => part === "." || part === ".."));
      assert.ok(
        fs.statSync(new URL(`../../../${page}`, import.meta.url)).isFile(),
        "committed documentation page",
      );
      return reference + publicRoot + page + (match[2] ?? "");
    })
    .join("");
}
