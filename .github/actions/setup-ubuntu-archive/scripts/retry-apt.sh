#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/config/pkl/scripts/.github/actions/setup-ubuntu-archive/scripts/retry-apt.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
set -o pipefail

max_attempts="${VIZE_CI_APT_RETRIES:-4}"
delay_seconds="${VIZE_CI_APT_RETRY_DELAY_SECONDS:-8}"
if [[ "$max_attempts" =~ ^[0-9]+$ ]]; then
  max_attempts=$((10#$max_attempts))
else
  max_attempts=1
fi
if (( max_attempts < 1 )); then
  max_attempts=1
fi

if [[ "$delay_seconds" =~ ^[0-9]+$ ]]; then
  delay_seconds=$((10#$delay_seconds))
else
  delay_seconds=8
fi

# `apt-get update` only warns when index downloads fail, so a failed install
# may be reading indexes that lack the Ubuntu archive. Each retry therefore
# refreshes the indexes first, unless the retried command is that refresh.
refresh_package_indexes() {
  case " $* " in
    *" apt-get update "*) return 0 ;;
  esac
  command -v apt-get >/dev/null 2>&1 || return 0
  sudo apt-get update ||
    echo "::warning title=Apt-backed setup retry::refreshing the package indexes failed" >&2
}

for attempt in $(seq 1 "$max_attempts"); do
  if "$@"; then
    exit 0
  else
    status=$?
  fi

  if [[ "$attempt" = "$max_attempts" ]]; then
    exit "$status"
  fi

  echo "::warning title=Apt-backed setup retry::attempt ${attempt}/${max_attempts} failed with exit ${status}; retrying" >&2
  sudo rm -rf /var/lib/apt/lists/partial /var/cache/apt/archives/partial || true
  sleep "$((delay_seconds * attempt))"
  refresh_package_indexes "$@"
done
