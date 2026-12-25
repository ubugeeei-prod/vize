/** Invert the instance-only spread probe before older emitter custody. */
import { readFileSync } from "node:fs";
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

/** The producer before the probe skipped generic components; other images pass through. */
export function beforeInstanceSpreadProbe(path: string, current: string): string {
  if (path !== producer) return current;
  const previous = hunks.reduce(
    (text, { before, after }) => text.replace(after, () => before),
    current,
  );
  const recorded = readFileSync(recordedSource(frozen), "utf8");
  return previous === recorded ? previous : current;
}
