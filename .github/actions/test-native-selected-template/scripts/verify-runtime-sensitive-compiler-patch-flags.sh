#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/actions/test-native-selected-template/scripts/verify-runtime-sensitive-compiler-patch-flags.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
# The shared target is a build cache, not exact-head evidence. Make the
# compiler and this capture newer than cached fingerprints before Cargo
# decides whether to relink the integration test.
touch compiler/legacy/atelier_core/src/codegen/element/block.rs \
  compiler/legacy/atelier_core/src/codegen/children.rs \
  compiler/legacy/atelier_core/src/codegen/emit.rs \
  compiler/legacy/atelier_core/src/codegen/slots/detect.rs \
  compiler/legacy/atelier_core/src/codegen/slots/generate.rs \
  compiler/template/vdom/tests/runtime_patch_flags.rs \
  next/emitter/src/targets/dom/artifact/fragment.rs \
  next/emitter/src/targets/dom/artifact/vnode.rs \
  next/emitter/src/targets/dom/artifact/component.rs \
  next/emitter/src/targets/dom/artifact/component/children_arg.rs \
  next/emitter/src/targets/dom/artifact/slots.rs
cargo test -p vize_compiler_vdom --profile ci --test integration runtime_patch_flags::
NODE_ENV=development vp node --test tests/tooling/runtime-patch-flags.test.ts
