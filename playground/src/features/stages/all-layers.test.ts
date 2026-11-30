import { describe, expect, it } from "vite-plus/test";
import { mount } from "@vue/test-utils";
import AllLayers from "./all-layers.vue";
import TraceLinks from "./trace-links.vue";
import { dumpLines } from "./dumpLines";
import type { LadderPage, Rung, StageLadder } from "./ladder";
import { createEmptyCodeOutputs } from "../atelier/codeOutputs";

// Two rows share one authored span: the pin must follow the row, not the span.
const text =
  '[l2-dump-v2.ops]\nui.model read=js("draft" @68:73) @59:74\n  attr element-kind="input" @59:74\n';
const page: LadderPage = {
  key: "l2/lower",
  kind: "disegno",
  stage: "l2",
  pass: "lower",
  text,
  label: "Lowered",
};
const rung: Rung = { id: "l2", ordinal: "L2", name: "Disegno", pages: [page], facts: [] };
const ladder: StageLadder = {
  rungs: [rung],
  timeline: [],
  template: "",
  unplaced: [],
  remarks: [],
  walks: [],
  l4Pages: [],
};

function mountLayers(props: Record<string, unknown> = {}) {
  return mount(AllLayers, {
    props: {
      pages: [{ rung, page, lines: dumpLines("disegno", text), marks: new Map() }],
      ladder,
      span: { start: 59, end: 74 },
      reveal: null,
      surfaceUnits: [],
      target: "ssr",
      outputs: createEmptyCodeOutputs(),
      theme: "light",
      stage: "l2",
      notation: "raw",
      ...props,
    },
    global: { stubs: { TraceLinks: true, OutputView: true, PaneResizer: true } },
  });
}

function pressed(wrapper: ReturnType<typeof mountLayers>) {
  return wrapper
    .findAll('[data-layer="l2"] .davinci-line.linkable')
    .map((row) => row.attributes("aria-pressed"));
}

describe("AllLayers", () => {
  it("presses exactly the pinned dump row", async () => {
    const wrapper = mountLayers();
    expect(pressed(wrapper)).toEqual(["false", "false"]);
    await wrapper.setProps({ pinnedRow: { rung: "l2", page: "l2/lower", index: 2 } });
    expect(pressed(wrapper)).toEqual(["false", "true"]);
    await wrapper.setProps({ pinnedRow: { rung: "l2", page: "l2/after", index: 2 } });
    expect(pressed(wrapper)).toEqual(["false", "false"]);
    await wrapper.setProps({ pinnedRow: { rung: "l3", page: "l2/lower", index: 1 } });
    expect(pressed(wrapper)).toEqual(["false", "false"]);
    wrapper.unmount();
  });

  it("clicking the pinned row asks to clear the pin", async () => {
    const wrapper = mountLayers({ pinnedRow: { rung: "l2", page: "l2/lower", index: 1 } });
    await wrapper.findAll('[data-layer="l2"] .davinci-line.linkable')[0].trigger("click");
    expect(wrapper.emitted("select")).toEqual([["l2", page, null]]);
    wrapper.unmount();
  });

  it("redraws the trace links when wrapping changes", async () => {
    const wrapper = mountLayers();
    const revision = () => wrapper.findComponent(TraceLinks).props("revision");
    expect(revision()).toBe("raw:false:l2/lower");
    await wrapper.setProps({ wrap: true });
    expect(revision()).toBe("raw:true:l2/lower");
    wrapper.unmount();
  });
});
