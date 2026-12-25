# `@vizejs/router`

Typed routes for Vue applications, on the server and in the browser.

> [!CAUTION]
> **Please do not use this in an application yet.** The route table, the data that
> the server hands over and the generated metadata change without notice, in any release.
> The Vize v1 stability promise does not cover it.

For an application today, please use [Vue Router](https://router.vuejs.org/).

`@vizejs/router` provides the first typed route-table kernel for Vize applications. It is
intentionally SSR-safe: matching and serialization do not touch browser globals, timers, or reactive
scope state.

```ts
import { createRouterMatcher, defineRoutes } from "@vizejs/router";

const routes = defineRoutes([
  { name: "home", path: "/", component: "./routes/home.vue" },
  { name: "user", path: "/users/:id/:tab?", component: "./routes/user.vue" },
] as const);

const router = createRouterMatcher(routes);
const match = router.match("/users/42/settings?from=ssr");

router.resolve("user", { id: "42" });
```

A string location is an in-app reference. `match`, `navigate`, and the activation URL given to
`hydrateRouteState` report no match when it resolves to another origin (`//host/path`, an absolute
URL) or cannot be parsed or decoded; pass a `URL` object for an absolute URL such as a request URL.
History adapters receive the normalised path, query, and hash, never the caller's raw string.
`resolve` rejects a param that is empty or a `.`/`..` segment, so a built path names its own route.

Route components are declared as `.vue` specifiers. JavaScript render-function component sources are
not part of this package surface.

SSR integrations can pass `serializeRouteMatch(match, data)` through their own safe serialization
channel, then call `hydrateRouteState(routes, state, currentUrl)` during client activation. Hydration
rematches the pathname against the current table and checks route identity, decoded params, query,
and hash. Malformed or stale handoffs return `undefined`; match and load the current URL afresh in
that case. The optional third argument checks the activation URL without reading browser globals.
Omitting it reconciles the serialized pathname and params only; it cannot detect navigation since
the server render. Query key order is ignored, while repeated-value order is preserved.

## Navigation lifecycle

`createRouter(routes, adapters)` adds cancellable guards, loaders, redirects, stale-result custody,
history commits, and explicit focus/scroll/announcement effects without reading browser globals.
Integrations provide the browser or native adapters they support; missing adapters are deliberate
no-ops rather than implicit global access.

With `@vizejs/router` installed, save this as `navigation.mts` and run `node navigation.mts`
with Node 24. The guard blocks a signed-out visit. Once signed in, navigation succeeds and
the announcement hook receives the route title.

```ts
import { createRouter, defineRoutes } from "@vizejs/router";

const routes = defineRoutes([
  {
    name: "user",
    path: "/users/:id",
    component: "./routes/user.vue",
    meta: { requiresAuth: true, title: "User profile" },
  },
] as const);
let signedIn = false;

const router = createRouter(routes, {
  announce: (title) => console.log(title),
});
router.beforeEach(({ to }) => (to.meta.requiresAuth && !signedIn ? false : undefined));

const profile = { name: "user", params: { id: "42" } } as const;
console.log((await router.navigate(profile)).status); // cancelled

signedIn = true;
console.log((await router.navigate(profile)).status); // announces User profile, then prints success
```

In a browser integration, supply a `history` adapter to update the URL and an `announce` adapter
that writes to a live region. The component path names a route; this example does not load or
render it.

Starting a second navigation aborts the first one. A late loader result is reported as `stale` and
cannot replace current state. Explicit cancellation reports `cancelled`; loader/guard failures
report `error` and retain the route's optional `.vue` error boundary. History traversal passes saved
scroll/focus values through `navigate(..., { history: "pop", scroll, focus })`.

## File routes and evidence

`createFileRoutes` maps `index.vue`, `[id].vue`, `[[tab]].vue`, and `[...slug].vue` into explicit
route records. Each source can override its generated name/path while retaining the same manifest,
SSR, and navigation contracts. `vp run --filter './compose/router' bench` records cold table
construction, warm matching, warm navigation, and a 1,000-route table in one machine-readable row.
