#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/03-vscode-startup/scripts/build-both-extension-commits.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -euo pipefail
for side in base head; do
  sha=$BASE; [[ $side == head ]] && sha=$HEAD
  git fetch --no-tags --depth=1 "https://github.com/$GITHUB_REPOSITORY.git" "$sha"
  source="$RUNNER_TEMP/src-$side"
  extension=language_tools/editors/vscode
  # Commits from before the role folders keep the editors at the top.
  if [[ -n "$(git ls-tree "$sha" editors/vscode)" ]]; then extension=editors/vscode; fi
  mkdir -p "$source"
  git archive "$sha" "$extension" | tar -x -C "$source"
  # Both commits share this checkout's locked dependencies.
  ln -s "$PWD/node_modules" "$source/node_modules"
  ln -s "$PWD/language_tools/editors/vscode/node_modules" "$source/$extension/node_modules"
  (cd "$source/$extension" && vp pack)
  out="ext-builds/$side"
  mkdir -p "$out"
  (cd "$source/$extension" && cp -R package.json dist icons syntaxes language-configuration.json "$GITHUB_WORKSPACE/$out/")
  node "$VIZE_CI_FILES/build-both-extension-commits.cjs" "$out/package.json" "$SERVER_VERSION"
  sha256sum "$out/dist/extension.cjs"
done
