import assert from "node:assert/strict";

import { Slider, type SliderProps } from "@vizejs/fresco/components";
import {
  findNodes,
  firstChild,
  renderTui,
  type FrescoFrameSnapshot,
  type RenderTuiResult,
} from "@vizejs/fresco/testing";
import { getCurrentInstance, h, nextTick, ref, type VNode } from "vue";

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Observe an actual function value; keep these results separate from source-expression evidence. */
export function observeSliderFormatter(value: unknown) {
  assert.equal(typeof value, "function", "The public formatter must remain a function value");
  const formatter = value as (input: number) => unknown;
  return [-0, 0, -2, 1.25, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY].map(
    (input) => {
      const output = formatter(input);
      assert.equal(output, String(input), "Actual default formatter must convert its argument");
      return { input: Object.is(input, -0) ? "-0" : String(input), output };
    },
  );
}

/** Vue must retain the emitted Function default as a callback rather than invoke a factory. */
export function observeSliderFunctionDefault(value: unknown) {
  const component: unknown = Slider;
  assert.ok(object(component) && object(component.props));
  const descriptor = component.props.formatValue;
  assert.ok(object(descriptor), "The compiled formatter must have a prop descriptor");
  assert.equal(descriptor.type, Function, "The actual emitted constructor must be Function");
  assert.equal(Object.hasOwn(descriptor, "skipFactory"), false);
  assert.equal(value, descriptor.default, "Vue must deliver the emitted callback unchanged");
  return {
    constructor: "Function",
    implementation: Function.prototype.toString.call(value),
    behavior: observeSliderFormatter(value),
  };
}

/** Check actual host and protocol cells against independently supplied public inputs. */
export function assertSliderProjection(
  mounted: RenderTuiResult,
  input: { value: number; focused: boolean; disabled: boolean; label: string },
) {
  const frame = mounted.captureFrame();
  const root = firstChild(mounted);
  const style = { flexDirection: "row", width: "20", height: "1" };
  assert.deepEqual(root.props.style, style);
  const boxes = frame.protocolNodes.filter((node) => node.nodeType === "box");
  assert.equal(boxes.length, 1);
  assert.deepEqual(boxes[0]?.style, style);
  assert.equal(root.props["aria-role"], "slider");
  assert.equal(root.props["aria-label"], input.label);
  assert.deepEqual(root.props["aria-state"], {
    orientation: "horizontal",
    valueMin: 0,
    valueMax: 100,
    valueNow: input.value,
  });
  const hosts = findNodes(mounted.root, () => true);
  assert.equal(hosts.length, frame.protocolNodes.length);
  const thumb = Math.round((input.value / 100) * 19);
  let cell = 0;
  for (const [index, host] of hosts.entries()) {
    const node = frame.protocolNodes[index];
    assert.ok(node);
    assert.equal(node.nodeType, host.type);
    if (host.type !== "text") continue;
    if (!Object.hasOwn(host.props, "text")) {
      assert.equal(node.nodeType, "text");
      assert.equal(node.text, "");
      assert.equal(node.appearance, undefined);
      assert.equal(node.style, undefined);
      assert.equal(node.border, undefined);
      continue;
    }
    assert.equal(node.nodeType, "text");
    const text = cell === thumb ? "●" : cell < thumb ? "━" : "─";
    const fg = cell === thumb ? "cyan" : cell < thumb ? "green" : "gray";
    assert.equal(host.props.text, text);
    assert.equal(node.text, text);
    assert.deepEqual(node.appearance, {
      fg,
      ...(input.focused && cell === thumb ? { bold: true } : {}),
      ...(input.disabled ? { dim: true } : {}),
    });
    cell++;
  }
  assert.equal(cell, 20, "Actual default track has twenty cells");
  assert.equal(frame.output, `${"━".repeat(thumb)}●${"─".repeat(19 - thumb)}`);
  assert.equal(
    frame.screenReaderOutput,
    `slider: (orientation: horizontal, valueMin: 0, valueMax: 100, valueNow: ${input.value}) ${input.label}`,
  );
  return frame;
}

