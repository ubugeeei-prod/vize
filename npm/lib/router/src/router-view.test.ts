import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-vue";
import { defineComponent, h, type PropType } from "vue";

import { createMemoryHistory } from "./create-memory-history.ts";
import { createRouter } from "./create-router.ts";
import { defineRoute } from "./define-route.ts";
import RouterView from "./router-view.vue";
import ViewExample from "./router-view-example.vue";
import { loadedView } from "./router-view.play.ts";
import { runMuseaPlay, runMuseaPreviewPlay } from "../../../../tools/support/lib/musea-browser.ts";

const owners: (() => void)[] = [];
afterEach(() => {
  for (const dispose of owners.splice(0)) dispose();
});

it("renders the route component and explicitly forwards view attributes", async () => {
  const component = defineComponent({
    inheritAttrs: false,
    props: { route: { type: Object as PropType<{ readonly data: string }>, required: true } },
    setup(props, { attrs }) {
      return () => h("output", { ...attrs, "aria-label": "Profile" }, String(props.route.data));
    },
  });
  const router = createRouter(
    { user: defineRoute("/users/:id", { component, load: ({ params }) => params.id }) },
    { history: createMemoryHistory("/users/42") },
  );
  owners.push(router.dispose);
  await router.start();
  await render(() =>
    h(RouterView<typeof router.routes>, { router, id: "profile", class: "custom" }),
  );
  const output = page.getByRole("status", { name: "Profile" });
  await expect.element(output).toHaveTextContent("42");
  await expect.element(output).toHaveAttribute("id", "profile");
  await expect.element(output).toHaveClass("custom");
});

it("offers initial loading and error slots while retaining the last successful route", async () => {
  let finish!: (value: string) => void;
  const pending = new Promise<string>((resolve) => {
    finish = resolve;
  });
  const router = createRouter(
    {
      home: defineRoute("/", { load: () => pending }),
      error: defineRoute("/error", {
        load: () => {
          throw new Error("unavailable");
        },
      }),
    },
    { history: createMemoryHistory() },
  );
  owners.push(router.dispose);
  await render(() =>
    h(
      RouterView<typeof router.routes>,
      { router },
      {
        pending: () => h("p", { role: "status" }, "Loading page"),
        default: ({ route }: { route: { readonly data: unknown } }) =>
          h("p", { role: "status" }, String(route.data)),
        error: ({
          error,
          route,
        }: {
          error: unknown;
          route: { readonly data: unknown } | undefined;
        }) => h("p", { role: "alert" }, `${String(error)}; previous: ${String(route?.data)}`),
      },
    ),
  );
  const navigation = router.start();
  await expect.element(page.getByRole("status")).toHaveTextContent("Loading page");
  finish("Ready");
  await navigation;
  await expect.element(page.getByRole("status")).toHaveTextContent("Ready");
  await router.navigate({ name: "error" });
  await expect.element(page.getByRole("alert")).toHaveTextContent("unavailable; previous: Ready");
});

it("Musea: Route view / Loaded page", async () => {
  const screen = await render(ViewExample);
  await runMuseaPlay(loadedView, screen.container);
});

it("executes the route view play inside the Musea preview context", async () => {
  const screen = await render(ViewExample);
  await runMuseaPreviewPlay(loadedView, screen.container);
});
