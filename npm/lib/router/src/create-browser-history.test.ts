import { afterEach, expect, it, vi } from "vitest";

import { createBrowserHistory } from "./create-browser-history.ts";
import { createRouter } from "./create-router.ts";
import { defineRoute } from "./define-route.ts";

const owners: (() => void)[] = [];
afterEach(() => {
  for (const dispose of owners.splice(0).reverse()) dispose();
});

async function frame(): Promise<Window> {
  const element = document.createElement("iframe");
  const loaded = new Promise<void>((resolve) => {
    element.addEventListener("load", () => resolve(), { once: true });
  });
  element.src = `/__vize_router_test__?instance=${crypto.randomUUID()}`;
  document.body.append(element);
  owners.push(() => element.remove());
  await loaded;
  return element.contentWindow!;
}

it("preserves existing object state and emits signed native traversal distances", async () => {
  const host = await frame();
  host.history.replaceState({ scroll: 12 }, "", "/app/");
  const history = createBrowserHistory(host);
  owners.push(history.dispose);
  expect(host.history.state).toMatchObject({ scroll: 12, __vize_router: { index: 0 } });
  const changes = vi.fn();
  history.listen(changes);
  history.push("/app/one");
  history.push("/app/two");
  expect(changes).not.toHaveBeenCalled();
  history.go(-1);
  await vi.waitFor(() =>
    expect(changes).toHaveBeenCalledWith({ href: `${host.location.origin}/app/one`, delta: -1 }),
  );
  history.go(1);
  await vi.waitFor(() =>
    expect(changes).toHaveBeenLastCalledWith({ href: `${host.location.origin}/app/two`, delta: 1 }),
  );
  expect(() => history.push("https://foreign.test/")).toThrow("another origin");
  expect(() => history.go(2 ** 32)).toThrow("32-bit");
});

it("attaches the browser listener only while owned subscribers exist", async () => {
  const host = await frame();
  const add = vi.spyOn(host, "addEventListener");
  const remove = vi.spyOn(host, "removeEventListener");
  const history = createBrowserHistory(host);
  owners.push(history.dispose);
  expect(add).not.toHaveBeenCalled();
  const stopA = history.listen(() => undefined);
  const stopB = history.listen(() => undefined);
  expect(add).toHaveBeenCalledTimes(1);
  stopA();
  expect(remove).not.toHaveBeenCalled();
  stopB();
  expect(remove).toHaveBeenCalledTimes(1);
  const change = vi.fn();
  history.listen(change);
  history.dispose();
  history.dispose();
  host.dispatchEvent(new PopStateEvent("popstate"));
  expect(change).not.toHaveBeenCalled();
  expect(() => history.push("/after-dispose")).toThrow("disposed");
});

it("restores a canceled native back traversal and follows subsequent forward navigation", async () => {
  const host = await frame();
  host.history.replaceState(null, "", "/app/");
  const router = createRouter(
    {
      home: defineRoute("/"),
      user: defineRoute("/users/:id", { load: ({ params }) => params.id }),
    },
    { history: createBrowserHistory(host), basePath: "/app" },
  );
  owners.push(router.dispose);
  await router.start();
  await router.navigate({ name: "user", params: { id: "one" } });
  await router.navigate({ name: "user", params: { id: "two" } });
  const refused = vi.fn();
  const stop = router.beforeEach(({ to }) => {
    if (to.name === "user" && to.params.id === "one") {
      refused();
      return false;
    }
  });
  router.go(-1);
  await vi.waitFor(() => expect(refused).toHaveBeenCalledTimes(1));
  await vi.waitFor(() => expect(host.location.pathname).toBe("/app/users/two"));
  expect(router.state.value.current?.data).toBe("two");
  stop();
  router.go(-1);
  await vi.waitFor(() => expect(router.state.value.current?.data).toBe("one"));
  router.go(1);
  await vi.waitFor(() => expect(router.state.value.current?.data).toBe("two"));
});

it("reports an unknown traversal distance for foreign native history state", async () => {
  const host = await frame();
  const history = createBrowserHistory(host);
  owners.push(history.dispose);
  const change = vi.fn();
  history.listen(change);
  host.history.pushState("foreign", "", "/foreign");
  host.dispatchEvent(new PopStateEvent("popstate", { state: "foreign" }));
  expect(change).toHaveBeenCalledWith({ href: `${host.location.origin}/foreign`, delta: 0 });
});
