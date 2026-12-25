# DO NOT EDIT. Generated from .x/config/pkl/scripts/.x/nix/scripts/check-embedded-assets.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
cmp \
  @SOURCE@/cli/vize/src/commands/inspector/official_compiler.ts \
  @ORIGINAL_OFFICIAL_COMPILER@
cmp \
  @SOURCE@/typechecker/typechecker/src/virtual_ts/helpers/pattern_matching.d.ts \
  @ORIGINAL_PATTERN_MATCHING_D@
cmp \
  @SOURCE@/linter/linter/src/html_content_model/whatwg.tsv \
  @ORIGINAL_WHATWG@
cmp \
  @SOURCE@/shared/carton/src/config/loader/module-runtime.mjs \
  @ORIGINAL_MODULE_RUNTIME@
cmp \
  @SOURCE@/shared/carton/src/config/loader/vite-runtime-validation.js \
  @ORIGINAL_VITE_RUNTIME_VALIDATION@
test ! -e @SOURCE@/playground/package.json
test ! -e @SOURCE@/typechecker/typechecker/tests/snapshots/patterned_typechecking__patterned_root_virtual_ts.snap
touch "$out"
