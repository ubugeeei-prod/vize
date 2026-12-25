# DO NOT EDIT. Generated from .x/config/pkl/scripts/.x/nix/scripts/install-mold.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
runHook preInstall
install -Dm755 bin/mold $out/bin/mold
# Clang selects the Mach-O linker by this name.
ln -s mold $out/bin/ld64.mold
runHook postInstall
