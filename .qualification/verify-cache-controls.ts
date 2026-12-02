/** Require every frozen protocol control to execute positively in hosted TAP. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const [path, ...extra] = process.argv.slice(2);
assert(path && extra.length === 0, "protocol-controls.tap");
const names = [
  "sorted-key encoding matches the frozen full original packet",
  "the full packet preserves duplicate diagnostics and all program options",
  "packet validation rejects missing coverage, duplicate files, wrong counts, and unknown metadata",
  "the plan parser rejects missing controls and unbalanced or unpinned settings",
  "warm witnesses refuse missing receipts and rewritten or dropped build info",
  "full 16-pair campaign balances lanes/cases/sides and keeps separate fresh/primed roots",
  "complete packet drift retains failed raw receipts and the fresh cache",
  "stderr and malformed cache receipts fail with invocation evidence retained",
  "unowned/existing fresh roots and a changed complete corpus are rejected",
  "advisory recipe matches original argument order and one-thread/Go-eight environment",
  "the pinned source grammar ignores only named finite nonnegative Duration fields",
  "malformed default reporting cannot qualify through a valid JSON packet",
  "all 16 advisory pairs authenticate complete packets outside timing in the same stable caches",
  "a format-only probe that rewrites either build-info or receipt bytes fails with both raw receipts",
  "physical cache admission rejects direct and symlinked roots inside the corpus",
  "source custody retains exact patch bytes under ambient Git abbreviation widths eight and eleven",
  "a wrong source head is refused before any custody receipt is written",
  "exact median bounds use ranks nineteen and eleven at alpha one over two hundred forty",
  "ratio ordering and zero margin use exact integer comparisons without rounding offsets",
  "all twelve candidate bounds and both authenticated gates are required without AA or HH adjustment",
  "gate readers refuse missing files stale plans wrong sources and changed evidence bytes",
  "actual witness bytes remain independently rehashable after fresh cache cleanup",
  "retained blobs and build-info witnesses refuse symlink escapes instead of hiding archive omissions",
  "retention refuses missing or wrong blobs and preserves the observed bytes on a corrupt slot",
  "malformed receipts and every other witness file are archived before refusal and cleanup",
  "one snapshot buffer supplies hashes and deduplicated blobs despite later source mutation",
  "normal ELF and pinned Corsa byte images survive source cleanup and cannot be replaced by loader stubs",
  "prospective schedule retains 1372 primary and 456 authentication calls with balanced RSS for all cases",
  "independent archive audit replays a complete typed packet then refuses missing manifests and altered roles",
  "independent custody refuses wrong roles order commands thread settings and reused fresh or primed scopes",
  "correctness admission refuses a wrong controller run artifact digest or unsuccessful result",
  "successful metadata alone cannot produce a correctness gate without actual retained source tests and ELF bytes",
  "preflight wrapper forwards real child argv environment exit and complete streams before common cleanup",
  "preflight wrapper preserves malformed JSON and receipt bytes before refusing integrity",
  "preflight wrapper retains populated fresh-scope bytes and refuses to invoke the child",
  "preflight wrapper refuses corrupt retained blobs without masking native output or losing observed bytes",
  "preflight wrapper rejects physical cwd aliases and retention overlap before running a child",
  "preflight native entrypoint is a static typed executable with dispatchable mode",
  "preflight timeout retains partial child streams and cache bytes before common cleanup",
  "untimed preflight audit replays all sixty complete records and refuses byte control and owner drift",
];
const lines = readFileSync(path, "utf8").split(/\r?\n/u);
const passed = lines.filter((line) => /^ok [0-9]+ - /u.test(line));
assert.equal(passed.length, names.length, "missing or extra named protocol controls");
for (const name of names)
  assert.equal(
    passed.filter((line) => line.replace(/^ok [0-9]+ - /u, "") === name).length,
    1,
    `missing, skipped or duplicate control: ${name}`,
  );
for (const expected of [
  `1..${names.length}`,
  `# tests ${names.length}`,
  `# pass ${names.length}`,
  "# fail 0",
  "# cancelled 0",
  "# skipped 0",
  "# todo 0",
])
  assert.equal(
    lines.filter((line) => line === expected).length,
    1,
    `missing positive TAP guard: ${expected}`,
  );
console.log(`verified ${names.length} named protocol controls with no skips`);
