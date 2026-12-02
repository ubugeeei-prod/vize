# Retained normal CLI observation child

This child of `83bc4dc0f5abf73a1572b55a8bc1b6f532af2761` prepares a new shipping-only campaign. It does not run, rebuild, or replace either frozen normal ELF. It does not rerun the sixteen diagnostic kernels.

The executable workflow is `.github/workflows/03-source-comparison.yml`. It uses the original producer's `blacksmith-16vcpu-ubuntu-2404` label, Node and locked dependencies, `GOMAXPROCS=8`, and the original one/max widths. The ninety-minute job limit and 120-second per-invocation cap remain. These labels do not establish identical physical hardware or exclude OS page cache.

The workflow runs these actual commands, in order:

```sh
node_modules/@typescript/typescript-linux-x64/lib/tsc -p .qualification/tsconfig.json
node .qualification/host-controls.ts
node .qualification/scoped-status-controls.ts
node .qualification/reuse-controls.ts
node .qualification/reuse-producer.ts download
node .qualification/reuse-producer.ts bind
node .qualification/reuse-native-gates.ts
node .qualification/shipping-reuse-driver.ts
```

`reuse-producer.ts` requires original run `46953042604`, attempt one, driver `f29bab8a27b6fe46aaad318beffc1c8fd9db531f`, artifact `15657008244`, and the exact 61,186,729-byte ZIP with SHA-256 `c1b0a2c41af334378d2cfe29936a8733548897c5f8debb5e2108212ab3d1de72`. API responses and the entire ZIP remain in `evidence/producer/`. Every one of its 2,870 files/140,007,546 bytes is checked against the copied independent inventory and retained read-only. Original receipts, source paths, source/recipe/lock hashes, default-feature/profile/compiler metadata, old raw failures, and all kernel outcomes stay unchanged. New local mappings are written separately to `evidence/reused-binaries.json`. Local executable copies must have mode 0555 and exactly the original bytes:

| Source                                     |      Bytes | SHA-256                                                            |
| ------------------------------------------ | ---------: | ------------------------------------------------------------------ |
| `609a688ae09c01a52a3c2ffa22c2acef742691d1` | 68,251,736 | `e00332293e26c220dfb04eace16d8f687f7c4c4c3889e53a6e1087f4df069cae` |
| `96a067b03dae28c6ffdd7aec7d90b604a9a16219` | 68,251,736 | `fcab8b01c5d2fd54ef8b84ca16ac37d5a0a26831958d84798fbec6ff7d4ec275` |

No Rust/Zig build is present. Each source checkout's unchanged GLIBC checker inspects its matching ELF. Exactly two native `--version` calls must return full stdout `vize 0.474.0\n`, empty stderr, status zero and no signal/error before the shipping controller starts.

The original 27-case schedule file is retained byte-for-byte; only the four small CLI and seven full CLI rows execute. Each of the eleven workloads has eighteen predeclared balanced triplets: 198 triplets/594 role observations. Every measured call remains a direct authenticated normal ELF under the unchanged native timing supervisor: 1,728 small calls plus 378 full calls = 2,106 measured native calls. The small scenarios retain eight launches per role. All packets are compared in full. The source-owned build duration and parallel formatter row-order normalizations remain the only normalizations.

The four small scenarios retain their exact frozen fixtures, argv and whole negative outcome contracts from `83bc`. Empty/deep TypeScript and empty JavaScript have exact no-input exit two; invalid-selected has its own exact directory/config error. All other zero/one guards stay unchanged. All three supported cache roots are scanned: these four source-bound early exits must have no native buildinfo/receipt, receive native credit zero, and cannot satisfy a positive type-check witness. Positive full checks still require real keyed receipt plus native buildinfo and all 1,000 SFCs/1,001 reported files/700 errors from the original 1,005-file inventory.

Untimed native calls are eight small anchors, fourteen full anchors, forty original semantic qualification calls, four original native-cache controls, two complete build-artifact calls and two version gates: seventy calls, 2,176 total native launches. The final census reconciles the actual receipts, direct measured executable paths and 2,178 unique/empty/cleaned cache owners (including the two non-native GLIBC inspections).

Only the forty untimed semantic calls use a generated typed launcher. It runs the unchanged pinned `execute-native.ts` Buffer adapter, with the same actual ELF/argv/cwd/safe environment and one native call. It retains raw native Buffers and actual cache sidecars before the unchanged common helper cleans its roots. It verifies fatal UTF-8 decoding, complete packets, original helper/native byte reconciliation and every copied cache hash. Full-sized semantic calls require native receipt/buildinfo; minimal calls retain actual witnesses without inventing their presence. Wrapper RSS/time has integrity authority only and never enters shipping measurements. Helper SHA-256 is `47ebd81909aa3b92ff5024f2108e5523b4599bcdcbb72483bba5d7e7e418bc95`; adapter SHA-256 is `90611eac9eb7bc8852593d4237bf62471f1d27c47c266d28b454e944c55ede17`. Incomplete/failed proxy observations stop qualification and retain their started/terminal/available raw evidence; they never receive native or correctness credit.

The original sixteen kernels, 288 triplets/864 timed observations and eighty preflights/944 raw calls stay under `producer/contents` and are excluded from new shipping arrays. Admission-relative's original ratio `1.231438151496493`, interval `[1.1972896930904728,1.2446533548119616]`, remains an unresolved causal hold. Shipping measurements cannot erase this risk. A/A controls do not establish equivalence; no median subtraction, tolerance/golden change, selective rerun or extension is allowed. The new summary is descriptive and always records ready/merged/issueClosed false. Publishing or dispatch needs root's explicit review and approval.
