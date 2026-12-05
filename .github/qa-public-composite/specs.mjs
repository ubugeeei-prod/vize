export const profileIds = ['three', 'core', 'props', 'nuxt3', 'nuxt4'];
export const drivers = { three: '../qa-public-auth-three/run.mjs', core: '../qa-public-core/run.mjs', props: './run-profile.mjs', nuxt3: './run-profile.mjs', nuxt4: './run-profile.mjs' };
export const artifactPrefixes = { three: 'public-three-profile', core: 'public-core', props: 'public-props', nuxt3: 'public-nuxt3', nuxt4: 'public-nuxt4' };
export function dependencySpec(id, version) {
  const product = { vize: version, '@vizejs/native': version, '@vizejs/native-linux-x64-gnu': version };
  if (id === 'props') return { ...product, vue: '3.5.35', '@vue/server-renderer': '3.5.35', typescript: '6.0.3', '@pkl-community/pkl': '0.30.2' };
  const nuxt = { ...product, '@vizejs/nuxt': version, '@vizejs/vite-plugin': version };
  if (id === 'nuxt3') return { ...nuxt, nuxt: '3.19.3', vue: '3.5.43', '@playwright/test': '1.65.0', playwright: '1.65.0' };
  if (id === 'nuxt4') return { ...nuxt, '@nuxtjs/i18n': '10.8.0', nuxt: '4.7.1', vue: '3.5.47', 'vue-router': '4.6.5', typescript: '6.0.3' };
  throw new Error('Not a composite application profile: ' + id);
}
export const requiredAncestors = {
  props: { propsMode: '463bb1ce6fa9ba3354a14314bfbb88d2404db05c' },
  nuxt3: { pageMetadata: '11dcbf5459333a16ed1ea7e113f9755e49d9416c', foreignNamespaces: 'fe72dba2c4ad7dfe4c08cd315fdf0900b009a3f7' },
  nuxt4: { composer: 'fbc0ffa35a026f74e979cfd2efb4cca48f55f542', exported: '89c1975129f703d467a44389d6aea48dd6751c84', typedFalse: '545b1715e31b37e06380ff915b2d51af7ec2bcde' },
};
export const scope = {
  three: 'Unchanged DC222 three profiles: Node wrapper/default702 call69 original2, standalone/default702 completion10, standalone/Go77dd protocol7 original2. Frozen25 unchanged; four selected benign archive controls only.',
  core: 'Eight exact cohorts/74 observations; direct standard public TypeScript7.1.0-beta/a183 SDK, separate from stock702 and custom Go77dd.',
  props: '44 original source rows across four native APIs, same-setup runtime, exact602 module, CLI JSON/stats, installed Pkl0.30.2 schema/evaluation and explicit serialized config routes. No private cache-hit claim.',
  nuxt3: 'Original strict metadata meta-one to meta-two client/SSR without restart, hydrated counters and foreign host-owned metadata, genuine complete cut SDK. No helper-only bridge or baseline catch-success.',
  nuxt4: 'Original four SSR page markers and real Nuxt/schema TypeScript false-option controls; both source families must be ancestors.',
};
