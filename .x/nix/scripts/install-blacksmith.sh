# DO NOT EDIT. Generated from .x/config/pkl/scripts/.x/nix/scripts/install-blacksmith.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
runHook preInstall
install -Dm755 $src $out/bin/blacksmith
runHook postInstall
