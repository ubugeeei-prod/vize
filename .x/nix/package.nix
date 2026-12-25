{
  craneLib,
  lib,
  libiconv,
  pkg-config,
  root ? ./.,
  stdenv,
}:
let
  renderScript = import ./render-script.nix;
  inherit (lib.importTOML (root + /Cargo.toml)) workspace;
  inherit (workspace.package) version license;

  # Installed binary -> the crate that produces it. The napi and wasm crates
  # (`vize_tui`, `vize_ffi`) are deliberately absent: one links against
  # the Node headers napi-build expects and the other only makes sense for the
  # wasm32 target, so neither builds as a host binary and neither is what
  # `nix run` should hand you.
  #
  # One mapping rather than two parallel lists, because the build selects
  # crates and `meta` describes binaries, and the pairing between them is what
  # would rot if they were kept apart.
  binaries = {
    "vize" = "vize";
  };

  # Where the package of each such crate lives.
  crateFolders = {
    "vize" = "cli/vize";
  };

  mainProgram = "vize";

  # The binary crate states its own description; it is not restated here.
  describe = crate: (lib.importTOML (root + "/${crateFolders.${crate}}/Cargo.toml")).package.description;

  # `filterCargoSources` keeps only what Cargo itself reads, but parts of this
  # workspace are embedded at compile time with `include_str!`: the carton
  # message catalogues, the canon TypeScript preamble,
  # the Patina WHATWG content model TSV, and the resident resource
  # preset. The CLI's config schema
  # lives outside the Rust packages entirely, beside
  # the npm package that also ships it. Filtered out, they fail the build
  # during macro expansion rather than at link time, which is why the error
  # names a file and not a symbol.
  #
  # `.snap` is deliberately not in the list. Insta snapshots are read only by
  # tests, which `doCheck = false` skips, and there are several thousand.
  crateAssetSuffixes = [
    ".d.ts"
    ".js"
    ".json"
    ".mjs"
    ".txt"
    ".tsv"
  ];

  # Folders that hold Rust packages, as in `.x/support/repository-layout.ts`.
  rustFolders = [
    "cli/shared"
    "cli/vize"
    "compiler"
    "content_mapper/server"
    "content_mapper/typechecker"
    "ffi/core"
    "formatter/entry/cli"
    "formatter/core"
    "gallery/core"
    "inspector/doctor"
    "inspector/core"
    "language_tools/server"
    "linter/entry/cli"
    "linter/builtin_rules"
    "linter/core"
    "linter/rule"
    "next"
    "semantic"
    "shared"
    "tui/core"
    "typechecker/client"
    "typechecker/entry/cli"
    "typechecker/config"
    "typechecker/generator"
    "typechecker/input"
    "typechecker/projector"
    "typechecker/resolver"
    "typechecker/session"
    "typechecker/core"
  ];

  externalAssets = [
    "/cli/vize/src/commands/inspector/official_compiler.ts"
    "/shared/carton/src/config/loader/module-runtime.mjs"
    "/shared/carton/src/config/loader/vite-runtime.mjs"
    "/cli/npm/vize/schemas/vize.config.schema.json"
    "/docs/next/plan/budgets.toml"
  ];

  src = lib.cleanSourceWith {
    name = "vize-source";
    src = lib.cleanSource root;
    filter =
      path: type:
      craneLib.filterCargoSources path type
      || (
        lib.any (folder: lib.hasPrefix "${toString root}/${folder}/" path) rustFolders
        && lib.any (suffix: lib.hasSuffix suffix path) crateAssetSuffixes
      )
      || lib.any (asset: lib.hasSuffix asset path) externalAssets;
  };

  commonArgs = {
    pname = "vize";
    inherit version src;
    strictDeps = true;

    # The workspace's tests are driven by the Vite+ task graph (`vp run test`),
    # which knows about the fixtures and the corpora this derivation does not
    # carry.
    doCheck = false;

    cargoExtraArgs = lib.concatMapStringsSep " " (crate: "-p ${crate}") (lib.attrValues binaries);

    nativeBuildInputs = [ pkg-config ];
    buildInputs = lib.optionals stdenv.hostPlatform.isDarwin [ libiconv ];
  };

  # Vize remains manifest-only, but both parser identities are real
  # dependencies of official OXC crates. Their APIs must survive local stubs.
  patchedParser = lib.cleanSource (root + /.x/upstream/forks/oxc_parser);
  patchedParserCompat = lib.cleanSource (root + /.x/upstream/forks/oxc_parser_compat);
  cargoArtifacts = craneLib.buildDepsOnly (
    commonArgs
    // {
      extraDummyScript = renderScript ./scripts/restore-parser-sources.sh {
        PARSER = "${patchedParser}";
        PARSER_COMPAT = "${patchedParserCompat}";
      };
    }
  );
in
craneLib.buildPackage (
  commonArgs
  // {
    inherit cargoArtifacts;

    passthru = {
      inherit binaries cargoArtifacts commonArgs;
    };

    meta = {
      description = describe binaries.${mainProgram};
      homepage = "https://vizejs.dev";
      inherit mainProgram;
      license = lib.getLicenseFromSpdxId license;
      platforms = import (root + /.x/nix/systems.nix);
    };
  }
)
