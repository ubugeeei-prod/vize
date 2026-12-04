import { expectTypeOf } from "vitest";

import { defineRoute, type RouteData, type RouteParams } from "./define-route.ts";
import { createRouter } from "./create-router.ts";
import { createMemoryHistory } from "./create-memory-history.ts";
import RouterLink from "./router-link.vue";

const routes = {
  home: defineRoute("/"),
  user: defineRoute("/users/:id", { load: async ({ params }) => ({ id: params.id, value: 1 }) }),
  tab: defineRoute("/tabs/:tab?"),
  files: defineRoute("/files/*parts", { load: ({ params }) => params.parts.length }),
};
const router = createRouter(routes, { history: createMemoryHistory() });
type LinkProps = Parameters<typeof RouterLink<typeof routes>>[0];
const link: LinkProps = { router, to: { name: "user", params: { id: "42" } } };
void link;
// @ts-expect-error Link props cannot widen the router's inferred route names.
const unknownLink: LinkProps = { router, to: { name: "missing" } };
void unknownLink;
// @ts-expect-error Link props require parameters belonging to the selected route.
const missingLinkParams: LinkProps = { router, to: { name: "user" } };
void missingLinkParams;
router.resolve({ name: "home" });
router.resolve({ name: "tab" });
router.resolve({ name: "user", params: { id: "42" } });
router.resolve({ name: "files", params: { parts: ["one", "two"] } });
expectTypeOf<RouteParams<"/users/:id/:tab?">>().toEqualTypeOf<{
  readonly id: string;
  readonly tab?: string;
}>();
expectTypeOf<RouteData<typeof routes.user>>().toEqualTypeOf<{ id: string; value: number }>();
expectTypeOf<RouteData<typeof routes.home>>().toEqualTypeOf<undefined>();
const current = router.state.value.current;
if (current?.name === "user") {
  expectTypeOf(current.params.id).toEqualTypeOf<string>();
  expectTypeOf(current.data.value).toEqualTypeOf<number>();
}
// @ts-expect-error Unknown names cannot be resolved.
router.resolve({ name: "unknown" });
// @ts-expect-error Required path parameters cannot be omitted.
router.resolve({ name: "user" });
// @ts-expect-error Static routes cannot accept undeclared path parameters.
router.resolve({ name: "home", params: { surprise: "no" } });
// @ts-expect-error Path parameters retain their selected name.
router.resolve({ name: "user", params: { other: "42" } });
// @ts-expect-error Rest parameters keep their segment boundaries.
router.resolve({ name: "files", params: { parts: "one/two" } });
