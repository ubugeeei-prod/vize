import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";

import * as fresco from "@vizejs/fresco";
import * as components from "@vizejs/fresco/components";
import { renderTui, type FrescoFrameSnapshot, type RenderTuiResult } from "@vizejs/fresco/testing";
import {
  getCurrentInstance,
  h,
  isVNode,
  nextTick,
  type Component,
  type ComponentInternalInstance,
  type VNode,
} from "vue";

import { assertFrameBufferProjection, observeStyledFrameBuffer } from "./frame-buffer.ts";
import { observeMarkdown } from "./markdown.ts";
import { assertSliderProjection, observeSlider, observeSliderFunctionDefault } from "./slider.ts";

type PublicProps = {
  Select: components.SelectProps<string>;
  List: components.ListProps<string>;
  Menu: components.MenuProps<string>;
  Tabs: components.TabsProps<string>;
  Tree: components.TreeProps<string>;
  Divider: components.DividerProps;
  Stack: components.StackProps;
  Link: components.LinkProps;
  Badge: components.BadgeProps;
  Spinner: components.SpinnerProps;
  Alert: components.AlertProps;
  Avatar: components.AvatarProps;
  Breadcrumb: components.BreadcrumbProps;
  Card: components.CardProps;
  Header: components.HeaderProps;
  Tooltip: components.TooltipProps;
  ScrollBox: components.ScrollBoxProps;
  ScrollBar: components.ScrollBarProps;
  Newline: components.NewlineProps;
  Transform: components.TransformProps;
  FrameBuffer: components.FrameBufferProps;
  Markdown: components.MarkdownProps;
  Slider: components.SliderProps;
};
type ComponentName = keyof PublicProps;
type BooleanProp<Props> = {
  [Key in keyof Props]-?: NonNullable<Props[Key]> extends boolean ? Key : never;
}[keyof Props];
const fixture = {
  Select: { options: [{ label: "First", value: "first" }] },
  List: { items: [{ key: "first", label: "First", value: "first" }] },
  Menu: { items: [{ key: "first", label: "First", value: "first" }] },
  Tabs: { tabs: [{ key: "first", label: "First" }] },
  Tree: {
    data: [{ key: "parent", label: "Parent", children: [{ key: "child", label: "Child" }] }],
  },
  Divider: {},
  Stack: {},
  Link: { text: "Link label" },
  Badge: { label: "Badge label" },
  Spinner: {},
  Alert: { message: "Alert body" },
  Avatar: {},
  Breadcrumb: { items: [{ key: "first", label: "First" }] },
  Card: {},
  Header: { title: "Header title" },
  Tooltip: { text: "Tooltip body" },
  ScrollBox: { itemCount: 3, viewportSize: 2 },
  ScrollBar: { itemCount: 3, viewportSize: 2, offset: 0 },
  Newline: {},
  Transform: { transform: (line: string, index: number) => `${index}:${line.toUpperCase()}` },
  FrameBuffer: { lines: Object.freeze(["  padded  ", "", "日本語 🐟"]) },
  Markdown: { source: "# Title" },
  Slider: {},
} satisfies PublicProps;
const names = Object.keys(fixture) as ComponentName[];
const modes = ["omitted", "undefined", "true", "false"] as const;
type InputMode = (typeof modes)[number];
const booleanProps: { [Name in ComponentName]: readonly BooleanProp<PublicProps[Name]>[] } = {
  Select: ["focused"],
  List: ["focused"],
  Menu: ["focused"],
  Tabs: ["focused", "underline"],
  Tree: ["focused", "showLines"],
  Divider: [],
  Stack: ["wrap"],
  Link: ["underline", "showUrl"],
  Badge: ["border"],
  Spinner: [],
  Alert: ["showIcon"],
  Avatar: ["border"],
  Breadcrumb: [],
  Card: [],
  Header: ["borderBottom"],
  Tooltip: ["visible"],
  ScrollBox: ["focused", "disabled", "showScrollbar", "followOutput"],
  ScrollBar: ["disabled"],
  Newline: [],
  Transform: [],
  FrameBuffer: ["bold", "dim", "italic", "underline", "inverse"],
  Markdown: [],
  Slider: ["focused", "disabled"],
};
const visibleText: Record<Exclude<ComponentName, "FrameBuffer">, string> = {
  Select: "First",
  List: "First",
  Menu: "First",
  Tabs: "First",
  Tree: "Parent",
  Divider: "─".repeat(40),
  Stack: "Stack content",
  Link: "Link label",
  Badge: "Badge label",
  Spinner: "⠋",
  Alert: "Alert body",
  Avatar: "??",
  Breadcrumb: "First",
  Card: "Card body",
  Header: "Header title",
  Tooltip: "Anchor",
  ScrollBox: "Row 0",
  ScrollBar: "█",
  Newline: "",
  Transform: "0:FIRST\n1:SECOND",
  Markdown: "Title",
  Slider: `●${"─".repeat(19)}`,
};
const slotText: Partial<Record<ComponentName, string>> = {
  Stack: "Stack content",
  Card: "Card body",
  Tooltip: "Anchor",
  Transform: "first\nsecond",
};
interface DefaultRecord {
  name: string;
  documented: string;
  runtime: string;
}
interface Observation {
  component: ComponentName;
  key: string | null;
  mode: InputMode;
  wrapperProps: Record<string, string>;
  runtimeProps: Record<string, string>;
  frame: FrescoFrameSnapshot;
  functionDefault?: ReturnType<typeof observeSliderFunctionDefault>;
}
function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
const input = process.argv[2];
const output = process.argv[3];
assert.ok(input && output, "contract input and observation output are required");
const parsed = JSON.parse(readFileSync(input, "utf8")) as unknown;
assert.ok(object(parsed), "default contract object required");
assert.deepEqual(
  Object.keys(parsed).sort(),
  [...names].sort(),
  "all enrolled public components must execute",
);
const contracts = new Map<ComponentName, readonly DefaultRecord[]>(
  names.map((name) => {
    const values: unknown = parsed[name];
    assert.ok(Array.isArray(values) && values.length > 0, `${name}: nonempty default contract`);
    const records = values.map((value: unknown): DefaultRecord => {
      assert.ok(object(value), `${name}: default record object`);
      const { name: prop, documented, runtime } = value;
      assert.ok(
        typeof prop === "string" &&
          prop.length > 0 &&
          typeof documented === "string" &&
          typeof runtime === "string",
        `${name}: named documented default`,
      );
      assert.equal(documented, runtime, `${name}.${prop}: source-owned default`);
      return { name: prop, documented, runtime };
    });
    assert.equal(
      new Set(records.map(({ name: prop }) => prop)).size,
      records.length,
      `${name}: unique default names`,
    );
    return [name, records] as const;
  }),
);
const rows: Observation[] = [];
const violations: string[] = [];
const warnings: string[] = [];
const transformLabelRows: {
  screenReader: boolean;
  input: "omitted" | "undefined" | "value";
  label?: string;
  frame: FrescoFrameSnapshot;
}[] = [];

