import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-vue";
import { h } from "vue";

import { createMemoryHistory } from "./create-memory-history.ts";
import { createRouter } from "./create-router.ts";
import { defineRoute } from "./define-route.ts";
import RouterLink from "./router-link.vue";
import RouterExample from "./router-link-example.vue";
import { navigation } from "./router-link.play.ts";
import { runMuseaPlay, runMuseaPreviewPlay } from "../../../../tools/support/lib/musea-browser.ts";

const owners: (() => void)[] = [];
afterEach(() => {
  for (const dispose of owners.splice(0)) dispose();
});

function setup() {
  const history = createMemoryHistory();
  const router = createRouter(
    { home: defineRoute("/"), user: defineRoute("/users/:id") },
    { history },
  );
  owners.push(router.dispose);
  return { router, history };
}

it("forwards native attributes and navigates on Enter with active state", async () => {
  const { router } = setup();
  await router.start();
  const navigate = vi.fn();
  await render(() =>
    h(
      RouterLink<typeof router.routes>,
      {
        router,
        to: { name: "user", params: { id: "42" } },
        id: "account",
        class: "custom",
        onNavigate: navigate,
      },
      () => "Profile",
    ),
  );
  const link = page.getByRole("link", { name: "Profile" });
  await expect.element(link).toHaveAttribute("href", "/users/42");
  await expect.element(link).toHaveAttribute("id", "account");
  await expect.element(link).toHaveClass("custom");
  await userEvent.tab();
  await expect.element(link).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(link).toHaveAttribute("aria-current", "page");
  await expect.element(link).toHaveAttribute("data-active", "");
  expect(navigate).toHaveBeenCalledOnce();
  expect(router.state.value.current?.params).toEqual({ id: "42" });
});

it("leaves prevented, modified, download, and alternate-target clicks to the caller and browser", async () => {
  const { router } = setup();
  await router.start();
  const click = vi.fn();
  const screen = await render(() =>
    h("div", [
      h(
        RouterLink<typeof router.routes>,
        { router, to: { name: "user", params: { id: "42" } }, target: "_blank" },
        () => "Profile",
      ),
    ]),
  );
  screen.container.addEventListener("click", (event) => {
    click(event.defaultPrevented);
    event.preventDefault();
  });
  const element = screen.container.querySelector("a")!;
  element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  expect(click).toHaveBeenLastCalledWith(false);
  element.removeAttribute("target");
  element.setAttribute("download", "profile");
  element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  expect(click).toHaveBeenLastCalledWith(false);
  element.removeAttribute("download");
  for (const modifier of ["ctrlKey", "metaKey", "shiftKey", "altKey"]) {
    element.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, [modifier]: true }),
    );
    expect(click).toHaveBeenLastCalledWith(false);
  }
  element.addEventListener("click", (event) => event.preventDefault(), { capture: true });
  element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  await Promise.resolve();
  expect(click).toHaveBeenCalledTimes(7);
  expect(router.state.value.current?.name).toBe("home");
});

it("honors a declared click listener's preventDefault", async () => {
  const { router } = setup();
  await router.start();
  const onClick = vi.fn((event: MouseEvent) => event.preventDefault());
  await render(() =>
    h(
      RouterLink<typeof router.routes>,
      { router, to: { name: "user", params: { id: "42" } }, onClick },
      () => "Profile",
    ),
  );
  await page.getByRole("link", { name: "Profile" }).click();
  expect(onClick).toHaveBeenCalledOnce();
  expect(router.state.value.current?.name).toBe("home");
});

it("recognizes equivalent URL escapes and keeps a mounted root link exact", async () => {
  const router = createRouter(
    { home: defineRoute("/"), user: defineRoute("/users/:id") },
    { history: createMemoryHistory("/app/"), basePath: "/app" },
  );
  owners.push(router.dispose);
  await router.start();
  await render(() =>
    h("nav", [
      h(RouterLink<typeof router.routes>, { router, to: { name: "home" } }, () => "Home"),
      h(
        RouterLink<typeof router.routes>,
        { router, to: { name: "user", params: { id: "a/b" } } },
        () => "Profile",
      ),
    ]),
  );
  await router.navigate("/app/users/a%2fb/");
  await expect
    .element(page.getByRole("link", { name: "Profile" }))
    .toHaveAttribute("aria-current", "page");
  await expect.element(page.getByRole("link", { name: "Home" })).not.toHaveAttribute("data-active");
});

it("Musea: Router / Typed navigation", async () => {
  const screen = await render(RouterExample);
  await runMuseaPlay(navigation, screen.container);
});

it("executes the same navigation play inside the Musea preview context", async () => {
  const screen = await render(RouterExample);
  await runMuseaPreviewPlay(navigation, screen.container);
});
