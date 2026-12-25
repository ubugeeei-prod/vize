export const validationRunner = "blacksmith-16vcpu-ubuntu-2404";
// Jobs sized down from the 32-vCPU class on their Blacksmith CPU and memory
// history: each used well under half its cores with low peak memory.
const lightRunner = "blacksmith-8vcpu-ubuntu-2404";
export const rightsizedJobs: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "03-code-runs.yml": { native: lightRunner },
  "03-typecheck-vs-vue-tsc.yml": { contracts: lightRunner },
  "03-vscode-startup.yml": { smoke: lightRunner },
  "03-xray-runtime-calibration.yml": { calibration: lightRunner },
  "05-vscode-vsix.yml": { validate: lightRunner },
  "05-vscode-workspace-server.yml": { linux: lightRunner },
  "07-ir-pass-composition.yml": { "lint-ranking": lightRunner },
  "07-proofs.yml": {
    "css-string-bodies": lightRunner,
    "l3-reference": lightRunner,
    "position-index": lightRunner,
    "source-coordinates": lightRunner,
    "utf8-well-formedness": lightRunner,
  },
  "07-style-module-products.yml": { "authored-coordinates": lightRunner },
  "07-upstream-style-products.yml": { products: lightRunner },
  "08-nuxt-styles.yml": { "nuxt-style-build": lightRunner },
  "08-rspack.yml": { browser: validationRunner },
  "08-vite-plus.yml": {
    consumers: lightRunner,
    "lint-consumers": lightRunner,
    "task-cache": lightRunner,
  },
  "08-vitest.yml": { consumers: lightRunner },
  "09-eslint-plugin.yml": { "supported-consumer": lightRunner },
  "10-musea-browser.yml": { "musea-browser": lightRunner },
  "deploy-docs.yml": { deploy: lightRunner },
  "rust-pr-target-seed.yml": {
    "js-native-target-seed": lightRunner,
    "seed-rust-toolchain": lightRunner,
    "seed-vp-bootstrap": lightRunner,
    "wasm-check-target-seed": lightRunner,
  },
};
