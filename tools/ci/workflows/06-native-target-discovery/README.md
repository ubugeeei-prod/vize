# Packed native target discovery qualification

This workflow qualifies the npm CLI's read-only `vize native devices --json` command on macOS.
It builds the actual current native image with the normal producer, builds the existing CLI at
the exact PR base and the candidate with their normal pack configuration, and creates npm
tarballs using the ordinary publish manifest normalization. No package manifest or native
producer source is changed by the feature.

For a pull request, the checkout must equal `GITHUB_SHA`, the event reference and both event
numbers must identify `refs/pull/<number>/merge`, and the fetched merge reference must equal the
checkout. Exactly two Git parents are required: parent two equals the explicit event head, and
the event base must be an ancestor of parent one. Full checkout history permits that ancestry
check. Both source custody and baseline CLI packing use this verified first parent. The receipt
retains the event base, actual base, head, source and reference; missing or inconsistent authority
fails closed. Manual dispatch retains its explicit baseline SHA. This handles GitHub merging a
newer main while retaining an older PR event base without accepting any native-producer difference.

The initial source admission requires one exact lazy dispatch branch and compares the complete
ordinary wrapper with its predecessor. Later PRs keep that same exact branch in both source
revisions before modifying native TypeScript modules or the named native-target test. New modules
stay within the feature directory. Deletion, rename and foreign CLI source changes are refused;
the existing documentation and package-task allowances remain unchanged.
The receipt records whether it admitted the initial addition or an existing feature's successor.
Seven negative controls reject unrelated wrapper changes, removed version guards, changed native
providers, added imports, duplicate branches, and changes to ordinary CLI implementation or build
configuration. The native Rust source, loader package, CLI package manifest and executable wrapper
must still match the actual PR base. Behavioral tests exercise both complete Git transitions and
refuse missing/duplicate branches, premature modifications and ordinary-file changes.

Node 22 and Node 24 jobs install those actual tarballs into three independent consumers outside
the checkout. They verify the installed native image hash and its compiled build token, compare
ordinary command outputs, and observe ESM resolution, CommonJS loads and native image opening.
Ordinary commands must retain their existing loaded dependency bytes and native image, and
must not load the separately emitted discovery chunk. The actual discovery runs with a native
binding poison guard and a fixed four-command read-only allowlist. Ten harmless negative controls
verify that alternate process APIs and native loading cannot bypass the observer. Independent installed SDK,
runtime and device queries check its output and verify unchanged device state. A missing SDK
control and invalid option must refuse with a nonzero status and a diagnostic packet.

Startup evidence uses separate, uninstrumented processes. Each job retains raw interleaved
A/A and A/B samples for `--version` and `--help`, including wall time, user and system CPU and
maximum resident bytes. Package tarball and unpacked sizes, the loaded JavaScript closure and
the common native image are recorded separately. A green execution does not accept a performance
regression: the raw candidate differences require review against the A/A control before promotion.

This command discovers installed iOS simulators. It does not create or boot devices, build or
launch an application, qualify a rendering engine, sign or distribute an application, or add a
command to the standalone Rust release binary. No completion or maturity credit is assigned to
the native application roadmaps by this workflow alone.
