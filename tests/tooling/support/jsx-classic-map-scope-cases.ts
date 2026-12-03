/** Original-source characterization only; no Vize code is invoked here. */
const observe = `
function raw(value) {
  if (Vue.isVNode(value)) return { kind: "vnode", type: typeof value.type === "string" ? value.type : typeof value.type, props: value.props, propKeys: Reflect.ownKeys(value.props || {}).map(String), patchFlag: value.patchFlag, dynamicProps: value.dynamicProps, children: raw(value.children) };
  if (Array.isArray(value)) return { kind: "array", length: value.length, ownKeys: Reflect.ownKeys(value).map(String), entries: Object.keys(value).map(key => [key, raw(value[key])]) };
  if (value === undefined) return { kind: "undefined" };
  if (value && typeof value === "object") return { kind: "object", ownKeys: Reflect.ownKeys(value).map(String) };
  if (typeof value === "function") return { kind: "function", name: value.name };
  return value;
}
const report = node => { events.push("raw:" + JSON.stringify(raw(node))); return receive(node); };
`;
const intrinsic = (expression: string, prefix = 'const rows = ["a", "b"];') =>
  observe + prefix + `\nconst render = () => report(<ul id={read("id")}>{${expression}}</ul>);`;
const factory = (expression: string) =>
  observe +
  `const rows = ["a", "b"]; function Factory() { return () => report(<ul id={read("id")}>{${expression}}</ul>); } const render = new Factory();`;

export const classicMapScopeInputs = [
  {
    id: "intrinsic-simple-classic-control",
    source: intrinsic(
      "rows.map(function(value, index) { return <i data-index={index}>{value}</i>; })",
    ),
  },
  {
    id: "intrinsic-own-arguments-index-and-array",
    source: intrinsic(
      'rows.map(function(value) { return <i data-index={(events.push("arguments:" + arguments[1] + ":" + arguments[2].length), arguments[1])}>{value}:{arguments[2].length}</i>; })',
    ),
  },
  {
    id: "intrinsic-strict-own-this",
    source: factory(
      'rows.map(function(value) { "use strict"; return <i data-this={(events.push("this:" + String(this)), String(this))}>{value}</i>; })',
    ),
  },
  {
    id: "intrinsic-named-self-over-outer-binding",
    source: intrinsic(
      'rows.map(function callback(value) { return <i data-self={(events.push("self:" + callback.name), callback.name)}>{value}</i>; })',
      'const callback = { name: "outer" }; const rows = ["a", "b"];',
    ),
  },
  {
    id: "intrinsic-own-new-target-inside-constructor",
    source: factory(
      'rows.map(function(value) { return <i data-target={(events.push("new-target:" + String(new.target)), String(new.target))}>{value}</i>; })',
    ),
  },
  {
    id: "nested-arrow-captures-own-arguments-and-this",
    source: intrinsic(
      'rows.map(function(value) { "use strict"; return <i data-capture={(() => { events.push("arrow:" + arguments[1] + ":" + String(this)); return arguments[1]; })()}>{value}</i>; })',
    ),
  },
  {
    id: "nested-arrow-captures-own-new-target-and-self",
    source: factory(
      'rows.map(function callback(value) { return <i data-capture={(() => { events.push("arrow-target:" + String(new.target) + ":" + callback.name); return callback.name; })()}>{value}</i>; })',
    ),
  },
  {
    id: "nonsole-component-own-arguments",
    source:
      observe +
      'const rows = ["a", "b"]; const Local = ObjectComponent; const render = () => report(<Local id={read("id")}><b>before</b>{rows.map(function(value) { return <i data-index={(events.push("nonsole:" + arguments[1]), arguments[1])}>{value}</i>; })}<b>after</b></Local>);',
  },
  {
    id: "nested-regular-function-owns-arguments-control",
    source: intrinsic(
      'rows.map(function(value, index) { return <i data-inner={(function inner() { events.push("inner:" + arguments.length); return arguments.length; })()}>{value}:{index}</i>; })',
    ),
  },
  {
    id: "shadowed-named-self-arrow-parameter-control",
    source: intrinsic(
      'rows.map(function callback(value) { return <i data-shadow={(callback => callback.name)({ name: "shadow" })}>{value}</i>; })',
    ),
  },
  {
    id: "arrow-callback-retains-outer-arguments-control",
    source:
      observe +
      'const rows = ["a", "b"]; function outer(label) { return () => report(<ul id={read("id")}>{rows.map((value, index) => <i data-outer={(events.push("outer:" + arguments[0]), arguments[0])}>{value}:{index}</i>)}</ul>); } const render = outer("lexical");',
  },
  {
    id: "explicit-this-arg-original-call-control",
    source: intrinsic(
      'rows.map(function(value, index) { return <i data-this={(events.push("receiver:" + this.label + ":" + index), this.label)}>{value}</i>; }, { label: "receiver" })',
    ),
  },
  {
    id: "method-getter-preserves-this-and-callback-arguments",
    source: intrinsic(
      'rows.map(function(value) { return <i data-method={(events.push("callback:" + this.label + ":" + arguments[1]), this.label)}>{value}</i>; })',
      'const rows = { get map() { events.push("method:get"); return function(callback) { events.push("method:this:" + (this === rows)); return [callback.call({ label: "method" }, "value", 7, rows)]; }; } };',
    ),
  },
  {
    id: "method-getter-scope-free-broader-gap",
    source: intrinsic(
      "rows.map(function(value, index) { return <i data-index={index}>{value}</i>; })",
      'const rows = { get map() { events.push("scope-free:get"); return function(callback) { events.push("scope-free:call:" + (this === rows)); return [callback("value", 7, rows)]; }; } };',
    ),
  },
  {
    id: "array-species-scope-free-broader-gap",
    source: intrinsic(
      "rows.map(function(value, index) { return <i data-index={index}>{value}</i>; })",
      'class Rows extends Array { static get [Symbol.species]() { events.push("species"); return Array; } } const rows = Rows.of("a", "b");',
    ),
  },
  {
    id: "sparse-holes-scope-free-broader-gap",
    source: intrinsic(
      'rows.map(function(value, index) { return <i data-index={(events.push("visited:" + index), index)}>{value}</i>; })',
      '/* original astral position: 😀 */ const rows = [, "a", , "b"];',
    ),
  },
] as const;
