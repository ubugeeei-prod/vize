# DO NOT EDIT. Generated from .x/config/pkl/scripts/.x/nix/scripts/restore-parser-sources.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
rm -rf "$out/.x/upstream/forks/oxc_parser" "$out/.x/upstream/forks/oxc_parser_compat"
cp -R @PARSER@ "$out/.x/upstream/forks/oxc_parser"
cp -R @PARSER_COMPAT@ "$out/.x/upstream/forks/oxc_parser_compat"
chmod -R +w "$out/.x/upstream/forks/oxc_parser" "$out/.x/upstream/forks/oxc_parser_compat"
