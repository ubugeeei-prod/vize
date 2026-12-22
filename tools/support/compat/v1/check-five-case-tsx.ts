/** The authored component of the `tsx` receipts. `value` is a Vue-mode-only API. */
export function tsxComponent(value: string): string {
  return `/* 雪🌸 */
import { ${value}, defineComponent, ref } from "vue";

const label = ref<string>();
export const count: number = 1;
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
export function tsxMutations(spelling: string, assignment: string) {
  return {
    negative: {
      replace: [
        ["number = 1", 'number = "雪🌸"'],
        ["value.trim()", "value.trimm()"],
        ["size={count}", 'size="雪🌸"'],
      ] as Array<[string, string]>,
      findings: [
        { at: "count: number", message: assignment },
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
