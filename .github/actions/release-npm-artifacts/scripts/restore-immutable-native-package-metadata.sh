#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/actions/release-npm-artifacts/scripts/restore-immutable-native-package-metadata.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
git fetch --no-tags --depth=1 origin "refs/tags/$RELEASE_TAG"
for file in pnpm-workspace.yaml ffi/node/package.json tui/native/package.json; do
  git show "FETCH_HEAD:$file" > "$file"
done
