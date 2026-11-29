# Host-loop empty-region consumer corpus

The compiler, linter and typechecker manifests register `levelConsumerCases`
for the shared authored input at `tests/_fixtures/tsrx/mount/empty-consumers.tsrx`.
These are direct Rust API regressions: those region consumers do not yet expose
a TSRX CLI adapter. They do not claim whole-product native acceptance.

Each receipt pins the input, the changed source pairs and the actual Rust tests.
The source gate authenticates the complete closure. Only newly registered,
matching source pairs satisfy the gate; historical registrations cannot cover
later changes. The affected Rust library jobs execute the tests.

The checks cover typed SSR refusal and partition accounting, retained Vapor
expressions, JSX callback admission, Canon authored expression links and Patina
plugin page IDs and parent scopes. Croquis, Vitrine, L2 analysis and mounted
reference parity have additional tests over the same input.
