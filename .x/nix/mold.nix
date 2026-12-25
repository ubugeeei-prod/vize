{
  perSystem =
    { lib, pkgs, ... }:
    let
      # Mold links development builds on Apple Silicon. Its macOS support is
      # beta, so tools/support/launchers/mold-clang.sh keeps release builds on Apple's
      # linker. Pinned to an exact release; the hash is GitHub's asset digest.
      version = "3.1.0";
      mold = pkgs.stdenvNoCC.mkDerivation {
        pname = "mold";
        inherit version;
        src = pkgs.fetchurl {
          url = "https://github.com/rui314/mold/releases/download/v${version}/mold-${version}-arm64-macos.tar.gz";
          hash = "sha256-MmAhh/f0chFrUoyZb/DytuyGwPY/L8CusWblAGrEujA=";
        };
        installPhase = builtins.readFile ./scripts/install-mold.sh;
        meta = {
          description = "Modern linker";
          homepage = "https://github.com/rui314/mold";
          license = lib.licenses.mit;
          mainProgram = "mold";
          platforms = [ "aarch64-darwin" ];
        };
      };
    in
    {
      packages = lib.optionalAttrs (pkgs.stdenv.hostPlatform.system == "aarch64-darwin") {
        inherit mold;
      };
    };
}
