#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/config/pkl/scripts/.github/actions/setup-rust-script/download-prebuilt.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
set -euo pipefail

# Contain the staging-file trap: this helper is sourced by the install action,
# whose existing trap still owns the complete runner temporary directory.
download_rust_script() (
  readonly download_defer_status=75
  download_archive="${1:?expected archive}"
  if [ "$#" -ne 1 ] || [ -d "$download_archive" ]; then
    echo "::error::expected one rust-script archive file path" >&2
    exit 1
  fi
  download_primary="https://github.com/fornwall/rust-script/releases/download/0.34.0/rust-script-x86_64-unknown-linux-gnu.tar.gz"
  download_api="https://api.github.com/repos/fornwall/rust-script/releases/assets/127872817"
  download_partial="$(mktemp "${download_archive}.partial.XXXXXX")"
  trap 'rm -f -- "$download_partial"' EXIT
  download_via_api() {
    : > "$download_partial"
    curl --fail --silent --show-error --location --proto '=https' --tlsv1.2 \
      --connect-timeout 10 --max-time 30 --speed-limit 1 --speed-time 5 \
      --retry 5 --retry-all-errors --retry-delay 1 \
      --header 'Accept: application/octet-stream' --header 'X-GitHub-Api-Version: 2022-11-28' \
      --output "$download_partial" "$download_api"
  }
  download_attempt=1
  while :; do
    : > "$download_partial"
    download_status=0
    download_result="$(
      curl --fail --silent --show-error --location --proto '=https' --tlsv1.2 \
        --connect-timeout 10 --max-time 30 --speed-limit 1 --speed-time 5 \
        --output "$download_partial" --write-out '%{http_code}' "$download_primary"
      download_curl_status=$?
      printf '|'
      exit "$download_curl_status"
    )" || download_status=$?
    # Keep the HTTP field byte-exact; command substitution removes trailing LF.
    download_http="${download_result%|}"
    if [ "$download_status" -eq 0 ]; then
      break
    fi
    printf 'rust-script primary download failed: attempt=%s curl=%s HTTP=%s URL=%s\n' \
      "$download_attempt" "$download_status" "$download_http" "$download_primary" >&2
    case "$download_status:$download_http" in
      7:000|18:200|28:000|28:200|52:000|55:000|55:200|56:000|56:200)
        if [ "$download_attempt" -eq 1 ]; then
          download_attempt=2
          sleep 1
          continue
        fi
        download_via_api || {
          download_api_status=$?
          printf 'rust-script API download failed: curl=%s URL=%s; deferring to source install\n' \
            "$download_api_status" "$download_api" >&2
          exit "$download_defer_status"
        }
        break
        ;;
      22:500|22:502|22:503|22:504|22:618)
        download_via_api || {
          download_api_status=$?
          printf 'rust-script API download failed: curl=%s URL=%s; deferring to source install\n' \
            "$download_api_status" "$download_api" >&2
          exit "$download_defer_status"
        }
        break
        ;;
      *)
        exit "$download_status"
        ;;
    esac
  done
  # No partial body becomes the caller's archive; extraction still authenticates
  # the complete downloaded bytes against the unchanged production digest.
  mv -f -- "$download_partial" "$download_archive"
)
download_rust_script "$@"
