// `bun test` preload: a happy-dom document before Vue's DOM runtime loads.
import { Window } from "happy-dom";

const window = new Window({ url: "http://localhost/" });
const globals = globalThis as Record<string, unknown>;
for (const key of [
  "window",
  "document",
  "navigator",
  "Node",
  "Element",
  "HTMLElement",
  "SVGElement",
  "Text",
  "Comment",
  "Event",
  "MouseEvent",
  "MutationObserver",
  "getComputedStyle",
]) {
  globals[key] = key === "window" ? window : Reflect.get(window, key);
}
