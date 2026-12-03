# Reversible storage compaction for run 46954109336

The original full artifact remains at
`/tmp/vize-lsp-parser-controls-46954109336.zip` (92,237,878 bytes), SHA-256
`7e203e8f7d0d8c71fe834aab6d0bf5b25cfacd7fc71314acca9ce05c374af281`.
The independent raw audit, scripts, README and manifests remain untouched at
`/tmp/vize-lsp-parser-raw-audit-46954109336`.

Only the redundant extraction at
`/tmp/vize-lsp-parser-controls-46954109336` was removed. All 6,685 files and
1,618,331,830 uncompressed bytes were compared to the complete ZIP inventory,
hashed against the actual extracted files, physically reconstructed one file at
a time from the ZIP, and re-read to verify SHA-256. Every reconstructed file's
permission mode and nanosecond modification timestamp were applied and checked
before removal. The 2,952 raw binary streams and both actual ELF files were
included without decoding; the two ELF magic values, full hashes and 0755 modes
were additionally checked. No measured executable was launched.

`manifest.json` records every relative path, byte length, SHA-256, exact original
mode/nanosecond mtime, original directory metadata and ZIP entry CRC/size/mode.
Its SHA-256 is
`5ab314c8d4d4787a8c6b5f3c01680f32a8fb3e3b21c0a067f6ad1f14ba207353`.
`receipt.json` records the completed deletion and all retained independent audit
hashes. `pre-removal-receipt.json` was durably written before any deletion.
`compact.py` retains the exact verification/removal algorithm.

Small original source/host/build/decision receipts remain directly readable in
`retained-small`, with their original relative paths. Other raw files remain
losslessly present in the unchanged full ZIP. Frozen source, assembly, logs,
previous measurements and the new bdcf0834 source proposal outside this one
extraction were not removed or edited.

To reconstruct the complete original extraction:

```sh
python3 /tmp/vize-lsp-parser-storage-46954109336/restore.py \
  --destination /tmp/vize-lsp-parser-controls-46954109336
```

The destination must not already exist. The restorer verifies the full ZIP and
manifest against the receipt, reconstructs each file, validates its bytes, sets
and checks exact permission mode/nanosecond mtime, then restores directory modes
and mtimes. It does not execute any retained program. Original inode, ctime,
birthtime and extended attributes are not promised; uid/gid/atime are descriptive
provenance. The verified exact restoration scope is paths, raw bytes, permission
modes and nanosecond mtimes.

This storage operation provides no new correctness or performance credit. The
original held source, complete measurements and all nine holds remain intact.
