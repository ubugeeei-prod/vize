# DO NOT EDIT. Generated from tools/config/pkl/scripts/tools/nix/scripts/activate-darwin.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
export VIZE_DARWIN_LIBICONV_LIB="@LIBICONV@/lib"
export LIBRARY_PATH="$VIZE_DARWIN_LIBICONV_LIB${LIBRARY_PATH:+:$LIBRARY_PATH}"
export RUSTFLAGS="-L native=$VIZE_DARWIN_LIBICONV_LIB${RUSTFLAGS:+ $RUSTFLAGS}"
# Enter the shell with VIZE_MOLD= to link with Apple's linker.
export VIZE_MOLD="${VIZE_MOLD-@MOLD@}"
# Replace or drop a launcher inherited from another worktree; keep any other linker.
case "${CARGO_TARGET_AARCH64_APPLE_DARWIN_LINKER:-}" in
  '' | */tools/support/launchers/mold-clang.sh)
    if [ -n "$VIZE_MOLD" ]; then
      export CARGO_TARGET_AARCH64_APPLE_DARWIN_LINKER="$VIZE_WORKSPACE_ROOT/tools/support/launchers/mold-clang.sh"
    else
      unset CARGO_TARGET_AARCH64_APPLE_DARWIN_LINKER
    fi ;;
esac
