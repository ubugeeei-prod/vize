# @vizejs/native-runtime

Experimental npm-only runtime for canonical Vue SFC applications on an iOS 16+
UIKit host. It implements text, buttons, accessibility names, and vertical stacks
with bounded gap and padding. It does not establish native engine maturity or
complete the universal or managed application roadmaps.

This package is distinct from `@vizejs/native`, the compiler's Node.js binding.
The JavaScript runtime requires Vue 3.5.42+. Building and development also require
the matching `@vizejs/native`, `@vizejs/vite-plugin`, and `vite-plus` 0.2.9 or later
packages. The UIKit host requires Xcode, an iOS SDK, and a compatible simulator or
an application owner's device provisioning. Android, signing, distribution,
managed project creation, images, CSS, and physical-device development networking
are not implemented by this package.

The release inventory includes this candidate for npm publication. Availability
starts with the release that actually publishes it; source qualification is not
a registry publication receipt. JSR is outside this slice's admitted release
scope. Its existing JavaScript facade has not been qualified for this package's
Swift and app resource payload; this is not a claim about JSR's general runtime
capabilities.

An application's canonical SFC imports the public primitives:

```vue
<script setup lang="ts">
import { ref } from "vue";
import { NativeButton, NativeText, NativeView } from "@vizejs/native-runtime";
const count = ref(0);
</script>

<template>
  <NativeView :gap="16" :padding="24">
    <NativeText :text="`Count: ${count}`" />
    <NativeButton label="Increment" @press="count++" />
  </NativeView>
</template>

<style scoped>
/* Native layout uses typed props; CSS rules are refused. */
</style>
```

The app entry calls `mountNativeApplication(App, { marquette,
requiredCapabilities })`. Declare each requirement in an application marquette
and select only the capabilities the application needs. The exported
`nativeRuntimeCapabilities` lists this host's implemented contracts. Unsupported
or unknown requirements produce a native diagnostic before any view mounts.
One application may mount per host document.

From an installed application project, build its own resources with the public
Node.js API:

```ts
import { buildNativeApplication } from "@vizejs/native-runtime/build";
const result = await buildNativeApplication({
  root: process.cwd(),
  entry: "src/main.ts",
  output: "ios/Resources",
});
console.log(result);
```

Add `node_modules/@vizejs/native-runtime/ios` as a local Swift package dependency
of the application's Xcode project and link its `VizeNativeRuntime` product.
Add the generated `ios/Resources/index.html` and `application.js` to the app's
resource build phase. The application owns its UIKit lifecycle and resource
bundle; its scene delegate can use:

```swift
import VizeNativeRuntime

window.rootViewController = NativeHostViewController(
  resourceBundle: .main,
  bootstrap: ["screen": "home"],
  developmentURL: nil)
```

Bootstrap values remain strings and cross a JSON boundary. The hidden WebKit
execution engine installs validated snapshots as accessible UIKit views. The
host validates message identity, main-frame navigation, rooted trees, node and
depth limits, text and spacing bounds, and current button-event sequences.
Offline resources must be sibling files in the selected bundle.

For explicit Debug simulator development, `startNativeDevelopment` from
`@vizejs/native-runtime/dev` accepts the same project/entry/output options plus
`port` (default `0`, selecting an available port). Keep its returned `close()`
owned by the caller. Pass its returned `origin` string to the Swift initializer's
`developmentURL`; only canonical `http://127.0.0.1:<port>/` origins are accepted.
Production Node runtimes and Release Swift hosts refuse development. Template
edits use the existing compiler's state-preserving rerender path; script edits
retain its remount behavior. Reconnection and document reload are unqualified.

The checked-in installed consumer under `tools/fixtures/native-runtime-consumer`
contains the complete application lifecycle, Xcode project, typed SFC examples,
and real UIKit interaction tests. Qualification packs the normal build outputs,
installs them outside the checkout, and checks this consumer without source
aliases or compiler-image overrides. macOS packet tests cover transport contracts
only; actual Debug and Release simulator runs qualify the UIKit host.
