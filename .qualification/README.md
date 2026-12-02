# Component key cache qualification

This validation-only ref freezes the campaign before dispatch. It does not change product source or replace the original observation. Normal base/head binaries are built from the two exact source SHAs in `cache-campaign.json`, with independent fresh Cargo targets and verified build receipts.

The original observation alternated two executable identities in one project cache. Canon intentionally includes the canonical executable path, byte length, and mtime in its build-info receipt key, while its mutable namespace is keyed by the canonical project. A switch invalidates build info; a repeat may reuse it.

The fixed campaign measures fresh logical caches and separately primed side caches, with balanced A/B pairs, A/A and H/H same-path controls, complete diagnostic packets, immutable inputs and actual cache receipt witnesses. A byte-identical relocated executable probe checks receipt key switching without changing code. Every sample is retained; no favorable retry or changed tolerance qualifies this work. Warm OS page cache remains a stated limitation.

The original 700 unresolved-module findings are preserved exactly as workload context. Their equality is not type soundness proof. The independent native batch regressions and enforced reka-ui matrix remain mandatory.
