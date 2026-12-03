# Current-main four-file source composition

The source-only candidate is33e2e9a06563117e7fa87d02cb034e7d44e333ac,
tree9388eb74cca6b7b4123be279aedf9fdeaffc1651, direct parent
84748875ab04d3cf114faa33335ebf8f6f8e4150 (current GitHub/main verified when
composed). Local branch: perf/lsp-uncached-main-20261203. No build, push or
performance dispatch has occurred.

The reviewed609→a1 change contains exactly four paths. Both production preimages
are byte-identical between609 and847, and both new test paths are absent from
each. After those checks, only that full-index patch was applied to an isolated
Git index rooted at847. No commits or unrelated source were cherry-picked.
Every resulting path is byte-identical to a1, including the one-byte Clippy
correction and all six authored controls. Both existing explicit-mode control
files, the wrapper, parser/collector policy, reachability/route owners and all
surrounding source remain main-owned.

The complete847→33e patch is byte-identical to the original609→a1 patch:
SHA2567e7b70910c883616e1f721ef01f591be0985ae2187de8d384556d2197c2d7136.
The inverse patch SHA is
e892ca27fd889130149bf88dfd957f8aee943e584f301f9e653f86c51cdf6aef.
Applying its inverse restores the ENTIRE847 tree
add7217ffd1c8beb386602e032ce8339d9984269, not just the four files. An independent
reviewer reproduced that whole-tree inverse in memory without index/worktree
writes, verified all preimages/result blobs/hashes and found no source overlap
or new ownership/order/mode/FS/parser/budget/data-layout concern. The relevant
CompactString0.10/OxcSpan0.142 pins remain unchanged.

All five locks are byte-identical between847 and33e. They deliberately remain
actual main locks. Four differ from safe609: root, graph, Zed and Creusot still
pin pin-project-lite0.2.17 where609 has0.2.19; Zed additionally has older anyhow,
form_urlencoded and url. No old safe lock was silently copied. Central dependency
admission must be resolved before any build; no branch lock patch, waiver or
unsafe-parent measurement is proposed. If the legitimate common parent changes,
both source composition and performance registration require an explicit new
freeze before measurement.

Native rustfmt --check on all four source files and git diff --check pass.
Old a1 run46998876066 establishes its own focused correctness scope only; it
does not qualify this different847 composition or its current lock context.
All six authored tests and the two existing explicit-mode controls must execute
again against the actual new comparison sources before performance admission.

Historical609/bdcf/a1, held cache38c, original failure46995792689, corrected
success46998876066 and all nine old cache performance holds remain immutable.
No current performance/optimized-binary/native/default/real-project qualification
is claimed.
