import { expect, it } from "vitest";
import { render } from "vitest-browser-vue";

import { runMuseaPlay, runMuseaPreviewPlay } from "../../../../tools/support/lib/musea-browser.ts";
import RouterExample from "./create-router-example.vue";
import { routerHistory } from "./create-router.play.ts";

it("Musea: Router / Navigation and history", async () => {
  const screen = await render(RouterExample);
  await runMuseaPlay(routerHistory, screen.container);
});

it("runs navigation and history inside the actual Musea preview context", async () => {
  const screen = await render(RouterExample);
  const report = await runMuseaPreviewPlay(routerHistory, screen.container);
  expect(report.trace.filter((entry) => entry.status === "failed")).toEqual([]);
});
