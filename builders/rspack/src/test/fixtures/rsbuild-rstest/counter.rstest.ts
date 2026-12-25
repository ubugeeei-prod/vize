import { expect, test } from "@rstest/core";
import { createApp, nextTick } from "vue";
import Counter from "./Counter.vue";

test("mounts a Vize-compiled SFC", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  createApp(Counter, { label: "Clicks" }).mount(host);

  const button = host.querySelector("button");
  expect(button?.textContent?.trim()).toBe("Clicks: 0");
  expect(button?.getAttributeNames().some((name) => name.startsWith("data-v-"))).toBe(true);
  expect(button?.className).toMatch(/^counter \S+/);

  button?.click();
  await nextTick();
  expect(button?.textContent?.trim()).toBe("Clicks: 1");
});
