# Checker declaration numbering (#14520)

With public v0.850.0, TypeScript7.0.2 reports the real unbound `counter.increment` reference at7:17. TypeScript7.1.0-beta instead reports `this.value` at4:23 and misses the method. The expected JSON is the complete published7.0.2 control; all supported checker variants should retain that diagnostic.

Actual SDK source-file metadata identifies the known declaration-numbering layout. Reuse the batch source-file fetch, preserve the raw handles sent back to the checker, and reject unknown root kinds. Authored-input registration supplies no native parity credit by itself; source tests and post-publication CLI acceptance remain separate gates.
