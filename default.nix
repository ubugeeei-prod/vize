{
  craneLib,
  pkgs,
  root ? ./.,
}:
pkgs.callPackage ./.x/nix/package.nix {
  inherit craneLib root;
}
