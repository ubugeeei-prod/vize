import assert from "node:assert/strict";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { reactive, shallowRef, watchSyncEffect } from "vue";
import { generatePreviewModule } from "./index.ts";
import type { ArtFileInfo } from "../types/art.ts";

const art: ArtFileInfo = {
  path: "/repo/Probe.art.vue",
  metadata: { title: "Probe", tags: [], status: "ready" },
  variants: [{ name: "default", template: "<Probe />", isDefault: true, skipVrt: false }],
  hasScriptSetup: false,
  hasScript: false,
  styleCount: 0,
};

for (const vueVersion of [2, 3] as const) {
  void test(`Vue ${vueVersion} feedback matches final props/attrs under synchronous ref rendering`, () => {
    const origin = "http://musea.test";
    const handlers = new Map<string, (event: unknown) => void>();
    const stops: Array<() => void> = [];
    const sequence: Array<{
      kind: string;
      request: number;
      value: unknown;
      targetOrigin?: string;
    }> = [];
    let activeRequest = 0;
    const clone = (value: unknown): unknown =>
      value === undefined ? null : JSON.parse(JSON.stringify(value));
    const h = (_target: unknown, value?: unknown) => {
      sequence.push({ kind: "render", request: activeRequest, value: clone(value) });
      return value;
    };
    const observe = (render: () => unknown) => {
      // The generated setter's ref writes trigger this effect immediately.
      // Mount also renders immediately; no manual render follows a message.
      const stop = watchSyncEffect(() => {
        render();
      });
      stops.push(stop);
      return stop;
    };
    const createApp = (root: { setup?: () => () => unknown }) => {
      let stop: (() => void) | undefined;
      return {
        mount() {
          stop = observe(root.setup?.() ?? (() => h(root)));
        },
        unmount() {
          stop?.();
        },
      };
    };
    class Vue {
      options: { render: (create: typeof h) => unknown };
      stop: (() => void) | undefined;
      constructor(options: { render: (create: typeof h) => unknown }) {
        this.options = options;
      }
      $mount() {
        this.stop = observe(() => this.options.render(h));
      }
      $destroy() {
        this.stop?.();
      }
    }
    const component = { props: ["label"] };
    const element = () => ({
      addEventListener() {},
      appendChild() {},
      innerHTML: "",
      className: "",
    });
    try {
      runInNewContext(
        generatePreviewModule(art, "Default", "default", [], null, vueVersion).replace(
          /^import .*$/gm,
          "",
        ),
        {
          window: {
            location: { origin },
            parent: {
              postMessage: (data: { type?: string }, targetOrigin: string) => {
                if (data.type === "musea:props-excluded") {
                  sequence.push({
                    kind: "feedback",
                    request: activeRequest,
                    value: clone(data),
                    targetOrigin,
                  });
                }
              },
            },
            addEventListener: (type: string, handler: (event: unknown) => void) =>
              handlers.set(type, handler),
          },
          document: { getElementById: element, createElement: element },
          console: { log() {}, error: (...args: unknown[]) => assert.fail(JSON.stringify(args)) },
          artModule: { Default: component, __component__: component },
          createApp,
          Vue,
          reactive,
          shallowRef,
          h,
        },
      );
      for (const requestId of [7, 8]) {
        activeRequest = requestId;
        handlers.get("message")!({
          origin,
          data: {
            type: "musea:set-props",
            payload: {
              requestId,
              props: { label: `label${requestId}`, [`scope${requestId}.name`]: `raw${requestId}` },
              attrs: { "data-stage": `attrs${requestId}`, onClick: `raw${requestId}` },
            },
          },
        });
      }
      const renders = sequence.filter((row) => row.kind === "render");
      const expected = (label: number, attrs: number) =>
        vueVersion === 2
          ? {
              props: { label: `label${label}` },
              attrs: { "data-stage": `attrs${attrs}` },
              scopedSlots: {},
            }
          : { "data-stage": `attrs${attrs}`, label: `label${label}` };
      // Preserve the old app's two synchronous intermediate renders and final remount.
      assert.deepEqual(
        renders.map((row) => row.value),
        [null, expected(7, 7), expected(8, 7), expected(8, 8), expected(8, 8)],
      );
      const feedback = sequence.filter((row) => row.kind === "feedback");
      assert.deepEqual(
        feedback.map((row) => row.value),
        [7, 8].map((requestId) => ({
          type: "musea:props-excluded",
          payload: {
            requestId,
            names:
              vueVersion === 2
                ? [`scope${requestId}.name`, "onClick"]
                : ["onClick", `scope${requestId}.name`],
          },
        })),
      );
      for (const row of feedback) {
        assert.equal(row.targetOrigin, origin);
        const following = sequence[sequence.indexOf(row) + 1];
        assert.ok(following);
        assert.equal(following.kind, "render");
        assert.deepEqual(following.value, expected(row.request, row.request));
      }
    } finally {
      for (const stop of stops) stop();
    }
  });
}
