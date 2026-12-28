/** Invert the instance-only spread probe before older emitter custody. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeRoleMove, roleFolderPath } from "../../role-move-source.ts";
import { recordedSource } from "./reviewed-source.ts";

const producer = "crates/vize_canon/src/virtual_ts/scope/component_events/generic_inference.rs";
const frozen = `tests/_fixtures/byte-custody/${producer}`;
const hunks = [
  {
    before: "        let probe_type = cstr!(\n",
    after:
      "        // Probe instance props only: a generic's would read type parameters as their constraints.\n" +
      "        let probe_type = cstr!(\n",
  },
  {
    before:
      '? P : {{}} : typeof {} extends (props: infer P, ...args: any[]) => any ? P : {{}}, A>)(\\n",\n' +
      "            ctx.indent,\n            ctx.component_ref,\n",
    after: '? P : {{}} : {{}}, A>)(\\n",\n            ctx.indent,\n',
  },
];

// #15201 grouped sequence-valued props in the new emitter. Undo only that
// reviewed image, then let the role-move ledger authenticate its predecessor.
function beforeSequenceValues(current: string): string {
  if (
    createHash("sha256").update(current).digest("hex") !==
    "42410be4f125b9fdc49756dfe1835de01ba32dcde40810a840fd29f464ca70d6"
  ) {
    return current;
  }
  const previous = current
    .replace(
      `    CallbackParameterRewrite, ComponentPropSource, PropSpan, append_prop_value,
    append_props_literal, append_spread_value, callback_parameters_on_ignored_line_with_ranges,
    generated_prop_span, map_rewritten_template_binding,
    prop_entry_sub_spans_with_synthetic_value_gaps, prop_value_source_range,`,
      `    CallbackParameterRewrite, ComponentPropSource, PropSpan, append_props_literal,
    append_spread_value, callback_parameters_on_ignored_line_with_ranges, generated_prop_span,
    map_rewritten_template_binding, prop_entry_sub_spans_with_synthetic_value_gaps,
    prop_value_source_range,`,
    )
    .replace(
      `let value_range = append_prop_value(ts, entry.value());
                let value_start = value_range.start;`,
      `let value_start = ts.len();
                ts.push_str(entry.value());`,
    )
    .replace("                    value_range.end", "                    ts.len()")
    .replace("ts.get(..entry_end).unwrap_or_default(),", "ts,");
  return beforeRoleMove(roleFolderPath(producer), Buffer.from(previous)).toString();
}

/** The producer before the probe skipped generic components; other images pass through. */
export function beforeInstanceSpreadProbe(path: string, current: string): string {
  if (path !== producer) return current;
  const previous = hunks.reduce(
    (text, { before, after }) => text.replace(after, () => before),
    beforeSequenceValues(current),
  );
  const recorded = readFileSync(recordedSource(frozen), "utf8");
  return previous === recorded ? previous : current;
}
