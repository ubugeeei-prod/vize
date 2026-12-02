/** Independent original Babel controls; never invokes the Vize compiler. */
import { captureAdditionalComponentPolicies } from "./jsx-component-reference-contract.ts";

const observe = `let previousChildren;
const report = node => {
  const children = node.children;
  events.push("policy:shape:" + (Array.isArray(children) ? "array" : typeof children));
  events.push("policy:same:" + (previousChildren === children));
  previousChildren = children;
  if (Array.isArray(children)) events.push("policy:items:" + children.map(value => Vue.isVNode(value) ? "vnode:" + value.type : typeof value).join(","));
  else if (children && typeof children === "object") events.push("policy:keys:" + Reflect.ownKeys(children).map(String).join(","));
  return receive(node);
};\n`;

export const additionalComponentPolicies = [
  {
    id: "callback-object-shadow-cannot-capture-module-slot-helper",
    source:
      observe +
      `const Local = ObjectComponent; const render = (Object, _isVNode) => report(<Local id={read("id")}>{getSlotValue("object")}</Local>);`,
  },
  {
    id: "module-object-binding-controls-original-slot-helper",
    source:
      observe +
      `const Object = { prototype: { toString: { call(value) { events.push("module:toString"); return "[object Object]"; } } } }; const Local = ObjectComponent; const render = () => report(<Local id={read("id")}>{getSlotValue("object")}</Local>);`,
  },
  {
    id: "bound-keepalive-identifier-uses-array-children",
    source:
      observe +
      `const KeepAlive = ObjectComponent; const slots = getSlotValue("function"); const render = () => report(<KeepAlive id={read("id")}>{slots}</KeepAlive>);`,
  },
  {
    id: "member-keepalive-call-is-eager-array-child-without-slot-probe",
    source:
      observe +
      `const types = { KeepAlive: ObjectComponent }; const render = () => report(<types.KeepAlive id={read("id")}>{getSlotValue("function")}</types.KeepAlive>);`,
  },
  {
    id: "member-fragment-number-identifier-uses-array-children",
    source:
      observe +
      `const types = { _Fragment12: ObjectComponent }; const slots = getSlotValue("function"); const render = () => report(<types._Fragment12 id={read("id")}>{slots}</types._Fragment12>);`,
  },
  {
    id: "fragment-prefix-with-suffix-remains-component-slot-probe",
    source:
      observe +
      `const FragmentName = ObjectComponent; const render = () => report(<FragmentName id={read("id")}>{getSlotValue("object")}</FragmentName>);`,
  },
  {
    id: "array-policy-function-child-retains-authored-default-function",
    source:
      observe +
      `const types = { KeepAlive: ObjectComponent }; const render = () => report(<types.KeepAlive id={read("id")}>{() => [read("default")]}</types.KeepAlive>);`,
  },
  {
    id: "array-policy-object-child-retains-authored-slots-object",
    source:
      observe +
      `const types = { _Fragment12: ObjectComponent }; const render = () => report(<types._Fragment12 id={read("id")}>{{ default: () => [read("default")] }}</types._Fragment12>);`,
  },
  {
    id: "array-policy-external-slots-expression-is-unused",
    source:
      observe +
      `const types = { KeepAlive: ObjectComponent }; const render = () => report(<types.KeepAlive id={read("id")} v-slots={getSlotValue("object")}>{read("child")}</types.KeepAlive>);`,
  },
  {
    id: "sole-authored-map-retains-species-this-arguments-and-once-order",
    source:
      observe +
      `class Rows extends Array { static get [Symbol.species]() { events.push("species"); return Array; } } const rows = new Rows(1, 2); const Local = ObjectComponent; const render = () => report(<Local id={read("id")}>{rows.map(function(value) { events.push("map:" + value + ":" + this.label + ":" + arguments[0]); return <i>{value}</i>; }, { label: "ctx" })}</Local>);`,
  },
  {
    id: "comments-do-not-split-sole-authored-call-policy",
    source:
      observe +
      `const Local = ObjectComponent; const render = () => report(<Local id={read("id")}>{/* before */}{getSlotValue("object")}{/* after */}</Local>);`,
  },
] as const;

export function captureAdditionalComponentPolicyContract() {
  return captureAdditionalComponentPolicies(additionalComponentPolicies);
}
