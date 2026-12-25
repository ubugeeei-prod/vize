# Fetch

Make HTTP calls with the Web Fetch protocol and connect an abortable operation to Vue.
There is no shared authentication state, provider SDK, or import-time browser access.

This source package is experimental and unpublished:

```sh
node tools/commands/lib/build.ts npm/lib/fetch
vize lib --registry /path/to/vize/npm/lib/fetch pull fetch/create-fetch
vize lib --registry /path/to/vize/npm/lib/fetch pull fetch/use-fetch --with-examples
```

```ts
import { createFetch } from "./composables/fetch/create-fetch.ts";
import { useFetch } from "./composables/fetch/use-fetch.ts";

const request = createFetch({ baseURL: "https://example.com/api/" });
const article = useFetch((signal, id: string) =>
  request(`articles/${encodeURIComponent(id)}`, { signal, timeout: 5000 }, (response) =>
    response.text(),
  ),
);
await article.execute("42");
```

A response decoder determines the result type. JSON is untrusted input: decode it with a
schema or another parser at the boundary. Without a decoder, the client returns `Response`.
Its deadline then covers response headers; pass a decoder to include body consumption.
An injected transport or decoder must honor the request's signal to stop its own work promptly.
The client checks cancellation again before committing a decoded result.

Headers merge in order: defaults, input `Request`, per-call headers. When `baseURL` is set,
default headers apply only to that origin. Explicit per-call and `Request` headers remain explicit
on any destination. Native body, method,
credentials, redirect, cache, and signal options retain their meaning. Defaults have no cookie
jar or implicit credentials. Create clients per request when supplying user-specific headers.

Retries are opt-in and apply only to GET, HEAD, and OPTIONS. They cover network `TypeError`
and HTTP 408, 429, 500, 502, 503, 504. A consumed failed body is canceled before another attempt.
Writes, ordinary HTTP failures, and decoder failures are never retried. `HTTPError.response`
preserves a terminal failed response for service-specific error decoding. Abort and timeout
retain their reasons and remain distinct from HTTP failures.

Cancellation remains connected while reading a returned `Response` or `HTTPError.response` body.
Deadlines also bound decoders and injected transports that ignore cancellation; those operations
must still observe their signal to release their own resources. This module uses Web Fetch and
`AbortSignal.any`, `AbortSignal.timeout`, and `AbortSignal.throwIfAborted`; supply platform polyfills
explicitly when targeting a runtime without these APIs. Importing it performs no environment detection or IO.

`useFetch` starts IO only when `execute` is called. A newer call aborts its predecessor and
older results cannot replace current state. Scope disposal aborts the active operation;
outside Vue setup, call `cancel` explicitly. Explicit executions return their own promise,
so callers handle rejections normally. A canceled request retains previous successful data.

The optional example includes its Art and Musea `play`. Type checks and Chromium Browser Mode
run with `pnpm --dir npm/lib/fetch check` and `pnpm --dir npm/lib/fetch test`.
