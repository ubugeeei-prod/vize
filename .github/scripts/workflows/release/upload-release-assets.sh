#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/config/pkl/scripts/.github/scripts/workflows/release/upload-release-assets.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
set -euo pipefail
shopt -s nullglob globstar
assets=(
  cli-artifacts/*.tar.gz cli-artifacts/*.zip
  editor-extension-artifacts/editors/vscode/dist/*.vsix
  editor-extension-artifacts/platform/*.vsix
  editor-extension-artifacts/platform/*.receipt.json
  editor-extension-artifacts/*.tar.gz
  vize-"$RELEASE_TAG"-*.sbom.json
  cli-artifacts/*.sha256 cli-artifacts/*.sig cli-artifacts/*.pem cli-artifacts/*.cosign.bundle
  editor-extension-artifacts/**/*.sha256 editor-extension-artifacts/**/*.sig
  editor-extension-artifacts/**/*.pem editor-extension-artifacts/**/*.cosign.bundle
  vize-"$RELEASE_TAG"-*.sig vize-"$RELEASE_TAG"-*.pem vize-"$RELEASE_TAG"-*.cosign.bundle
)
(( ${#assets[@]} > 0 ))
declare -A names=()
for asset in "${assets[@]}"; do
  [[ -f "$asset" && -s "$asset" ]]
  name="${asset##*/}"
  if [[ -n "${names[$name]+present}" ]]; then
    echo "Duplicate release asset basename: $name" >&2
    exit 1
  fi
  names[$name]=1
done
node "$VIZE_CI_FILES/publication.ts" prepare
# One file per invocation prevents gh from concurrently uploading the inventory.
# Pace overwrites too: a resume can delete and upload each detached signature.
for asset in "${assets[@]}"; do
  gh release upload "$RELEASE_TAG" "$asset" --clobber --repo "$GITHUB_REPOSITORY"
  sleep 1
done
