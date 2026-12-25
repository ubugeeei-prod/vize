#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/10-musea-browser/scripts/install-chromium-and-its-system-dependencies.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
# Browser dependency resolution needs package indices, not desktop metadata.
sudo tee /etc/apt/apt.conf.d/81-vize-musea-package-indexes >/dev/null <<'APT'
Acquire::Languages "none";
Acquire::IndexTargets::deb::DEP-11::DefaultEnabled "false";
Acquire::IndexTargets::deb::CNF::DefaultEnabled "false";
APT
vize-ci-apt-retry vp exec --filter './gallery/adapters/vite-plugin' -- playwright install --with-deps chromium
