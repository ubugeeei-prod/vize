# Frozen script-binding latency investigation

This unmerged driver is only for investigation. It does not replace the ordinary
PR collector or change any historical budget. The earlier RSS driver and its
observations remain at 69be7581246ac0477bbe0c753fde919f4eddd6d5.

The source pair is frozen before execution: baseline
ea036b317a5cc82caec22bfc930e3ededd15fd8a, candidate
917c650cb2830d7acc9e54af5667931949091d34. The ordinary build workflow creates
both normal ci-opt binaries in separate initially absent targets, without
allocation instrumentation. Neither product source is the driver branch.

The normal current-head campaign 47406283537 has a +4.147% one-thread formatter
median, with four of five pairs slower, and +4.587% lint-max. Earlier production
equivalent source 365 had two campaigns with negative formatter medians. All
these observations remain valid adverse or favorable evidence; none is removed.

This study freezes all seven ordinary compile/lint/format/check lanes, twelve
four-arm blocks per lane, one warmup per arm, and the same four balanced orders
used in the RSS investigation. Every arm occupies every position three times.
Candidate uses its own binary; base and both control arms use the exact same
baseline binary. There are 336 measured invocations and 28 retained warmups.
Each has its own initially empty supported cache roots; HOME and unlisted
caches are preserved. All pairs are retained with no filtering or adaptive
stopping. The descriptive paired estimator and its identical-binary control
are reported separately, with no new pass threshold.

Before each check lane, full normalized diagnostic packets, all four negative
and repair controls, and full-corpus diagnostic coverage must qualify. The full
packet must agree between sources and reproduce after the lane. Every measured
quiet exit must agree with that packet. All arms must have identical exit
sequences. Binary, backend and original corpus hashes must remain unchanged.
Compile/lint/format have exit and input controls, not a complete semantic oracle.

Wall times include process startup, on one runner cohort. This study does not
measure memory, allocation, combined RSS/PSS, or the shipping profile. A green
collector is evidence availability, not product or performance acceptance.
