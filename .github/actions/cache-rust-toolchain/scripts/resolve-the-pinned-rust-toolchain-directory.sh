#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/actions/cache-rust-toolchain/scripts/resolve-the-pinned-rust-toolchain-directory.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
# rustup keeps the channel rust-toolchain.toml pins, with each component and
# target installed for it, in one directory per host.
channel=""
pinned='^channel = "([0-9][0-9.]*)"$'
while IFS= read -r line; do
  if [[ "$line" =~ $pinned ]]; then channel="${BASH_REMATCH[1]}"; fi
done < rust-toolchain.toml
if [[ -z "$channel" ]]; then
  echo "rust-toolchain.toml pins no release channel; the Rust toolchain cache is skipped."
  exit 0
fi
# Only a trusted default-branch run of the pushed commit may write the entry.
save=false
if [[ "$SAVE_REQUESTED" == true && -n "$DEFAULT_BRANCH" && "$REF" == "refs/heads/$DEFAULT_BRANCH" \
  && "$(git rev-parse HEAD)" == "$GITHUB_SHA" ]]; then
  case "$EVENT_NAME" in
    push | schedule | workflow_dispatch) save=true ;;
  esac
fi
{
  printf 'channel=%s\n' "$channel"
  printf 'path=%s\n' "${RUSTUP_HOME:-$HOME/.rustup}/toolchains/$channel-x86_64-unknown-linux-gnu"
  printf 'save=%s\n' "$save"
} >> "$GITHUB_OUTPUT"
echo "Rust toolchain $channel; save=$save"