/** Exercise actual formatter delivery, normalization, and focused/disabled keyboard ownership. */
export async function observeSlider(warnings: string[]) {
  const colored = renderTui({
    setup() {
      const instance = getCurrentInstance();
      assert.ok(instance);
      instance.appContext.config.warnHandler = (message) => warnings.push(`Slider: ${message}`);
      return () => h(Slider, { modelValue: 50 });
    },
  });
  let colors: FrescoFrameSnapshot;
  try {
    await nextTick();
    colors = assertSliderProjection(colored, {
      value: 50,
      focused: false,
      disabled: false,
      label: "Slider: 50",
    });
  } finally {
    colored.unmount();
  }
  const rows = [];
  for (const scenario of [
    { name: "unfocused", focused: undefined, expected: [] },
    { name: "disabled", focused: true, disabled: true, expected: [] },
    { name: "omitted-page-step", focused: true, expected: [30, 32, 12] },
    { name: "undefined-page-step", focused: true, explicitUndefined: true, expected: [30, 32, 12] },
    {
      name: "explicit-page-step",
      focused: true,
      pageStep: 5,
      custom: true,
      // Candidates 15 and 13 snap to 16 and 14 on the min=10, step=2 grid.
      expected: [16, 18, 14],
    },
    { name: "invalid-page-step", focused: true, pageStep: 0, expected: [30, 32, 12] },
    {
      name: "infinite-page-step",
      focused: true,
      pageStep: Number.POSITIVE_INFINITY,
      expected: [30, 32, 12],
    },
    { name: "normalized-step", focused: true, step: 0, expected: [20, 21, 11] },
  ] as const) {
    const value = ref(0);
    const changes: number[] = [];
    const updates: number[] = [];
    const calls: number[] = [];
    let vnode: VNode | undefined;
    const input: SliderProps = { min: 10, max: 100, step: "step" in scenario ? scenario.step : 2 };
    if (scenario.focused !== undefined) input.focused = scenario.focused;
    if ("disabled" in scenario) input.disabled = scenario.disabled;
    if ("pageStep" in scenario) input.pageStep = scenario.pageStep;
    if ("explicitUndefined" in scenario) {
      input.pageStep = undefined;
      input.formatValue = undefined;
    }
    if ("custom" in scenario)
      input.formatValue = (next) => {
        calls.push(next);
        return `${next} units`;
      };
    const label = "custom" in scenario ? "Progress" : "Slider";
    if ("custom" in scenario) input.label = label;
    const mounted = renderTui({
      setup() {
        const instance = getCurrentInstance();
        assert.ok(instance);
        instance.appContext.config.warnHandler = (message) => warnings.push(`Slider: ${message}`);
        return () => {
          vnode = h(Slider, {
            ...input,
            modelValue: value.value,
            "onUpdate:modelValue": (next: number) => {
              updates.push(next);
              value.value = next;
            },
            onChange: (next: number) => changes.push(next),
          });
          return vnode;
        };
      },
    });
    try {
      await nextTick();
      assert.ok(vnode?.component);
      const props = vnode.component.props;
      const rawModelValue = props.modelValue;
      assert.equal(rawModelValue, 0, "Raw controlled default differs from the normalized value");
      assert.equal(props.pageStep, "pageStep" in scenario ? scenario.pageStep : undefined);
      if ("custom" in scenario) assert.equal(props.formatValue, input.formatValue);
      const formatter =
        "custom" in scenario ? { supplied: true } : observeSliderFunctionDefault(props.formatValue);
      assert.deepEqual(firstChild(mounted).props["aria-state"], {
        orientation: "horizontal",
        valueMin: 10,
        valueMax: 100,
        valueNow: 10,
      });
      const initial = mounted.captureFrame();
      assert.equal(
        firstChild(mounted).props["aria-label"],
        "custom" in scenario ? "Progress: 10 units" : "Slider: 10",
      );
      const frames = [];
      for (const key of ["pageup", "right", "pagedown"])
        frames.push(await mounted.input.key({ key }));
      assert.deepEqual(changes, [...scenario.expected], `${scenario.name}: real change events`);
      assert.deepEqual(updates, [...scenario.expected], `${scenario.name}: controlled updates`);
      assert.equal(value.value, scenario.expected.at(-1) ?? 0);
      const normalized = scenario.expected.at(-1) ?? 10;
      assert.equal(
        firstChild(mounted).props["aria-label"],
        `${label}: ${normalized}${"custom" in scenario ? " units" : ""}`,
      );
      if ("custom" in scenario) assert.deepEqual([...new Set(calls)], [10, ...scenario.expected]);
      rows.push({
        scenario: scenario.name,
        rawModelValue,
        pageStep:
          props.pageStep === undefined ||
          (typeof props.pageStep === "number" && !Number.isFinite(props.pageStep))
            ? String(props.pageStep)
            : props.pageStep,
        formatter,
        calls,
        changes,
        updates,
        initial,
        frames,
      });
    } finally {
      mounted.unmount();
    }
  }
  return { colors, rows };
}
