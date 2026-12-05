# Frozen Musea inline authority proof

This ref is diagnostic only and must never merge into a product branch. No parser,
gallery, allocation budget, benchmark measurement window or production workflow is
changed here. Final product F is `48cc69df23c6ee656a2c34e751dda85e6635774d`,
tree `04b1126c9ee6f58c22a5d9099e482cedc9453b34`, separately reviewed and pinned.

1. Three exact checkouts: historical qualified `5b9e2ecf17fcc6697e99ee75897e2404a9870fbd`,
   F for an observer, and F for the actual guarded Art producer. Each has an absent,
   run-specific target; no target/cache graph is cloned or shared. Registry downloads
   may be shared. Rust 1.100.0, Wild 0.9.0, x86_64 Linux and the workspace bench
   profile are used. Historical manifests/lockfiles remain original and are recorded,
   not overwritten to match F. Source/lock/profile/toolchain/observer/binary custody
   and actual resolved compiler artifacts are retained.
2. Inject identical untracked `vize_musea` examples into the first two checkouts.
   Both parse the exact 1,943-byte authority input (SHA-256
   `c9644c01be5e2425d2d1cef53caaa5531f303ff00451c6539676f6b3cf82af1d`) with default
   empty filename. Fail on a parse error. Save direct entire
   `serde_json::to_vec(&descriptor.into_owned())` bytes, complete Debug output,
   raw source and borrowed-source-offset/arena witnesses. Require exact equality
   of every byte, including complete metadata, templates, flags, script/style data
   and all source locations. Also require qualified owned JSON == F owned JSON ==
   F's 4,731-byte companion (SHA-256
   `111aea2517423cc459fa2fbb1f4f0c41db6034a9ba1dd948ae78fb4cf63b34af`).
   The companion is independently proposed from frozen bytes/public schema; it is
   not described as actual qualified output before this gate succeeds. Preserve
   all three raw files and direct diffs before failing. No normalization and no
   timing are performed.
3. Read the authenticated metadata and exact ZIP for run 47500157741 / job
   145612140410 / artifact 15924378804. Require provider digest and independently
   hash the ZIP as `e623146959edcf5badd3391fc5489fea8d66507c30d23b7f5f97f15155f17f8b`.
   Verify all 219 manifest files, including hidden `.cargo` copies; reject missing,
   extra, duplicate, unsafe or binary payload entries. Preserve original actual
   status (red solely for changed live inline input), source/provider/profile/input/
   harness and executed-binary custody. Reuse exactly the 7 original raw reports,
   without changing report bytes or treating their wall times as new measurements.
4. F's exact tree and reviewed diff from be349 are pinned. The 2 production buffer
   files, all 7 source inputs/windows, parser sources, harness, comparator, budgets,
   lockfile/config/profile are byte-identical to be349. The explicitly reviewed new
   frozen fixture/Art guard/locator regression are recorded as F changes. Guarded
   Art benchmarks run on the untouched third F checkout and its third fresh target.
   F's complete JSON guard runs after all 3 original bench cases, so it cannot
   prewarm their allocation windows. All 6 F diff paths and 101 unchanged protected
   source files are pinned explicitly in the driver.
5. Run the original `cargo bench -p vize_musea --bench davinci_art -- --quick`
   producer, then the unchanged Rust comparator with all 10 exact IDs over the 7
   authenticated prior reports and 3 fresh Art reports. Budget 10 remains unchanged.
   Require actual executed Art binary custody and complete reports. Preserve any
   producer/comparator red status and raw logs. Finalize and upload even on failure,
   including hidden files. No binaries are uploaded.

This campaign supplies composite qualification evidence: 7 explicitly reused
reports plus 3 new actual producers and a full historical/current result proof.
It does not claim all 10 producers reran, and makes no speed or wall-time claim.
Root's later full-main qualification remains responsible for rerunning all 10
producers. No push or dispatch occurs until parent review and explicit GO.
