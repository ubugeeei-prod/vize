import { writeFileSync } from "node:fs";
import path from "node:path";
import { ARCHES, OPERATIONS, catalog, corrected } from "./contract.mjs";
const median = (values) => { const sorted = [...values].sort((a,b) => a-b); return sorted[Math.floor(sorted.length/2)]; };
const parsed = (envelope) => JSON.parse(envelope.raw.stdout);
export function report(manifest, evidence) {
  const rows = [];
  for (const arch of ARCHES) for (const operation of OPERATIONS) for (const plan of catalog()) {
    const subset = manifest.samples.filter((row) => row.arch === arch && row.operation === operation && row.case_id === plan.case.id);
    const comparable = operation === "construct" || !corrected(plan);
    const scopes = {};
    for (const scope of ["cold", "warm"]) {
      const values = subset.map((row) => {
        const base = parsed(row.base)[scope], head = parsed(row.head)[scope];
        return [base.elapsed_ns/(base.iterations ?? 1), head.elapsed_ns/(head.iterations ?? 1)];
      });
      scopes[scope] = { pairs: values.length, base_median_ns: median(values.map(v=>v[0])), head_median_ns: median(values.map(v=>v[1])), paired_median_delta_ns: comparable ? median(values.map(v=>v[1]-v[0])) : null, paired_median_change_percent: comparable ? median(values.map(v=>(v[1]/v[0]-1)*100)) : null, slower_pairs: comparable ? values.filter(v=>v[1]>v[0]).length : null };
    }
    rows.push({ arch, operation, case_id: plan.case.id, comparable, comparability: comparable ? "same-work" : "non-comparable-functional-correction", ...scopes });
  }
  const result = { schema: 1, purpose: "Supplementary exact-source constructor/callback diagnostic, no qualification thresholds", status: "complete-observation", sources: manifest.sources, counts: { variants: manifest.variants.length, captures: manifest.captures.length, timing_pairs: manifest.samples.length, allocation_observations: manifest.allocations.length, instrumented_windows: manifest.allocations.length*2, rss_pairs: manifest.memory.length, rss_children: manifest.memory.length*2 }, functional: manifest.captures.map(row=>({variant_id:row.variant_id,case_id:row.case_id,status:row.validation.witness.status,functional_pass:row.validation.functional_pass,expected_exit:row.validation.expected_exit})), latency: rows, allocations: manifest.allocations, memory: manifest.memory, limitations: ["Original stage and full-product qualification remain required.","This E162-to-0ebf current-main diagnostic does not clear the separate frozen original70 qualification HOLD.","Corrected Batch callback work is non-comparable on both source sides.","ABI size is not actual stack usage; actual optimized symbols/disassembly/unwind are retained.","Every fixed sample is retained; no observations were filtered or repeated for favorable timing."] };
  writeFileSync(path.join(evidence,"report.json"),JSON.stringify(result,null,2)+"\n");
  const lines=["Supplementary callback constructor observations; no performance approval.","",...Object.entries(result.counts).map(([key,value])=>`${key}: ${value}`),"","arch\toperation\tcase\tcomparable\tcold paired %\twarm paired %\twarm slower/31"];
  for(const row of rows) lines.push([row.arch,row.operation,row.case_id,row.comparable,row.cold.paired_median_change_percent,row.warm.paired_median_change_percent,row.warm.slower_pairs].join("\t"));
  writeFileSync(path.join(evidence,"summary.txt"),lines.join("\n")+"\n");
}
