# Join the diagnostic histories already enforced by Rust

Full Check [47489331016](https://github.com/ubugeeei-prod/vize/actions/runs/47489331016)
on delivered source `5ec7a6f052abe41b23a44affe7e268aadff560c0` passed all
25,616 Rust tests, then failed the workspace diagnostic join. The aggregate
manifest loader still selected historical diagnostics for eight cases whose
complete successors were already enforced by the Rust fix-history runner.

The loader now reuses these existing authorities, composed with #14472 on main:

- Six remaining lazy-constructor display successors from the immutable
  `lazy-constructor-return-fix-history/record.json` for #14325. Their 13 diagnostic
  tuples and six message substitutions remain exact. The seventh lazy-return
  case is already handled by the complete h() props authority in #14472, including
  its existing wrong-prop diagnostic at column 35. That authority stays intact;
  this selector also checks its complete diagnostics against the existing record.
- The two reserved-key errors from `reserved-component-keys-current.json` for
  #14226. The Rust runner records their observation in Actions run 46671624339,
  job 142728547944, and an independent check on the original inputs using
  vue-tsc 3.3.14, TypeScript 6.0.3 and Vue 3.5.46.

All original manifest entries, case packs and authored inputs remain unchanged.
Selection authenticates their bytes and execution context, the original
constructor producer and the complete ordered successor.
No diagnostic field is normalized. The selected authority is retained in the
report with `qualificationCredit: false` for the seven newly selected cases;
the Native adapters remain null.

An offline rejoin of the original 372 capture packets from run 47489331016
validates all 1,346 cases, including complete public diagnostic projections and
input hashes. This is evidence about the already executed source, not a new
execution of this change. CI must also exercise the new selector, its mutation
controls and a fresh complete workspace capture. No production Rust, budgets,
thresholds or expected fixture bytes change here.
