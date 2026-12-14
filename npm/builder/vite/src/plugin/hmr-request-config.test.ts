import assert from "node:assert/strict";
import type { ResolvedConfig, ViteDevServer } from "vite";

import { isHmrEnabledForRequest } from "./state.ts";

const clientConfig = { server: { hmr: true } } as ResolvedConfig;
const disabledConfig = { server: { hmr: false } } as ResolvedConfig;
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
