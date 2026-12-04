# Typed navigation

Own route definitions, URL generation, request data, history, and rendering as local sources.
Vue is the only runtime dependency. The core reads no browser globals at import time.

```sh
vize lib pull router --with-examples
```

The default entry is `create-router`. Sources go to `src/router`; the optional example includes
its Art, Musea play, links, view, and memory history. `router/create-browser-history`,
`router/router-link`, and the other named entries can also be acquired independently.
These packages are experimental and unpublished; in this checkout, build the registry and pass
`--registry ./npm/lib/router --offline` before the command.

```ts
import { defineRoute } from "./router/define-route.ts";
import { createRouter } from "./router/create-router.ts";
import { createMemoryHistory } from "./router/create-memory-history.ts";

const router = createRouter(
  {
    home: defineRoute("/"),
    person: defineRoute("/people/:id", {
      load: async ({ params, signal }) => {
        const response = await fetch(`/api/people/${encodeURIComponent(params.id)}`, { signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return { id: params.id, name: await response.text() };
      },
    }),
  },
  { history: createMemoryHistory() },
);

await router.start();
await router.navigate({ name: "person", params: { id: "42" } });
const current = router.state.value.current;
if (current?.name === "person") console.log(current.data.name);
router.dispose();
```

Route names, parameters, and resolved loader data retain their types together. `:id` requires a
string; final `:tab?` is optional; final `*parts` requires an array of path segments. Named targets
reject undeclared parameters. Each segment is encoded separately, so an ID containing `/` stays
one parameter. `search` accepts primitive values and arrays; repeated search keys survive matching.
`hash` is decoded in route state. Static routes take precedence over dynamic paths, and duplicate
patterns are rejected. Optional parameters must be final to keep URL generation unambiguous.

For a browser, explicitly pass `createBrowserHistory(window)`. It owns a namespaced native history
index and subscribes to `popstate` while listeners exist. Existing object state on the current
entry is preserved; primitive state or a conflicting reserved key is rejected during construction.
Foreign history entries have an unknown traversal distance. Use `basePath: "/app"` when mounting
under a subdirectory; use `baseURL` to supply a server request's origin with memory history.
Navigation stays within the configured origin and mount path.

`start` loads the initial URL once. `navigate` returns its own `success`, `cancelled`, `superseded`,
or `error` result. Only the latest navigation commits, including when a loader ignores its signal.
Previous content stays visible while the replacement loads or fails. `reload` revalidates the
current URL, and `go` traverses history. Guards registered through `beforeEach` can cancel or return
a redirect; remove a guard through its returned cleanup. Redirects are bounded by `maxRedirects`.
Canceled or failed back navigation restores the previous URL when its traversal distance is known.

`RouterLink` keeps a native `<a>` with explicit `$attrs`, active/pending state, and editable nested
CSS. Modified clicks, downloads, alternate targets, and `preventDefault` retain their native meaning.
`RouterView` renders a route's `component` with its loaded `route` prop, or exposes a typed default
slot. Its `pending` slot covers initial loading and its `error` slot receives the failure and prior
route. Attributes are forwarded to the rendered component; a custom slot owns its own attributes.
The view is renderless and adds no layout or stylesheet. Applications choose focus movement,
announcements, and scroll restoration for their page transitions.

Create a new router and history for each server request or application. Dispose the router when
its owner ends; this also releases its history. Do not share a browser history between routers.
The core supports server execution, but route-data snapshot hydration, nested layouts, actions,
file discovery, and server rendering/build integrations are separate work and are not implemented here.

Run `pnpm --dir npm/lib/router check` for inference assertions and `pnpm --dir npm/lib/router test`
for Chromium Browser Mode, native link/history behavior, and the authored Musea plays.
