#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/ci/workflows/10-musea-browser/scripts/verify-actual-native-inline-component-rendering-and-globals.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
vp exec tsx --test src/preview/render-props.test.ts src/preview/render-props-sync.test.ts gallery/components/previewExclusionFeedback.test.ts gallery/components/previewFrameController.test.ts
vp exec tsx --test src/plugin/inline-art-query.test.ts src/plugin/art-processing.test.ts src/inline-art-query.browser.test.ts
vp exec tsx --test src/runtime-props-native.browser.test.ts src/runtime-props-quoted-native.test.ts src/optional-prop-spacing-native.test.ts src/readonly-primitive-native.test.ts
vp exec tsx --test src/art-component.test.ts src/inline-art.browser.test.ts src/vrt-api.browser.test.ts src/vrt-report.browser.test.ts src/vrt/report-identity.test.ts src/usage-component.browser.test.ts src/compact-props.test.ts src/api-routes/handler-palette-compact.test.ts src/compact-props.browser.test.ts src/cli/serve.test.ts src/cli/service/input.test.ts src/cli/service/reports.test.ts src/hosted-vrt-service.browser.test.ts src/hosted-vrt-lifecycle.browser.test.ts src/literal-variant-keys.browser.test.ts src/literal-variant-keys.test.ts src/hosted-vrt-literal.browser.test.ts src/hosted-vrt-reconnect.browser.test.ts src/packed-gallery-base.browser.test.ts src/unsupported-props.browser.test.ts gallery/utils/supportedProps.test.ts
vp exec tsx --test src/inline-art-static.browser.test.ts
vp exec tsx --test src/variant-bindings-native.browser.test.ts src/variant-bindings-http.test.ts
vp exec tsx --test src/variant-navigation-owner.test.ts src/variant-navigation-probe.browser.test.ts src/variant-navigation-owner.browser.test.ts
vp exec tsx --test src/vrt/before-capture.browser.test.ts