function canonical(value: unknown): string {
  if (value === undefined) return "undefined";
  if (typeof value === "function") return "[function]";
  const result = JSON.stringify(value);
  assert.ok(typeof result === "string", "observed prop must have a JSON value or be undefined");
  return result;
}
function componentInstances(
  vnode: unknown,
  result: ComponentInternalInstance[] = [],
  visited = new Set<VNode>(),
): ComponentInternalInstance[] {
  if (!isVNode(vnode) || visited.has(vnode)) return result;
  visited.add(vnode);
  if (vnode.component) {
    result.push(vnode.component);
    componentInstances(vnode.component.subTree, result, visited);
  }
  if (Array.isArray(vnode.children))
    for (const child of vnode.children) componentInstances(child, result, visited);
  return result;
}
function check(condition: boolean, message: string): void {
  if (!condition) violations.push(message);
}
async function observe(name: ComponentName, key: string | null, mode: InputMode): Promise<void> {
  const props: Record<string, unknown> = { ...fixture[name] };
  if (name === "Tabs" && key === "underline")
    Object.assign(props, { modelValue: "first", focused: false });
  if (key === "showLines") Object.assign(props, { expanded: ["parent"], focused: false });
  if (name === "Link" && key === "showUrl") props.url = "https://example.test";
  if (mode !== "omitted") {
    assert.ok(key, "explicit prop input requires a key");
    props[key] = mode === "undefined" ? undefined : mode === "true";
  }
  let mounted: RenderTuiResult | undefined;
  const root: { instance?: ComponentInternalInstance } = {};
  try {
    assert.equal(fresco[name], components[name], `${name}: public entrypoint identity`);
    const component: Component = components[name];
    mounted = renderTui({
      setup() {
        const instance = getCurrentInstance();
        assert.ok(instance, `${name}: actual root Vue instance`);
        root.instance = instance;
        instance.appContext.config.warnHandler = (message) => warnings.push(`${name}: ${message}`);
        if (name === "ScrollBox")
          return () =>
            h(component, props, {
              default: ({ index }: components.ScrollBoxItemSlot) => h("text", null, `Row ${index}`),
              start: () => h("text", null, "Start"),
              end: () => h("text", null, "End"),
            });
        const text = slotText[name];
        return () => h(component, props, text ? () => h("text", null, text) : undefined);
      },
    });
    await nextTick();
    assert.ok(root.instance, `${name}: actual mounted root Vue instance`);
    const instances = componentInstances(root.instance.subTree);
    const wrappers = instances.filter((instance) => instance.type === component);
    const implementations = ["Select", "List", "Menu", "Tabs", "Tree"].includes(name)
      ? instances.filter((instance) => instance.type.name === name)
      : wrappers;
    assert.equal(wrappers.length, 1, `${name}: one actual public SFC wrapper`);
    assert.equal(implementations.length, 1, `${name}: one actual implementation component`);
    const wrapper = wrappers[0];
    const runtime = implementations[0];
    assert.ok(wrapper && runtime);
    const records = contracts.get(name);
    assert.ok(records, `${name}: source-owned defaults`);
    const wrapperProps = Object.fromEntries(
      records.map(({ name: prop }) => [prop, canonical(wrapper.props[prop])]),
    );
    const runtimeProps = Object.fromEntries(
      records.map(({ name: prop }) => [prop, canonical(runtime.props[prop])]),
    );
    const frame = mounted.captureFrame();
    const functionDefault =
      name === "Slider" ? observeSliderFunctionDefault(runtime.props.formatValue) : undefined;
    if (name === "Slider")
      assertSliderProjection(mounted, {
        value: 0,
        focused: props.focused === true,
        disabled: props.disabled === true,
        label: "Slider: 0",
      });
    if (name === "FrameBuffer")
      assertFrameBufferProjection(mounted, { ...fixture.FrameBuffer, ...props }, frame);
    else check(frame.output.includes(visibleText[name]), `${name}: visible label`);
    check((frame.tree.children?.length ?? 0) > 0, `${name}: mounted renderer tree`);
    check(frame.protocolNodes.length > 0, `${name}: native protocol projection`);
    if (name === "Markdown")
      check(
        frame.protocolNodes.every((node) => node.appearance?.fg === undefined),
        "Markdown: omitted color props do not add foreground colors",
      );
    if (name === "Newline")
      check(
        frame.protocolNodes.some((node) => node.nodeType === "text" && node.text === "\n"),
        "Newline: actual default newline reaches native protocol",
      );
    if (name === "ScrollBox") {
      check(
        frame.output.includes("Start") && frame.output.includes("End"),
        "ScrollBox: public start/end slots render",
      );
      check(
        frame.protocolNodes.some((node) => node.nodeType === "text" && node.text === "█") ===
          (runtimeProps.showScrollbar === "true"),
        `ScrollBox/${mode}: visible indicator`,
      );
    }
    if (name === "Link") {
      const label = frame.protocolNodes.find(
        (node) => node.nodeType === "text" && node.text === "Link label",
      );
      check(
        (label?.appearance?.underline === true) === (runtimeProps.underline === "true"),
        `Link/${mode}: native underline`,
      );
      check(
        frame.output.includes("https://example.test") ===
          (runtimeProps.showUrl === "true" && props.url !== undefined),
        `Link/${mode}: visible URL`,
      );
    }
    if (name === "Tooltip")
      check(
        frame.output.includes("Tooltip body") === (runtimeProps.visible === "true"),
        `Tooltip/${mode}: visible panel`,
      );
    if (name === "Avatar")
      check(
        frame.protocolNodes.some((node) => node.border === "rounded") ===
          (runtimeProps.border === "true"),
        `Avatar/${mode}: native border`,
      );
    if (name === "Badge")
      check(
        frame.protocolNodes.some((node) => node.border === "single") ===
          (runtimeProps.border === "true"),
        `Badge/${mode}: native border`,
      );
    if (name === "Alert")
      check(
        frame.output.includes("ℹ") === (runtimeProps.showIcon === "true"),
        `Alert/${mode}: visible icon`,
      );
    if (name === "Header")
      check(
        frame.output.includes("─".repeat(80)) === (runtimeProps.borderBottom === "true"),
        `Header/${mode}: bottom border`,
      );
    rows.push({ component: name, key, mode, wrapperProps, runtimeProps, frame, functionDefault });
    if (key === null) {
      for (const record of records) {
        if (name === "Slider" && record.name === "formatValue") {
          assert.equal(record.documented, "(value) => String(value)");
          assert.ok(
            functionDefault,
            "Function behavior is separate from source-expression evidence",
          );
          continue;
        }
        check(
          runtimeProps[record.name] === record.documented,
          `${name}.${record.name}: documented ${record.documented}, public omission ${runtimeProps[record.name]}`,
        );
      }
    } else {
      const record = records.find(({ name: prop }) => prop === key);
      assert.ok(record, `${name}.${key}: source-owned default`);
      const expected =
        mode === "true" || mode === "false"
          ? mode
          : name === "FrameBuffer" && mode === "undefined"
            ? "undefined"
            : record.documented;
      check(
        runtimeProps[key] === expected,
        `${name}.${key}/${mode}: expected ${expected}, got ${runtimeProps[key]}`,
      );
      if (name === "Tabs" && key === "underline") {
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
  } catch (error: unknown) {
    violations.push(
      `${name}.${key ?? "defaults"}/${mode}: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
    );
  } finally {
    mounted?.unmount();
  }
}
for (const name of names) {
  await observe(name, null, "omitted");
  for (const key of booleanProps[name]) for (const mode of modes) await observe(name, key, mode);
}
for (const scenario of [
  { screenReader: false, input: "value", label: "Accessible" },
  { screenReader: true, input: "omitted", label: undefined },
  { screenReader: true, input: "undefined", label: undefined },
  { screenReader: true, input: "value", label: "Accessible" },
  { screenReader: true, input: "value", label: "" },
] as const) {
  let mounted: RenderTuiResult | undefined;
  try {
    const props: components.TransformProps = { transform: fixture.Transform.transform };
    if (scenario.input !== "omitted") props.accessibilityLabel = scenario.label;
    mounted = renderTui(
      {
        setup() {
          const instance = getCurrentInstance();
          assert.ok(instance);
          instance.appContext.config.warnHandler = (message) =>
            warnings.push(`Transform: ${message}`);
          return () => h(components.Transform, props, () => h("text", null, slotText.Transform));
        },
      },
      { screenReader: scenario.screenReader },
    );
    await nextTick();
    const frame = mounted.captureFrame();
    const expected =
      scenario.screenReader && scenario.label ? scenario.label : visibleText.Transform;
    check(
      frame.output === expected,
      `Transform/${scenario.screenReader}/${scenario.input}: actual transformed/replacement output`,
    );
    check(
      frame.protocolNodes.some((node) => node.nodeType === "text" && node.text === expected),
      "Transform: actual content reaches native protocol",
    );
    transformLabelRows.push({ ...scenario, frame });
  } catch (error: unknown) {
    violations.push(
      `Transform label scenario: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
    );
  } finally {
    mounted?.unmount();
  }
}
check(transformLabelRows.length === 5, "all real screen-reader label scenarios must execute");
let styledFrameBuffer: FrescoFrameSnapshot | undefined;
try {
  styledFrameBuffer = await observeStyledFrameBuffer(warnings);
} catch (error: unknown) {
  violations.push(
    `FrameBuffer explicit payload: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
  );
}
check(styledFrameBuffer !== undefined, "FrameBuffer explicit payload must execute");
let markdownRows: Awaited<ReturnType<typeof observeMarkdown>> = [];
try {
  markdownRows = await observeMarkdown(warnings);
} catch (error: unknown) {
  violations.push(
    `Markdown extension path: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
  );
}
check(markdownRows.length === 3, "all three real Markdown extension scenarios must execute");
let slider: Awaited<ReturnType<typeof observeSlider>> | undefined;
try {
  slider = await observeSlider(warnings);
} catch (error: unknown) {
  violations.push(
    `Slider extension path: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
  );
}
check(slider?.rows.length === 8, "all eight real Slider interaction scenarios must execute");
check(
  rows.length === 131,
  "all twenty-three public components and twenty-seven four-way Boolean probes must execute",
);
check(warnings.length === 0, `Vue warnings: ${warnings.join("; ")}`);
const nativeAddons = Object.keys(createRequire(import.meta.url).cache).filter((filename) =>
  filename.endsWith(".node"),
);
check(nativeAddons.length === 0, "JS renderer qualification must not load a terminal native addon");
const entrypoints = Object.fromEntries(
  ["@vizejs/fresco", "@vizejs/fresco/components", "@vizejs/fresco/testing", "vue"].map((name) => [
    name,
    import.meta.resolve(name),
  ]),
);
writeFileSync(
  output,
  `${JSON.stringify({ nodeEnv: process.env.NODE_ENV, entrypoints, rows, transformLabelRows, styledFrameBuffer, markdownRows, slider, violations, warnings, nativeAddons }, null, 2)}\n`,
);
for (const violation of violations) console.error(violation);
process.exitCode = violations.length === 0 ? 0 : 1;
