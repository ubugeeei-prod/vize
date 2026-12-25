// A user plugin that owns one custom block: `<note>` becomes a component option.
export function noteBlock() {
  return {
    name: "live-edits:note-block",
    transform(code, id) {
      if (!/[?&]vue&type=note\b/.test(id)) return;
      return {
        code: `export default (component) => { component.note = ${JSON.stringify(code.trim())}; };`,
        map: null,
      };
    },
  };
}
