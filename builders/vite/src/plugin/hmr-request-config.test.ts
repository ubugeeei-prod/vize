import assert from "node:assert/strict";
import type { ResolvedConfig, ViteDevServer } from "vite";

import { isDevServerForRequest, isHmrEnabledForRequest } from "./state.ts";

const clientConfig = { command: "serve", server: { hmr: true } } as ResolvedConfig;
const disabledConfig = { command: "serve", server: { hmr: false } } as ResolvedConfig;
const sharedState = { server: { config: disabledConfig } as ViteDevServer };
const client = { getTopLevelConfig: () => clientConfig };
const disabledClient = { getTopLevelConfig: () => disabledConfig };

assert.equal(
  isHmrEnabledForRequest(sharedState, false, client),
  true,
  "Nuxt client requests retain HMR after the shared plugin sees an SSR server",
);
assert.equal(
  isHmrEnabledForRequest(sharedState, true, client),
  false,
  "SSR requests do not emit the client HMR bridge",
);
assert.equal(
  isHmrEnabledForRequest({ server: null }, false, client),
  false,
  "Build requests do not emit the dev server bridge",
);
assert.equal(
  isHmrEnabledForRequest(
    { server: { config: clientConfig } as ViteDevServer },
    false,
    disabledClient,
  ),
  false,
  "An explicitly disabled requesting server overrides another server with HMR enabled",
);
assert.equal(
  isHmrEnabledForRequest(sharedState, false, disabledClient),
  false,
  "Vitest's disabled-HMR request retains its guard",
);
assert.equal(isHmrEnabledForRequest(sharedState, false), false);
assert.equal(
  isHmrEnabledForRequest({ server: { config: clientConfig } as ViteDevServer }, false, {}),
  true,
  "Legacy plugin contexts use the configured server",
);

assert.equal(isDevServerForRequest(sharedState, disabledClient), true);
assert.equal(isDevServerForRequest({ server: null }, disabledClient), false);
assert.equal(
  isDevServerForRequest(sharedState, { getTopLevelConfig: () => ({ command: "build" }) }),
  false,
  "The requesting build takes precedence over a shared dev server",
);
