import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import path from "node:path";
export function retainCodegen(run, variant, retained, evidence, env, cwd) {
  const id = variant.id;
  const symbols = run(`symbols-${id}`, "nm", ["-n", "-S", "-C", "--defined-only", retained], cwd, env);
  run(`mangled-symbols-${id}`, "nm", ["-n", "-S", "--defined-only", retained], cwd, env, 120000, [0], false);
  run(`frames-${id}`, "objdump", ["--dwarf=frames", retained], cwd, env, 120000, [0], false);
  run(`elf-header-${id}`, "readelf", ["-hW", retained], cwd, env);
  run(`elf-notes-${id}`, "readelf", ["--notes", retained], cwd, env);
  const selected = [], seen = new Set();
  for (const line of symbols.stdout.split("\n")) {
    const match = /^([a-f0-9]+)\s+([a-f0-9]+)\s+[tTwW]\s+(.+)$/u.exec(line);
    if (!match) continue;
    const [, address, size, name] = match;
    const product = /^(?:<)?vize_patina::markup::/u.test(name) && /MarkupRules/u.test(name) && /::(?:new|enter_element|visit_with|visit_element|visit_element_inner|visit_l2_region|visit_relief_children|run)(?:[<(\s]|$)/u.test(name);
    const observer = /^callback_constructor_observer::/u.test(name) && /::(?:observe|memory|main|record|append)(?:[<(\s]|$)/u.test(name);
    if (!(product || observer) || seen.has(address)) continue;
    const start = Number.parseInt(address, 16), bytes = Number.parseInt(size, 16);
    assert(Number.isSafeInteger(start) && Number.isSafeInteger(bytes) && bytes > 0);
    seen.add(address); selected.push({ address, bytes, name });
    run(`selected-${id}-${selected.length}`, "objdump", ["-d", "-C", `--start-address=0x${address}`, `--stop-address=0x${(start + bytes).toString(16)}`, retained], cwd, env, 120000, [0], false);
  }
  assert(selected.some((row) => /^callback_constructor_observer::.*(?:main|observe)/u.test(row.name)), "actual optimized owning observer symbol required; inlining is not disabled");
  writeFileSync(path.join(evidence, `selected-${id}.json`), JSON.stringify(selected, null, 2) + "\n");
  return selected;
}
