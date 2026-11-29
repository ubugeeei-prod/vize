#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/config/pkl/scripts/.github/actions/setup-ubuntu-archive/scripts/configure-apt.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
set -euo pipefail
sudo tee /etc/apt/apt.conf.d/80-vize-retry-downloads >/dev/null <<'APT'
Acquire::Retries "5";
Acquire::http::Timeout "30";
Acquire::https::Timeout "30";
Acquire::Queue-Mode "access";
Acquire::http::Pipeline-Depth "0";
Acquire::https::Pipeline-Depth "0";
APT

sudo tee /usr/local/bin/vize-ci-apt-retry >/dev/null < "$GITHUB_ACTION_PATH/scripts/retry-apt.sh"
sudo chmod +x /usr/local/bin/vize-ci-apt-retry

mirror_list=/etc/apt/blacksmith-ubuntu-mirrors.txt
if [[ -f "$mirror_list" ]]; then
  # apt's mirror method retries each file on the next entry when one fails,
  # in ascending priority order, so an archive outage falls through to the
  # other official mirrors instead of leaving the indexes without packages.
  printf '%s\tpriority:%s\n' \
    'https://archive.ubuntu.com/ubuntu' 1 \
    'https://azure.archive.ubuntu.com/ubuntu' 2 \
    'https://mirrors.edge.kernel.org/ubuntu' 3 \
    | sudo tee "$mirror_list" >/dev/null
fi

apt_source_files=()
for candidate in /etc/apt/sources.list /etc/apt/sources.list.d/*.list /etc/apt/sources.list.d/*.sources; do
  [[ -f "$candidate" ]] && apt_source_files+=("$candidate")
done
if (( ${#apt_source_files[@]} > 0 )); then
  sudo sed -i \
    -f "$GITHUB_ACTION_PATH/scripts/secure-ubuntu-mirrors.sed" \
    "${apt_source_files[@]}"
fi
