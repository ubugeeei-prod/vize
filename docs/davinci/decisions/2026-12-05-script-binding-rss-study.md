# Frozen script-binding RSS investigation

This measurement-driver branch is not a product change or a replacement for
the normal PR collector. Do not merge it as the default collector. Its manual
workflow selects the explicit `--rss-study-pairs 12` mode; the ordinary entry
point and tests keep their existing behavior without that flag.

Base source is fixed to `9c51bffef517f75d4cc92010781a633377960fc6` and
candidate source to `36568c2c0926c42d5979333040f50b6b561d6387`. The ordinary
workflow builds both binaries in distinct initially empty targets using its
unchanged normal, non-instrumented `ci-opt` recipe. Neither source input is
this driver branch.

The second normal campaign, Actions 47386359695, retains a one-sample
single-server check RSS increase of 6.4605%. The first current-source campaign
recorded a decrease. Neither result is removed or treated as memory acceptance.
The formatter's original adverse source, 9aa892d, also remains rejected.

This predeclared study measures check and check-max only. Each lane has twelve
four-arm blocks: base, candidate, control A and control B. Both control arms
execute the exact same base binary. Four fixed orders repeat three times so
each arm occupies each position equally, and base/candidate and control order
are balanced. All 96 RSS invocations retain their original stdout, stderr,
GNU-time output and invocation receipt, with distinct initially empty supported
cache roots. HOME and unlisted caches retain their usual values.

Full normalized packets and invalid/repair witnesses qualify before the cohort;
both complete packets must also reproduce afterwards. The quiet measured exits
must match the qualified packet's error state. Binary, backend and corpus hashes
must remain unchanged. The output retains every pair and reports descriptive
medians; it sets no new threshold and makes no latency or allocation claim.
GNU time's process/waited-child maximum is not combined process-tree RSS or PSS.
