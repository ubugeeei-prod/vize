#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/config/pkl/scripts/.github/actions/linked-method-clock/scripts/start-clock.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
set -euo pipefail
task_started=$(date +%s%3N)
task_work=$((task_started + 80 * 60000))
task_archive=$((task_work + 10 * 60000))
task_root="$RUNNER_TEMP/linked-editing-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
mkdir "$task_root"
printf '{"startedMs":%s,"workDeadlineMs":%s,"archiveDeadlineMs":%s}\n' "$task_started" "$task_work" "$task_archive" > "$task_root/budget.json"
printf 'VIZE_LINKED_ROOT=%s\nVIZE_LINKED_WORK_DEADLINE_MS=%s\nVIZE_LINKED_ARCHIVE_DEADLINE_MS=%s\n' "$task_root" "$task_work" "$task_archive" >> "$GITHUB_ENV"
