/**
 * The authored component of the `tsx` receipts, and of the `jsx` ones with the
 * same types in JSDoc. `value` is a Vue-mode-only API.
 */
export function tsxComponent(value: string, jsdoc = false): string {
  const label = jsdoc
    ? '/** @type {import("vue").Ref<string | undefined>} */ (ref())'
    : "ref<string>()";
  return `/* 雪🌸 */
import { ${value}, defineComponent, ref } from "vue";

const label = ${label};
${jsdoc ? "/** @type {number} */\n" : ""}export const count${jsdoc ? "" : ": number"} = 1;
export const mode = ${value};
const Card = defineComponent({
  props: { size: { type: Number, required: true } },
  render: () => <i />,
});
export default defineComponent({
  render: () => (
    <p title="雪🌸">
      {label.value ? label.value.trim() : "雪🌸"} <Card size={count} />
    </p>
  ),
});
`;
}

/** `spelling` and `assignment` are the messages shared with the other script kinds. */
export function tsxMutations(spelling: string, assignment: string, jsdoc = false) {
  return {
    negative: {
      replace: [
        ["= 1;", '= "雪🌸";'],
        ["value.trim()", "value.trimm()"],
        ["size={count}", 'size="雪🌸"'],
      ] as Array<[string, string]>,
      findings: [
        { at: jsdoc ? "count =" : "count: number", message: assignment },
        { at: "trimm", message: spelling },
        { at: "size=", message: assignment },
      ],
    },
    // The guarded read and the passed prop stay valid; without them both fail.
    boundary: {
      replace: [
        [': "雪🌸"}', ": label.value.trim()}"],
        ["<Card size={count} />", "<Card />"],
      ] as Array<[string, string]>,
      findings: [
        { at: "label.value.trim", message: "[TS18048] 'label.value' is possibly 'undefined'." },
        { at: "Card />", message: "[TS2345] Missing required prop `size`." },
      ],
    },
    "malformed-edit": {
      replace: [["</p>", "</p"]] as Array<[string, string]>,
      findings: [{ at: "),\n});", message: "JSX parse error: Expected `>` but found `)`" }],
    },
  };
}
