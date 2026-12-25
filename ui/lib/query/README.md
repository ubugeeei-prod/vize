# Query

Own a typed cache per application or server request. Share in-flight requests between views,
control freshness, invalidate active queries, and release work when its last view leaves.
The loader is an injected function and can use any HTTP or service client.

This source package is experimental and unpublished:

```sh
node tools/commands/lib/build.ts npm/lib/query
vize lib --registry /path/to/vize/npm/lib/query pull query/use-query --with-examples
```

```ts
import { defineQuery } from "./composables/query/define-query.ts";
import { createQueryClient } from "./composables/query/create-query-client.ts";
import { useQuery } from "./composables/query/use-query.ts";

const client = createQueryClient();
const article = defineQuery({
  key: ["article", "42"],
  staleTime: 30_000,
  load: async ({ signal }) => {
    const response = await fetch("/api/articles/42", { signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.text();
  },
});
const { data, error, isFetching, refetch } = useQuery(client, article);
```

Include every loader input in the key. Equal keys must return the same data type. Plain object
keys are sorted structurally; functions, undefined, non-finite numbers, cycles, symbols, sparse
arrays, and class instances are rejected. Pass a getter to `useQuery` for reactive keys, and
`{ enabled }` to defer loading. Equivalent keys do not restart a consumed request.

Freshness defaults to zero; `Infinity` stays fresh until invalidated. Inactive data is retained
for five minutes by default. `gcTime: Infinity` disables collection. An explicit force refresh
aborts the previous request; late results cannot overwrite the replacement. Loaders receive an
AbortSignal and should use it to release their transport. A failed refresh preserves prior data.
`state.status` describes the result; `isFetching` independently describes background work.

`client.invalidate(predicate)` marks matching entries stale and refreshes those with active
observers. `client.cancel` cancels matching requests. Releasing the final observer cancels its
active request. `client.dispose` clears timers and aborts all work and is safe to call repeatedly.
Outside an observing scope, explicitly retain and release entries if needed.

Use `setData` for a direct update. `optimistic` returns a rollback function which refuses to
overwrite a subsequent cache write or invalidation. Invalidating an entry counts as a new write,
so a rollback cannot make invalidated data fresh again. `useMutation` runs explicit writes without automatic retries;
concurrent calls return individual results and only the latest invocation updates visible state.

For SSR, create a fresh client per request. `dehydrate` returns successful, non-invalidated entries only;
`hydrate` accepts newer entries and preserves active fetches and newer local writes. Treat snapshots
as application data: choose serializable loader outputs, validate data crossing a trust boundary,
and use a serializer safe for embedding in HTML. Never reuse a user's snapshot for another user.
Dispose the server client after rendering; dispose the browser client when its app unmounts.

The optional example includes its Art and Musea `play`. Run `pnpm --dir npm/lib/query check`
and `pnpm --dir npm/lib/query test` for inference and Chromium Browser Mode.
Infinite pagination, automatic reconnect policies, and persisted-cache adapters are not implemented yet.
