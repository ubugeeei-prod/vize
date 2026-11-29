/** Preserve the complete constructor producer before its mirror-only export. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeNamedComponent } from "./named-component-transition.ts";

export const constructorExportSource =
  "crates/vize_canon/src/virtual_ts/generator/component_constructors.rs";
const beforeSha = "16a03c4ef2936ea7d6454630fa1389323b86fa1813307cc8db3170c99bae79f4";
const afterSha = "6dffd584cd8762671339be0b9bd257fac93bc2d76ad98c5e593d96eb57ad7fd5";
const addition = `        // Declaration consumers can name the signature instead of recursively
        // serializing its conditional return through every registered child.
        if aliases.hoist_shared_preamble
            && aliases.has_authored_default
            && !aliases.named_component_export
        {
            ts.push_str("export ");
        }
`;
const sha = (source: string) => createHash("sha256").update(source).digest("hex");

function predecessor(): string {
  const source = readFileSync(
    new URL(`../../../../tests/_fixtures/byte-custody/${constructorExportSource}`, import.meta.url),
    "utf8",
  );
  assert.equal(Buffer.byteLength(source), 12_480);
  assert.equal(sha(source), beforeSha, "complete frozen constructor producer");
  return source;
}

/** New source must invert to every original byte; older layers keep their own pins. */
export function beforeConstructorExport(path: string, current: string): string {
  current = beforeNamedComponent(path, current);
  if (path !== constructorExportSource || sha(current) !== afterSha) return current;
  assert.equal(current.split(addition).length, 2, "one mirror-only constructor export");
  const previous = current.replace(addition, "");
  assert.equal(previous, predecessor(), "the constructor signature and all branches stay exact");
  return previous;
}

/** Historical admissions read their frozen producer rather than the changed file. */
export function readHistoricalConstructorSource(relative: string): string {
  if (relative === `../../../../${constructorExportSource}`) return predecessor();
  return readFileSync(new URL(relative, import.meta.url), "utf8");
}
