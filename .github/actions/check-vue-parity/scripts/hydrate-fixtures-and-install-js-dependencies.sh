#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/config/pkl/scripts/.github/actions/check-vue-parity/scripts/hydrate-fixtures-and-install-js-dependencies.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
node tools/support/compat/fixtures/fixture-fetch.ts fetch --jobs 4 --fixtures create-vue,element-plus,misskey,mobile-web-best-practice,nuxt-ui,pinia,reka-ui,vue-router,vue-element-admin,vue2-elm,vue-vben-admin,vitepress
vp install --frozen-lockfile --prefer-offline
