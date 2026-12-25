# DO NOT EDIT. Generated from tools/config/pkl/scripts/tools/nix/scripts/install-mold.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
runHook preInstall
install -Dm755 bin/mold $out/bin/mold
# Clang selects the Mach-O linker by this name.
ln -s mold $out/bin/ld64.mold
runHook postInstall
