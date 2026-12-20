# App E2E lint warnings

Refs #14902. `vize lint --quiet` now suppresses warnings in JSON as well as in
text. The seven App E2E snapshot tests invoke JSON lint without `--quiet` so
that warning diagnostics remain part of the contract.

The predecessor is `c0520ce06d75c1bf6adbb05ffa0bb8fb0256d852`. The new output
was captured with the Linux CLI from release run `50506912794` (Vize 0.920.0,
tag commit `1e93057675e2698b1d648846274d7e1ef761175d`), using Node 24.14.0 and
the unchanged fixture pins. The `snapshotCommit` field records the producer's
release commit, not a commit from this change.

The archive retains the full before and after snapshots, including the same
ordered 2,780 file packets. It records 5,169 warnings and preserves every
previous error location. Seven new `script/no-dupe-keys` error locations in
Misskey, Nuxt UI and Reka UI are retained rather than filtered. The previous
review archives are unchanged.
