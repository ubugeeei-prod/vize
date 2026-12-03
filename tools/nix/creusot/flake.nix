# The pinned Creusot toolchain for the Davinci deductive proofs.
#
# It is a flake of its own so the product flake, its lock and the stable
# Rust 1.100 build never see Creusot's nightly compiler. See
# docs/davinci/decisions/2026-11-17-creusot.md.
#
#   cd tests/formal/creusot
#   nix develop ../../../tools/nix/creusot --command cargo creusot prove --replay
#
# `free` is Creusot's solver bundle with the open-source Alt-Ergo 2.4.3
# (alongside Z3, CVC5 and CVC4); the default bundle's Alt-Ergo 2.6 carries a
# non-commercial licence.
{
  description = "Pinned Creusot toolchain for Davinci proofs";

  inputs.creusot.url = "github:creusot-rs/creusot/v0.14.0";

  outputs =
    { creusot, ... }:
    let
      systems = [
        "aarch64-darwin"
        "aarch64-linux"
        "x86_64-linux"
      ];
      # The ordinary GitLab archive endpoint returned a 555-byte non-source
      # response on hosted runners. The API archive pins the same Why3 commit;
      # all 5,382 relative paths, contents, modes, timestamps and links agree.
      why3Revision = "05bf4ddf55cb3042f34c3bc0ed3aff56a226978a";
      why3Archive = final: prev: {
        creusot = prev.creusot // {
          why3 = assert prev.creusot.why3.version == why3Revision;
            prev.creusot.why3.overrideAttrs (_: {
              src = final.fetchurl {
                name = "why3-${why3Revision}.tar.gz";
                url = "https://gitlab.inria.fr/api/v4/projects/why3%2Fwhy3/repository/archive.tar.gz?sha=${why3Revision}";
                hash = "sha256-aSdnTqqB7mpHf1GukhxaTbbyhDbgXcuAEevj1BjZQOU=";
              };
            });
        };
      };
      pinnedFreeToolchain = system:
        let
          pkgs = import creusot.inputs.nixpkgs {
            inherit system;
            overlays = [ creusot.overlays.default why3Archive ];
          };
          # Keep the upstream free package's wrapper, compiler and GCC paths.
          rustShellToolchain = pkgs.creusot.mkRustToolchain [ ];
        in
        (pkgs.creusot.mkCreusotWrapped { isFree = true; }).override (old: {
          paths = old.paths ++ [ pkgs.gcc rustShellToolchain ];
        });
      forAll =
        f:
        builtins.listToAttrs (
          map (system: {
            name = system;
            value = f system;
          }) systems
        );
    in
    {
      packages = forAll (system: {
        default = pinnedFreeToolchain system;
      });

      devShells = forAll (
        system:
        let
          pkgs = creusot.inputs.nixpkgs.legacyPackages.${system};
        in
        {
          default = pkgs.mkShell {
            packages = [ (pinnedFreeToolchain system) ];
          };
        }
      );
    };
}
