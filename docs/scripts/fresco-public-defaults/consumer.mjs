import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";

import * as fresco from "@vizejs/fresco";
import * as components from "@vizejs/fresco/components";
import { renderTui } from "@vizejs/fresco/testing";
import { getCurrentInstance, h } from "vue";

const contracts = JSON.parse(readFileSync(process.argv[2], "utf8"));
const rows = [];
const violations = [];
const warnings = [];
const fixture = {
  Select: { options: [{ label: "First", value: "first" }] },
  List: { items: [{ key: "first", label: "First", value: "first" }] },
  Menu: { items: [{ key: "first", label: "First", value: "first" }] },
  Tabs: { tabs: [{ key: "first", label: "First" }] },
  Tree: {
    data: [{ key: "parent", label: "Parent", children: [{ key: "child", label: "Child" }] }],
  },
};
const booleanProps = {
  Select: ["focused"],
  List: ["focused"],
  Menu: ["focused"],
  Tabs: ["focused", "underline"],
  Tree: ["focused", "showLines"],
};

function canonical(value) {
  return value === undefined ? "undefined" : JSON.stringify(value);
}

function componentInstances(vnode, result = [], visited = new Set()) {
  if (!vnode || typeof vnode !== "object" || visited.has(vnode)) return result;
  visited.add(vnode);
  if (vnode.component) {
    result.push(vnode.component);
    componentInstances(vnode.component.subTree, result, visited);
  }
  if (Array.isArray(vnode.children))
    for (const child of vnode.children) componentInstances(child, result, visited);
  return result;
}

function check(condition, message) {
  if (!condition) violations.push(message);
}

async function observe(name, key, mode) {
  const props = { ...fixture[name] };
  if (key === "underline") Object.assign(props, { modelValue: "first", focused: false });
  if (key === "showLines") Object.assign(props, { expanded: ["parent"], focused: false });
  if (mode !== "omitted") props[key] = mode === "undefined" ? undefined : mode === "true";
  let mounted;
  let rootInstance;
  try {
    assert.equal(fresco[name], components[name], `${name}: public entrypoint identity`);
    mounted = renderTui({
      setup() {
        rootInstance = getCurrentInstance();
        rootInstance.appContext.config.warnHandler = (message) =>
          warnings.push(`${name}: ${message}`);
        return () => h(components[name], props);
      },
    });
    assert.ok(rootInstance, `${name}: actual root Vue instance`);
    const instances = componentInstances(rootInstance.subTree);
    const wrapper = instances.filter((instance) => instance.type.name === `Fresco${name}`);
    const runtime = instances.filter((instance) => instance.type.name === name);
    assert.equal(wrapper.length, 1, `${name}: one actual public SFC wrapper`);
    assert.equal(runtime.length, 1, `${name}: one actual implementation component`);
    const records = contracts[name];
    const wrapperProps = Object.fromEntries(
      records.map(({ name: prop }) => [prop, canonical(wrapper[0].props[prop])]),
    );
    const runtimeProps = Object.fromEntries(
      records.map(({ name: prop }) => [prop, canonical(runtime[0].props[prop])]),
    );
    const frame = mounted.frameSnapshot();
    check(frame.output.includes(name === "Tree" ? "Parent" : "First"), `${name}: visible label`);
    check(frame.tree.children?.length > 0, `${name}: mounted renderer tree`);
    check(frame.protocolNodes.length > 0, `${name}: native protocol projection`);
    rows.push({ component: name, key, mode, wrapperProps, runtimeProps, frame });
    if (key === null) {
      for (const record of records)
        check(
          runtimeProps[record.name] === record.documented,
          `${name}.${record.name}: documented ${record.documented}, public omission ${runtimeProps[record.name]}`,
        );
    } else {
      const record = records.find(({ name: prop }) => prop === key);
      assert.ok(record, `${name}.${key}: source-owned default`);
      const expected = ["true", "false"].includes(mode) ? mode : record.documented;
      check(
        runtimeProps[key] === expected,
        `${name}.${key}/${mode}: expected ${expected}, got ${runtimeProps[key]}`,
      );
      if (key === "underline") {
        const tab = frame.protocolNodes.find(
          (node) => node.nodeType === "text" && node.text === "First",
        );
        assert.ok(tab, "active tab survives native protocol projection");
        check(
          (tab.appearance?.underline === true) === (runtimeProps[key] === "true"),
          `${name}/${mode}: active-tab underline`,
        );
      }
      if (key === "showLines")
        check(
          frame.output.includes("└─") === (runtimeProps[key] === "true"),
          `${name}/${mode}: visible child branch`,
        );
    }
  } catch (error) {
    violations.push(`${name}.${key ?? "defaults"}/${mode}: ${error.stack}`);
  } finally {
    mounted?.unmount();
  }
}

for (const name of Object.keys(fixture)) {
  await observe(name, null, "omitted");
  for (const key of booleanProps[name])
    for (const mode of ["omitted", "undefined", "true", "false"]) await observe(name, key, mode);
}
check(rows.length === 33, "all five wrappers and seven four-way Boolean probes must execute");
check(warnings.length === 0, `Vue warnings: ${warnings.join("; ")}`);
const entrypoints = Object.fromEntries(
  ["@vizejs/fresco", "@vizejs/fresco/components", "@vizejs/fresco/testing", "vue"].map((name) => [
    name,
    import.meta.resolve(name),
  ]),
);
writeFileSync(
  process.argv[3],
  `${JSON.stringify({ nodeEnv: process.env.NODE_ENV, entrypoints, rows, violations, warnings }, null, 2)}\n`,
);
for (const violation of violations) console.error(violation);
process.exitCode = violations.length === 0 ? 0 : 1;
